-- =============================================================================
-- 043 — o parceiro do evento também é moderador
--
-- Antes só o dono e os moderadores nomeados passavam em sou_moderador(), então
-- o parceiro não conseguia apagar recado, tirar foto do ar nem silenciar.
-- Agora o parceiro do evento conta como moderador naquele evento:
--   - usa mod_apagar / mod_silenciar / mod_recusar_pedido (com o mesmo limite
--     de ações seguidas do moderador)
--   - vê o registro da moderação
--   - continua protegido: moderador não mexe em dono/parceiro (eh_equipe)
-- Pode rodar mais de uma vez.
-- =============================================================================

create or replace function public.sou_moderador(p_codigo text) returns boolean
language sql security definer set search_path = public stable as $$
  select exists (select 1 from moderadores where codigo = p_codigo and usuario_id = auth.uid())
      or exists (select 1 from evento_parceiros where codigo = p_codigo and parceiro_id = auth.uid());
$$;
grant execute on function public.sou_moderador(text) to authenticated;
