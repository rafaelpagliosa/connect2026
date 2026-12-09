-- =============================================================================
-- 041 · Telão personalizado pelo artista
--
-- O que aparece no telão de cada evento (fundo, álbum de fotos, recados/chat
-- ao vivo no canto, música tocando, presentes, chuva de emoji, QR…).
-- Fica num JSON no próprio evento; o que não estiver lá usa o padrão do app.
-- Só o dono do evento altera (a regra de update de eventos já garante isso).
-- =============================================================================

alter table eventos add column if not exists telao jsonb not null default '{}'::jsonb;
