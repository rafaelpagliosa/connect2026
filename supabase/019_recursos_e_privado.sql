-- =============================================================================
-- 019 — Recursos do evento (o artista liga/desliga) + mensagens privadas
-- Rode DEPOIS do 016, 017 e 018 (usa as regras de anti-spam, banidos e
-- palavras proibidas deles). Pode rodar de novo.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1) RECURSOS DO EVENTO
--    eventos.recursos = { "pedidos": true, "recados": false, ... }
--    Recurso que não está na lista = ligado (eventos antigos continuam iguais).
-- -----------------------------------------------------------------------------
alter table eventos add column if not exists recursos jsonb not null default '{}'::jsonb;

alter table eventos drop constraint if exists recursos_validos;
alter table eventos add constraint recursos_validos
  check (jsonb_typeof(recursos) = 'object' and length(recursos::text) <= 600) not valid;

create or replace function public.recurso_ligado(p_codigo text, p_recurso text) returns boolean
language sql security definer set search_path = public stable as $$
  select coalesce((select (recursos ->> p_recurso)::boolean from eventos where codigo = p_codigo), true);
$$;
grant execute on function public.recurso_ligado(text, text) to authenticated;

-- o banco recusa interação em recurso desligado (mesmo chamando a API direto)
create or replace function public.exigir_recurso() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.codigo is not null and not public.recurso_ligado(new.codigo, tg_argv[0]) then
    raise exception 'Esse recurso está desligado neste evento.' using errcode = 'P0001';
  end if;
  return new;
end $$;

do $$
declare
  r record;
begin
  for r in select * from (values
    ('pedidos', 'pedidos'), ('pedido_hypes', 'pedidos'),
    ('recados', 'recados'), ('recado_curtidas', 'recados'),
    ('presentes', 'presentes'),
    ('fotos_evento', 'fotos'),
    ('mensagens', 'chat'),
    ('enquete_votos', 'enquetes'),
    ('rapida_respostas', 'rapida'),
    ('reacoes', 'reacoes'),
    ('temas', 'temas'), ('tema_votos', 'temas'),
    ('sorteio_participantes', 'sorteio')
  ) as x(tabela, recurso)
  loop
    execute format('drop trigger if exists exigir_recurso on %I', r.tabela);
    execute format('create trigger exigir_recurso before insert on %I for each row execute function public.exigir_recurso(%L)',
      r.tabela, r.recurso);
  end loop;
end $$;


-- -----------------------------------------------------------------------------
-- 2) MENSAGENS PRIVADAS (entre pessoas do mesmo evento)
--    Só quem mandou e quem recebeu conseguem ler.
-- -----------------------------------------------------------------------------
create table if not exists mensagens_privadas (
  id uuid primary key default gen_random_uuid(),
  codigo text not null references eventos(codigo) on delete cascade,
  de uuid not null default auth.uid(),
  para uuid not null,
  de_nome text not null check (length(trim(de_nome)) between 1 and 60),
  texto text not null check (length(trim(texto)) between 1 and 500),
  criado_em timestamptz not null default now(),
  lida_em timestamptz,
  check (de <> para)
);

create index if not exists privadas_para on mensagens_privadas (codigo, para, criado_em desc);
create index if not exists privadas_de on mensagens_privadas (codigo, de, criado_em desc);

alter table mensagens_privadas enable row level security;

drop policy if exists "ver minhas conversas" on mensagens_privadas;
create policy "ver minhas conversas" on mensagens_privadas for select to authenticated
  using (de = auth.uid() or para = auth.uid());

-- manda em nome de si mesmo, pra alguém que está no MESMO evento (e você também está)
drop policy if exists "mandar mensagem privada" on mensagens_privadas;
create policy "mandar mensagem privada" on mensagens_privadas for insert to authenticated
  with check (
    de = auth.uid()
    and exists (select 1 from participantes p where p.codigo = mensagens_privadas.codigo and p.participante_id = auth.uid())
    and exists (select 1 from participantes p where p.codigo = mensagens_privadas.codigo and p.participante_id = mensagens_privadas.para)
  );

-- quem recebeu marca como lida (e só isso)
drop policy if exists "marcar como lida" on mensagens_privadas;
create policy "marcar como lida" on mensagens_privadas for update to authenticated
  using (para = auth.uid()) with check (para = auth.uid());

create or replace function public.so_marcar_lida() returns trigger
language plpgsql as $$
begin
  if new.texto is distinct from old.texto or new.de is distinct from old.de or new.para is distinct from old.para
     or new.codigo is distinct from old.codigo or new.de_nome is distinct from old.de_nome
     or new.criado_em is distinct from old.criado_em then
    raise exception 'Só dá pra marcar a mensagem como lida.' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists so_marcar_lida on mensagens_privadas;
create trigger so_marcar_lida before update on mensagens_privadas
  for each row execute function public.so_marcar_lida();

-- quem mandou pode apagar a própria mensagem
drop policy if exists "apagar minha mensagem privada" on mensagens_privadas;
create policy "apagar minha mensagem privada" on mensagens_privadas for delete to authenticated
  using (de = auth.uid());

-- as mesmas regras do resto do app
drop trigger if exists evento_finalizado on mensagens_privadas;
create trigger evento_finalizado before insert on mensagens_privadas
  for each row execute function public.bloquear_se_finalizado();

drop trigger if exists participante_restringido on mensagens_privadas;
create trigger participante_restringido before insert on mensagens_privadas
  for each row execute function public.bloquear_se_restringido();

drop trigger if exists bloquear_banido on mensagens_privadas;
create trigger bloquear_banido before insert on mensagens_privadas
  for each row execute function public.bloquear_banido();

drop trigger if exists filtrar_palavras on mensagens_privadas;
create trigger filtrar_palavras before insert on mensagens_privadas
  for each row execute function public.filtrar_palavras('texto', 'de_nome');

drop trigger if exists limitar_ritmo on mensagens_privadas;
create trigger limitar_ritmo before insert on mensagens_privadas
  for each row execute function public.limitar_ritmo('de', '20', '1 minute', 'Calma! Você está mandando mensagens muito rápido.');

drop trigger if exists exigir_recurso on mensagens_privadas;
create trigger exigir_recurso before insert on mensagens_privadas
  for each row execute function public.exigir_recurso('privado');

-- tempo real (a regra de leitura vale também aqui: cada um só recebe as suas)
do $$
begin
  alter publication supabase_realtime add table mensagens_privadas;
exception when duplicate_object then null;
end $$;
alter table mensagens_privadas replica identity full;
