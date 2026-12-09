-- =============================================================================
-- 042 · Visualizações das publicações
--
-- Cada pessoa conta UMA vez por publicação (quando o post fica na tela por ~1 s
-- no feed do evento). Guarda em qual evento a pessoa viu (codigo), pro relatório.
-- Quem vê as visualizações: a própria pessoa (as dela) e o autor da publicação.
-- =============================================================================

create table if not exists publicacao_vistos (
  publicacao_id uuid not null references publicacoes(id) on delete cascade,
  pessoa_id uuid not null default auth.uid(),
  codigo text,                                   -- evento em que viu (as do perfil valem pra todos)
  criado_em timestamptz not null default now(),
  primary key (publicacao_id, pessoa_id)
);

create index if not exists publicacao_vistos_codigo on publicacao_vistos (codigo);

alter table publicacao_vistos enable row level security;

drop policy if exists "ver visualizacoes" on publicacao_vistos;
create policy "ver visualizacoes" on publicacao_vistos for select to authenticated
  using (
    pessoa_id = auth.uid()
    or exists (select 1 from publicacoes p where p.id = publicacao_vistos.publicacao_id and p.autor_id = auth.uid())
  );

drop policy if exists "marcar que vi a publicacao" on publicacao_vistos;
create policy "marcar que vi a publicacao" on publicacao_vistos for insert to authenticated
  with check (
    pessoa_id = auth.uid()
    -- o próprio autor não conta visualização
    and not exists (select 1 from publicacoes p where p.id = publicacao_vistos.publicacao_id and p.autor_id = auth.uid())
  );

grant select, insert on publicacao_vistos to authenticated;
