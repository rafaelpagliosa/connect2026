-- =============================================================================
-- 004 — Recados (salves) e presentes do show
-- Rode no SQL Editor do Supabase (cole tudo e clique em Run).
--
-- Mesmo jeito dos pedidos de música:
--   - todo mundo no app VÊ (o artista, o público e o telão)
--   - cada um só MANDA em nome de si mesmo (participante_id = auth.uid())
--   - o dono do evento pode APAGAR (moderação), e o autor também
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1) RECADOS — os "salves" pras mesas
-- -----------------------------------------------------------------------------
create table recados (
  id uuid primary key default gen_random_uuid(),
  codigo text not null references eventos(codigo) on delete cascade,  -- só em evento que existe
  participante_id uuid not null default auth.uid(),
  nome text not null check (length(nome) between 1 and 60),
  mesa text not null default '–' check (length(mesa) <= 10),
  texto text not null check (length(trim(texto)) between 1 and 280),  -- mesmo limite da tela
  criado_em timestamptz not null default now()
);

create index recados_codigo on recados (codigo, criado_em desc);

alter table recados enable row level security;

create policy "ver recados" on recados
  for select to authenticated using (true);

create policy "mandar meu recado" on recados
  for insert to authenticated with check (participante_id = auth.uid());

create policy "apagar recado (autor ou dono do evento)" on recados
  for delete to authenticated using (
    participante_id = auth.uid()
    or exists (select 1 from eventos e where e.codigo = recados.codigo and e.dono_id = auth.uid())
  );


-- curtidas (❤️) dos recados: uma por pessoa, igual ao hype dos pedidos
create table recado_curtidas (
  recado_id uuid not null references recados(id) on delete cascade,
  participante_id uuid not null default auth.uid(),
  codigo text not null,                          -- pro tempo real filtrar por evento
  primary key (recado_id, participante_id)
);

alter table recado_curtidas enable row level security;

create policy "ver curtidas" on recado_curtidas
  for select to authenticated using (true);

create policy "dar minha curtida" on recado_curtidas
  for insert to authenticated with check (participante_id = auth.uid());

create policy "tirar minha curtida" on recado_curtidas
  for delete to authenticated using (participante_id = auth.uid());


-- -----------------------------------------------------------------------------
-- 2) PRESENTES — emojis pro artista (aparecem no painel e no telão)
-- -----------------------------------------------------------------------------
create table presentes (
  id uuid primary key default gen_random_uuid(),
  codigo text not null references eventos(codigo) on delete cascade,
  participante_id uuid not null default auth.uid(),
  nome text not null check (length(nome) between 1 and 60),
  emoji text not null check (length(emoji) between 1 and 16),
  tipo_nome text not null check (length(tipo_nome) between 1 and 30),  -- "Brinde", "Fogo"…
  criado_em timestamptz not null default now()
);

create index presentes_codigo on presentes (codigo, criado_em desc);

alter table presentes enable row level security;

create policy "ver presentes" on presentes
  for select to authenticated using (true);

create policy "mandar meu presente" on presentes
  for insert to authenticated with check (participante_id = auth.uid());

create policy "apagar presente (dono do evento)" on presentes
  for delete to authenticated using (
    exists (select 1 from eventos e where e.codigo = presentes.codigo and e.dono_id = auth.uid())
  );


-- -----------------------------------------------------------------------------
-- 3) TEMPO REAL (o "replica identity full" deixa o app saber de qual evento
--    era uma linha apagada)
-- -----------------------------------------------------------------------------
alter publication supabase_realtime add table recados;
alter publication supabase_realtime add table recado_curtidas;
alter publication supabase_realtime add table presentes;
alter table recados replica identity full;
alter table recado_curtidas replica identity full;
alter table presentes replica identity full;


-- -----------------------------------------------------------------------------
-- 4) EXEMPLOS no evento #10 (pra tela não começar vazia)
-- -----------------------------------------------------------------------------
insert into recados (codigo, participante_id, nome, mesa, texto, criado_em) values
  ('10', gen_random_uuid(), 'Joana', '2', 'Parabéns Rian!! 🎉 Toca uma pro aniversariante da mesa 2!', now() - interval '8 minutes'),
  ('10', gen_random_uuid(), 'Mario', '1', 'Que noite!!! Salve pra galera da firma 🙌', now() - interval '5 minutes');

insert into presentes (codigo, participante_id, nome, emoji, tipo_nome, criado_em) values
  ('10', gen_random_uuid(), 'Joana', '🍻', 'Brinde', now() - interval '4 minutes'),
  ('10', gen_random_uuid(), 'Mario', '🔥', 'Fogo', now() - interval '3 minutes');
