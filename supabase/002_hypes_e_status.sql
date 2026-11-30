-- =============================================================================
-- 002 — Hypes (🔥) dos pedidos + artista marcar ✓ / ✕
-- Rode no SQL Editor do Supabase (cole tudo e clique em Run).
-- =============================================================================

-- 1) HYPES: uma linha por pessoa por pedido (impede hype duplicado)
create table pedido_hypes (
  pedido_id uuid not null references pedidos(id) on delete cascade,
  participante_id uuid not null default auth.uid(),
  codigo text not null,                          -- número do evento (pro tempo real filtrar)
  criado_em timestamptz not null default now(),
  primary key (pedido_id, participante_id)
);

alter table pedido_hypes enable row level security;

create policy "ver hypes" on pedido_hypes
  for select to authenticated using (true);

-- cada um só dá (e tira) o PRÓPRIO hype
create policy "dar meu hype" on pedido_hypes
  for insert to authenticated with check (participante_id = auth.uid());

create policy "tirar meu hype" on pedido_hypes
  for delete to authenticated using (participante_id = auth.uid());

alter publication supabase_realtime add table pedido_hypes;

-- o tempo real precisa da linha inteira quando um hype é apagado
alter table pedido_hypes replica identity full;


-- 2) ✓ / ✕ DO ARTISTA (TEMPORÁRIO)
-- Por enquanto as contas de artista ainda estão no simulado (não no Supabase),
-- então liberamos a atualização de status pra quem estiver logado.
-- Quando migrarmos CONTAS e EVENTOS, isso vira: "só o dono do evento".
create policy "TEMPORARIO atualizar status" on pedidos
  for update to authenticated using (true) with check (true);


-- 3) PEDIDOS DE EXEMPLO no evento #10 (pra fila não começar vazia)
insert into pedidos (codigo, participante_id, nome, musica, artista, criado_em) values
  ('10', gen_random_uuid(), 'Joana', 'Evidências', 'Chitãozinho & Xororó', now() - interval '30 minutes'),
  ('10', gen_random_uuid(), 'Rian', 'Tempo Perdido', 'Legião Urbana', now() - interval '12 minutes'),
  ('10', gen_random_uuid(), 'Mario', 'Garota de Ipanema', 'Tom Jobim', now() - interval '6 minutes');
