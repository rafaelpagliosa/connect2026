-- =============================================================================
-- 029 — Reações (publicações, stories e fotos do álbum) + estilo do story
-- Rode DEPOIS do 028. Pode rodar de novo.
--
-- 1) REAÇÕES: cada pessoa deixa UMA reação (emoji) por conteúdo e pode trocar
--    ou tirar. Vale pra publicação do feed, story do organizador e foto do álbum.
-- 2) ESTILO DO STORY: o organizador personaliza (fundo em cor, fonte, cor do
--    texto, posição, filtro, adesivos do evento). Story só de texto não precisa
--    de imagem (usa o fundo colorido).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1) Reações
-- -----------------------------------------------------------------------------
create table if not exists reacoes_conteudo (
  alvo text not null check (alvo in ('publicacao', 'story', 'foto')),
  alvo_id uuid not null,
  pessoa_id uuid not null default auth.uid(),
  emoji text not null check (emoji in ('❤️', '🔥', '😂', '😮', '👏', '🙌')),
  criado_em timestamptz not null default now(),
  primary key (alvo, alvo_id, pessoa_id)
);

create index if not exists reacoes_conteudo_alvo on reacoes_conteudo (alvo, alvo_id);

alter table reacoes_conteudo enable row level security;

drop policy if exists "ver reacoes" on reacoes_conteudo;
create policy "ver reacoes" on reacoes_conteudo for select to authenticated using (true);

drop policy if exists "reagir" on reacoes_conteudo;
create policy "reagir" on reacoes_conteudo for insert to authenticated with check (pessoa_id = auth.uid());

drop policy if exists "trocar reacao" on reacoes_conteudo;
create policy "trocar reacao" on reacoes_conteudo for update to authenticated
  using (pessoa_id = auth.uid()) with check (pessoa_id = auth.uid());

drop policy if exists "tirar reacao" on reacoes_conteudo;
create policy "tirar reacao" on reacoes_conteudo for delete to authenticated using (pessoa_id = auth.uid());

-- as mesmas regras do resto do app (conta obrigatória, banidos, anti-spam)
drop trigger if exists exigir_conta on reacoes_conteudo;
create trigger exigir_conta before insert on reacoes_conteudo
  for each row execute function public.exigir_conta();

drop trigger if exists bloquear_banido on reacoes_conteudo;
create trigger bloquear_banido before insert on reacoes_conteudo
  for each row execute function public.bloquear_banido();

drop trigger if exists limitar_ritmo on reacoes_conteudo;
create trigger limitar_ritmo before insert on reacoes_conteudo
  for each row execute function public.limitar_ritmo('pessoa_id', '60', '1 minute', 'Calma! Muitas reações seguidas.');

do $$
begin
  begin alter publication supabase_realtime add table reacoes_conteudo; exception when others then null; end;
end $$;
alter table reacoes_conteudo replica identity full;

-- quando o conteúdo some, as reações vão junto
create or replace function public.limpar_reacoes() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from reacoes_conteudo where alvo = tg_argv[0] and alvo_id = old.id;
  return old;
end $$;

drop trigger if exists limpar_reacoes on publicacoes;
create trigger limpar_reacoes after delete on publicacoes
  for each row execute function public.limpar_reacoes('publicacao');

drop trigger if exists limpar_reacoes on stories;
create trigger limpar_reacoes after delete on stories
  for each row execute function public.limpar_reacoes('story');

do $$
begin
  if to_regclass('public.fotos_evento') is not null then
    execute 'drop trigger if exists limpar_reacoes on fotos_evento';
    execute 'create trigger limpar_reacoes after delete on fotos_evento for each row execute function public.limpar_reacoes(''foto'')';
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 2) Estilo do story
-- -----------------------------------------------------------------------------
alter table stories add column if not exists estilo jsonb;

alter table stories drop constraint if exists estilo_tamanho;
alter table stories add constraint estilo_tamanho
  check (estilo is null or (jsonb_typeof(estilo) = 'object' and length(estilo::text) <= 1000));

-- story só de texto: sem imagem, com fundo colorido
alter table stories alter column imagem drop not null;
alter table stories drop constraint if exists story_tem_fundo;
alter table stories add constraint story_tem_fundo
  check (imagem is not null or (estilo ? 'fundo' and coalesce(texto, '') <> ''));
