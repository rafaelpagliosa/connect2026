-- =============================================================================
-- 027 — Chamar o garçom (shows com mesa)
-- Rode DEPOIS do 026. Pode rodar de novo.
--
-- • O PARCEIRO do evento (bar/restaurante cadastrado como parceiro) liga o
--   atendimento de garçom no painel dele → tabela garcom_evento.
-- • Com o atendimento ligado, quem está numa mesa toca em "Chamar o garçom"
--   (Mesas) → tabela chamados_garcom.
-- • O parceiro (e o dono do evento) veem os chamados ao vivo e marcam
--   "a caminho" / "atendido". A pessoa vê o andamento e pode cancelar.
-- =============================================================================

-- quem é dono ou parceiro deste evento?
create or replace function public.sou_equipe(p_codigo text) returns boolean
language sql security definer set search_path = public stable as $$
  select exists (select 1 from eventos e where e.codigo = p_codigo and e.dono_id = auth.uid())
      or exists (select 1 from evento_parceiros ep where ep.codigo = p_codigo and ep.parceiro_id = auth.uid());
$$;
grant execute on function public.sou_equipe(text) to authenticated;

-- -----------------------------------------------------------------------------
-- 1) Parceiro liga/desliga o garçom no evento
-- -----------------------------------------------------------------------------
create table if not exists garcom_evento (
  codigo text not null references eventos(codigo) on delete cascade,
  parceiro_id uuid not null default auth.uid() references perfis(id) on delete cascade,
  ativo boolean not null default true,
  atualizado_em timestamptz not null default now(),
  primary key (codigo, parceiro_id)
);

alter table garcom_evento enable row level security;

drop policy if exists "ver garcom do evento" on garcom_evento;
create policy "ver garcom do evento" on garcom_evento for select to authenticated using (true);

drop policy if exists "parceiro liga garcom" on garcom_evento;
create policy "parceiro liga garcom" on garcom_evento for insert to authenticated
  with check (parceiro_id = auth.uid() and public.sou_equipe(codigo));

drop policy if exists "parceiro muda garcom" on garcom_evento;
create policy "parceiro muda garcom" on garcom_evento for update to authenticated
  using (parceiro_id = auth.uid()) with check (parceiro_id = auth.uid() and public.sou_equipe(codigo));

drop policy if exists "parceiro apaga garcom" on garcom_evento;
create policy "parceiro apaga garcom" on garcom_evento for delete to authenticated
  using (parceiro_id = auth.uid());

-- -----------------------------------------------------------------------------
-- 2) Chamados
-- -----------------------------------------------------------------------------
create table if not exists chamados_garcom (
  id uuid primary key default gen_random_uuid(),
  codigo text not null references eventos(codigo) on delete cascade,
  participante_id uuid not null default auth.uid(),
  nome text not null check (length(trim(nome)) between 1 and 60),
  mesa int not null check (mesa between 1 and 9999),
  pedido text check (pedido is null or length(pedido) <= 140),
  status text not null default 'aberto' check (status in ('aberto', 'a_caminho', 'atendido', 'cancelado')),
  atendido_por uuid,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists chamados_garcom_evento on chamados_garcom (codigo, criado_em desc);

alter table chamados_garcom enable row level security;

-- a pessoa vê os seus; dono e parceiros veem todos do evento
drop policy if exists "ver chamados" on chamados_garcom;
create policy "ver chamados" on chamados_garcom for select to authenticated
  using (participante_id = auth.uid() or public.sou_equipe(codigo));

-- chama em nome de si, estando no evento, e só com o garçom ligado por um parceiro
drop policy if exists "chamar garcom" on chamados_garcom;
create policy "chamar garcom" on chamados_garcom for insert to authenticated
  with check (
    participante_id = auth.uid()
    and status = 'aberto'
    and exists (select 1 from participantes p where p.codigo = chamados_garcom.codigo and p.participante_id = auth.uid())
    and exists (select 1 from garcom_evento g where g.codigo = chamados_garcom.codigo and g.ativo)
  );

-- equipe muda o andamento; a pessoa só pode cancelar o dela
drop policy if exists "atualizar chamado" on chamados_garcom;
create policy "atualizar chamado" on chamados_garcom for update to authenticated
  using (participante_id = auth.uid() or public.sou_equipe(codigo))
  with check (participante_id = auth.uid() or public.sou_equipe(codigo));

create or replace function public.regras_chamado_garcom() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- nada além do andamento muda
  if new.codigo is distinct from old.codigo or new.participante_id is distinct from old.participante_id
     or new.nome is distinct from old.nome or new.mesa is distinct from old.mesa
     or new.pedido is distinct from old.pedido or new.criado_em is distinct from old.criado_em then
    raise exception 'Só dá pra mudar o andamento do chamado.' using errcode = 'P0001';
  end if;
  -- quem chamou (e não é da equipe) só cancela
  if not public.sou_equipe(new.codigo) and new.status <> 'cancelado' then
    raise exception 'Você só pode cancelar o seu chamado.' using errcode = 'P0001';
  end if;
  if public.sou_equipe(new.codigo) and new.status in ('a_caminho', 'atendido') then
    new.atendido_por := auth.uid();
  end if;
  new.atualizado_em := now();
  return new;
end $$;

drop trigger if exists regras_chamado_garcom on chamados_garcom;
create trigger regras_chamado_garcom before update on chamados_garcom
  for each row execute function public.regras_chamado_garcom();

-- as mesmas regras do resto do app
drop trigger if exists evento_finalizado on chamados_garcom;
create trigger evento_finalizado before insert on chamados_garcom
  for each row execute function public.bloquear_se_finalizado();

drop trigger if exists participante_restringido on chamados_garcom;
create trigger participante_restringido before insert on chamados_garcom
  for each row execute function public.bloquear_se_restringido();

drop trigger if exists bloquear_banido on chamados_garcom;
create trigger bloquear_banido before insert on chamados_garcom
  for each row execute function public.bloquear_banido();

drop trigger if exists filtrar_palavras on chamados_garcom;
create trigger filtrar_palavras before insert on chamados_garcom
  for each row execute function public.filtrar_palavras('pedido', 'nome');

drop trigger if exists limitar_ritmo on chamados_garcom;
create trigger limitar_ritmo before insert on chamados_garcom
  for each row execute function public.limitar_ritmo('participante_id', '3', '5 minutes', 'Calma! O garçom já foi chamado. Aguarde um pouquinho.');

drop trigger if exists exigir_conta on chamados_garcom;
create trigger exigir_conta before insert on chamados_garcom
  for each row execute function public.exigir_conta();

-- tempo real
do $$
begin
  begin alter publication supabase_realtime add table garcom_evento; exception when others then null; end;
  begin alter publication supabase_realtime add table chamados_garcom; exception when others then null; end;
end $$;
alter table garcom_evento replica identity full;
alter table chamados_garcom replica identity full;
