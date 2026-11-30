-- =============================================================================
-- 011 — Finalizar evento
-- Rode no SQL Editor do Supabase (cole tudo e clique em Run).
--
-- O dono finaliza (e pode reabrir). Evento finalizado:
--   - sai do ar (ao_vivo = false) e guarda QUANDO terminou (encerrado_em)
--   - fecha enquetes e perguntas rápidas que estavam abertas
--   - o BANCO recusa interações novas (pedidos, recados, chat, reações, fotos…)
--   - o que já aconteceu continua visível (fica de lembrança)
-- =============================================================================

alter table eventos add column encerrado_em timestamptz;


-- -----------------------------------------------------------------------------
-- 1) Finalizar / reabrir (só o dono). Funções no servidor: tudo de uma vez.
-- -----------------------------------------------------------------------------
create function public.finalizar_evento(p_codigo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.sou_dono(p_codigo) then raise exception 'Só o dono do evento pode finalizar.'; end if;
  update eventos set encerrado_em = now(), ao_vivo = false where codigo = p_codigo;
  update enquetes set aberta = false where codigo = p_codigo and aberta;
  update perguntas_rapidas set aberta = false where codigo = p_codigo and aberta;
end $$;

create function public.reabrir_evento(p_codigo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.sou_dono(p_codigo) then raise exception 'Só o dono do evento pode reabrir.'; end if;
  update eventos set encerrado_em = null, ao_vivo = true where codigo = p_codigo;
end $$;

revoke execute on function public.finalizar_evento(text) from public, anon;
revoke execute on function public.reabrir_evento(text) from public, anon;
grant execute on function public.finalizar_evento(text) to authenticated;
grant execute on function public.reabrir_evento(text) to authenticated;


-- -----------------------------------------------------------------------------
-- 2) Evento finalizado não aceita interação nova.
--    Uma regra só, ligada em todas as tabelas de interação (todas têm "codigo").
-- -----------------------------------------------------------------------------
create function public.bloquear_se_finalizado() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from eventos where codigo = new.codigo and encerrado_em is not null) then
    raise exception 'Esse evento já foi finalizado.' using errcode = 'P0001';
  end if;
  return new;
end $$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'pedidos', 'pedido_hypes', 'recados', 'recado_curtidas', 'presentes',
    'mensagens', 'enquete_votos', 'rapida_respostas',
    'reacoes', 'temas', 'tema_votos', 'sorteio_participantes',
    'fotos_evento', 'publicacao_curtidas'
  ] loop
    execute format(
      'create trigger evento_finalizado before insert on %I for each row execute function public.bloquear_se_finalizado()', t);
  end loop;
end $$;
