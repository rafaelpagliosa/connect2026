-- =============================================================================
-- 008 — Fotos da galera (o público manda; passam na capa, nos stories da festa
--        e no telão)
-- Rode no SQL Editor do Supabase (cole tudo e clique em Run).
--
-- Regras:
--   - todo mundo VÊ as fotos do evento
--   - qualquer pessoa no evento MANDA foto, só em nome de si mesma
--     (o arquivo vai pra pasta dela no Storage — regra do script 006)
--   - quem mandou pode apagar a própria foto
--   - o DONO do evento pode tirar qualquer foto do ar (moderação do telão)
-- =============================================================================

create table fotos_evento (
  id uuid primary key default gen_random_uuid(),
  codigo text not null references eventos(codigo) on delete cascade,
  participante_id uuid not null default auth.uid(),
  nome text not null check (length(nome) between 1 and 60),
  imagem text not null check (imagem not like 'data:%' and length(imagem) <= 500),
  criado_em timestamptz not null default now()
);

create index fotos_evento_codigo on fotos_evento (codigo, criado_em desc);

alter table fotos_evento enable row level security;

create policy "ver fotos" on fotos_evento for select to authenticated using (true);

create policy "mandar minha foto" on fotos_evento
  for insert to authenticated with check (participante_id = auth.uid());

create policy "tirar foto do ar (autor ou dono)" on fotos_evento
  for delete to authenticated using (participante_id = auth.uid() or public.sou_dono(codigo));


-- quem já viu (a bolinha do story da festa)
create table foto_vistos (
  foto_id uuid not null references fotos_evento(id) on delete cascade,
  pessoa_id uuid not null default auth.uid(),
  codigo text not null,
  primary key (foto_id, pessoa_id)
);

alter table foto_vistos enable row level security;

create policy "ver vistos de foto" on foto_vistos for select to authenticated using (true);
create policy "marcar foto vista" on foto_vistos for insert to authenticated with check (pessoa_id = auth.uid());


-- tempo real
alter publication supabase_realtime add table fotos_evento;
alter publication supabase_realtime add table foto_vistos;
alter table fotos_evento replica identity full;
alter table foto_vistos replica identity full;


-- exemplos no show #10 (os mesmos do simulado)
insert into fotos_evento (codigo, participante_id, nome, imagem, criado_em) values
  ('10', gen_random_uuid(), 'Joana', 'assets/exemplos/chopp.svg', now() - interval '35 minutes'),
  ('10', gen_random_uuid(), 'Mario', 'assets/exemplos/drink.svg', now() - interval '22 minutes'),
  ('10', gen_random_uuid(), 'Rian', 'assets/exemplos/porcao.svg', now() - interval '14 minutes'),
  ('10', gen_random_uuid(), 'Amanda', 'assets/exemplos/palco.svg', now() - interval '6 minutes');
