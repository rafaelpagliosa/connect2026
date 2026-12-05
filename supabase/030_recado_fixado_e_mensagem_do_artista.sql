-- =============================================================================
-- 030 — Recado fixado no topo + mensagem do artista + selos do CONNECT
-- Rode DEPOIS do 029. Pode rodar de novo.
--
-- 1) RECADO FIXADO: o dono do evento fixa (📌) um recado no topo do mural.
--    Só o dono fixa/desafixa (pela função fixar_recado). Excluir (✕) já era
--    permitido pro dono desde o 004.
-- 2) MENSAGEM DO ARTISTA: o dono do evento manda uma mensagem no particular
--    pra uma pessoa do evento. É SÓ DE IDA: a pessoa lê, mas não responde nem
--    puxa conversa com o artista.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1) Recado fixado
-- -----------------------------------------------------------------------------
alter table recados add column if not exists fixado_em timestamptz;

create or replace function public.fixar_recado(p_id uuid, p_fixar boolean)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_codigo text;
begin
  select codigo into v_codigo from recados where id = p_id;
  if v_codigo is null then
    raise exception 'Recado não encontrado.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from eventos e where e.codigo = v_codigo and e.dono_id = auth.uid()) then
    raise exception 'Só o dono do evento fixa recados.' using errcode = 'P0001';
  end if;
  -- um fixado por vez
  if p_fixar then
    update recados set fixado_em = null where codigo = v_codigo and fixado_em is not null and id <> p_id;
  end if;
  update recados set fixado_em = case when p_fixar then now() else null end where id = p_id;
end $$;

revoke all on function public.fixar_recado(uuid, boolean) from public, anon;
grant execute on function public.fixar_recado(uuid, boolean) to authenticated;

-- -----------------------------------------------------------------------------
-- 2) Mensagem do artista (só de ida)
-- -----------------------------------------------------------------------------
create table if not exists mensagens_artista (
  id uuid primary key default gen_random_uuid(),
  codigo text not null references eventos(codigo) on delete cascade,
  de uuid not null default auth.uid(),        -- dono do evento
  para uuid not null,                          -- pessoa do evento
  texto text not null check (length(trim(texto)) between 1 and 500),
  criado_em timestamptz not null default now(),
  lida_em timestamptz,
  check (de <> para)
);

create index if not exists mensagens_artista_para on mensagens_artista (para, codigo, criado_em desc);
create index if not exists mensagens_artista_codigo on mensagens_artista (codigo, criado_em desc);

alter table mensagens_artista enable row level security;

drop policy if exists "ver mensagens do artista" on mensagens_artista;
create policy "ver mensagens do artista" on mensagens_artista for select to authenticated
  using (para = auth.uid() or de = auth.uid());

-- só o DONO do evento manda, e só pra quem está no evento
drop policy if exists "artista manda mensagem" on mensagens_artista;
create policy "artista manda mensagem" on mensagens_artista for insert to authenticated
  with check (
    de = auth.uid()
    and exists (select 1 from eventos e where e.codigo = mensagens_artista.codigo and e.dono_id = auth.uid())
    and exists (select 1 from participantes p where p.codigo = mensagens_artista.codigo and p.participante_id = mensagens_artista.para)
  );

-- quem recebeu só marca como lida
drop policy if exists "marcar mensagem do artista como lida" on mensagens_artista;
create policy "marcar mensagem do artista como lida" on mensagens_artista for update to authenticated
  using (para = auth.uid()) with check (para = auth.uid());

create or replace function public.so_marcar_lida_artista() returns trigger
language plpgsql as $$
begin
  if new.texto is distinct from old.texto or new.de is distinct from old.de or new.para is distinct from old.para
     or new.codigo is distinct from old.codigo or new.criado_em is distinct from old.criado_em then
    raise exception 'Só dá pra marcar a mensagem como lida.' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists so_marcar_lida_artista on mensagens_artista;
create trigger so_marcar_lida_artista before update on mensagens_artista
  for each row execute function public.so_marcar_lida_artista();

-- o artista pode apagar o que mandou
drop policy if exists "artista apaga mensagem" on mensagens_artista;
create policy "artista apaga mensagem" on mensagens_artista for delete to authenticated
  using (de = auth.uid());

drop trigger if exists limitar_ritmo on mensagens_artista;
create trigger limitar_ritmo before insert on mensagens_artista
  for each row execute function public.limitar_ritmo('de', '30', '1 minute', 'Calma! Você está mandando mensagens muito rápido.');

-- tempo real
do $$
begin
  begin
    alter publication supabase_realtime add table mensagens_artista;
  exception when duplicate_object then null;
  end;
end $$;

-- -----------------------------------------------------------------------------
-- 3) Selos do CONNECT: total de interações de cada pessoa em TODOS os eventos
--    (pedidos, hypes, recados, curtidas, presentes, chat, enquetes, temas,
--    respostas rápidas). Devolve só a contagem, nada do conteúdo.
-- -----------------------------------------------------------------------------
create or replace function public.interacoes_connect(p_pessoas uuid[])
returns table (pessoa uuid, total bigint)
language sql stable security definer set search_path = public as $$
  select x.pessoa, count(*)::bigint as total
  from (
              select participante_id as pessoa from pedidos             where participante_id = any(p_pessoas)
    union all select participante_id from pedido_hypes                  where participante_id = any(p_pessoas)
    union all select participante_id from recados                       where participante_id = any(p_pessoas)
    union all select participante_id from recado_curtidas               where participante_id = any(p_pessoas)
    union all select participante_id from presentes                     where participante_id = any(p_pessoas)
    union all select participante_id from publicacao_curtidas           where participante_id = any(p_pessoas)
    union all select autor_id from mensagens where not organizador and autor_id = any(p_pessoas)
    union all select participante_id from enquete_votos                 where participante_id = any(p_pessoas)
    union all select participante_id from temas                         where participante_id = any(p_pessoas)
    union all select participante_id from tema_votos                    where participante_id = any(p_pessoas)
    union all select participante_id from rapida_respostas              where participante_id = any(p_pessoas)
  ) x
  group by x.pessoa;
$$;

revoke all on function public.interacoes_connect(uuid[]) from public, anon;
grant execute on function public.interacoes_connect(uuid[]) to authenticated;
