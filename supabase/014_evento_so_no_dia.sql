-- =============================================================================
-- 014 — Evento ativo só no dia cadastrado
-- Rode no SQL Editor do Supabase (cole tudo e clique em Run).
--
-- Regra (horário de Brasília):
--   - evento COM data: aberto do dia às 00:00 até as 06:00 do dia seguinte
--     (cobre show que passa da meia-noite)
--   - evento SEM data: aberto até o dono finalizar (como antes)
--   - finalizado pelo dono: fechado (script 011)
-- Fora disso o banco recusa interação nova (pedidos, recados, chat, fotos…).
-- =============================================================================

-- o evento está aberto pra interação agora?
create or replace function public.evento_aberto(p_codigo text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from eventos e
    where e.codigo = p_codigo
      and e.encerrado_em is null
      and (
        e.data is null
        or (
          (now() at time zone 'America/Sao_Paulo') >= e.data::timestamp
          and (now() at time zone 'America/Sao_Paulo') < (e.data + 1)::timestamp + interval '6 hours'
        )
      )
  );
$$;

grant execute on function public.evento_aberto(text) to anon, authenticated;

-- a regra do script 011 (já ligada em todas as tabelas de interação) passa a
-- valer também pro "fora do dia"
create or replace function public.bloquear_se_finalizado() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  ev record;
begin
  select encerrado_em, data into ev from eventos where codigo = new.codigo;
  if not found then
    return new; -- (ex.: curtida em publicação pronta do perfil, sem evento)
  end if;
  if ev.encerrado_em is not null then
    raise exception 'Esse evento já foi finalizado.' using errcode = 'P0001';
  end if;
  if not public.evento_aberto(new.codigo) then
    if ev.data > (now() at time zone 'America/Sao_Paulo')::date then
      raise exception 'Esse evento ainda não começou (é no dia %).', to_char(ev.data, 'DD/MM/YYYY') using errcode = 'P0001';
    else
      raise exception 'Esse evento já aconteceu.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
