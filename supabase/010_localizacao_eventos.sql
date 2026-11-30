-- =============================================================================
-- 010 — Localização dos eventos (latitude e longitude) para o mapa da home
-- Rode no SQL Editor do Supabase (cole tudo e clique em Run).
--
-- As regras de segurança dos eventos continuam as mesmas (script 003):
-- todo mundo VÊ, só o DONO cria/edita. Aqui só entram as colunas novas.
-- =============================================================================

alter table eventos
  add column lat double precision check (lat is null or lat between -90 and 90),
  add column lng double precision check (lng is null or lng between -180 and 180),
  -- as duas juntas: ou tem o ponto inteiro, ou não tem nenhum
  add constraint lat_lng_juntas check ((lat is null) = (lng is null));

-- acelera a busca de eventos no mapa
create index eventos_com_local on eventos (data) where lat is not null;
