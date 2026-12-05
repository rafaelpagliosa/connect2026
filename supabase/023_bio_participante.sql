-- =============================================================================
-- 023 — Bio no perfil do usuário (público)
-- Rode DEPOIS do 022. Pode rodar de novo.
--
-- A bio aparece no perfil da pessoa dentro do evento (quem toca no nome dela vê)
-- e fica salva na conta, igual nome, foto e redes.
-- =============================================================================

alter table participantes add column if not exists bio text;
alter table participantes drop constraint if exists bio_tamanho;
alter table participantes add constraint bio_tamanho check (bio is null or length(bio) <= 160) not valid;

alter table perfis_publico add column if not exists bio text;
alter table perfis_publico drop constraint if exists bio_tamanho;
alter table perfis_publico add constraint bio_tamanho check (bio is null or length(bio) <= 160) not valid;

-- palavras proibidas valem também na bio
drop trigger if exists filtrar_palavras on participantes;
create trigger filtrar_palavras before insert or update on participantes
  for each row execute function public.filtrar_palavras('nome', 'bio');

drop trigger if exists filtrar_palavras on perfis_publico;
create trigger filtrar_palavras before insert or update on perfis_publico
  for each row execute function public.filtrar_palavras('nome', 'bio');
