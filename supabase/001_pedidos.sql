-- =============================================================================
-- 001 — Pedidos de música  (JÁ RODADO no SQL Editor do Supabase)
-- =============================================================================

create table pedidos (
  id uuid primary key default gen_random_uuid(),
  codigo text not null,                          -- número do evento
  participante_id uuid not null default auth.uid(),
  nome text not null,
  musica text not null,
  artista text,
  status text not null default 'fila',           -- fila | tocada | recusada
  motivo text,
  criado_em timestamptz not null default now()
);

alter table pedidos enable row level security;

-- qualquer pessoa logada (inclusive anônima) pode ver os pedidos
create policy "ver pedidos" on pedidos
  for select to authenticated using (true);

-- cada um só cria pedido em nome de si mesmo
create policy "criar meu pedido" on pedidos
  for insert to authenticated with check (participante_id = auth.uid());

-- tempo real nessa tabela
alter publication supabase_realtime add table pedidos;
