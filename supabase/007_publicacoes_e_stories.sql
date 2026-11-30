-- =============================================================================
-- 007 — Publicações (feed do evento + prontas do perfil) e stories (24h)
-- Rode no SQL Editor do Supabase (cole tudo e clique em Run).
--
-- Regras:
--   - todo mundo VÊ as publicações e os stories (das últimas 24h)
--   - no evento, só o DONO e os PARCEIROS publicam
--   - "Patrocinado" (promo) quem decide é o BANCO: post de parceiro é promo,
--     post do dono não é. Ninguém consegue fingir.
--   - publicação "pronta" (biblioteca do perfil) fica com codigo = null
--   - stories: cada conta cria/apaga os seus; somem sozinhos depois de 24h
--   - imagens: sempre LINK (o arquivo fica no Storage, script 006)
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1) PUBLICAÇÕES
-- -----------------------------------------------------------------------------
create table publicacoes (
  id uuid primary key default gen_random_uuid(),
  codigo text references eventos(codigo) on delete cascade,   -- null = pronta do perfil
  autor_id uuid not null default auth.uid() references perfis(id) on delete cascade,
  texto text not null default '' check (length(texto) <= 2200),
  imagem text check (imagem is null or (imagem not like 'data:%' and length(imagem) <= 500)),
  promo boolean not null default false,
  criado_em timestamptz not null default now(),
  check (length(trim(texto)) > 0 or imagem is not null)       -- não pode ser vazia
);

create index publicacoes_codigo on publicacoes (codigo, criado_em desc);
create index publicacoes_autor on publicacoes (autor_id) where codigo is null;

alter table publicacoes enable row level security;

create policy "ver publicações" on publicacoes for select to authenticated using (true);

create policy "publicar (dono, parceiro ou no meu perfil)" on publicacoes
  for insert to authenticated with check (
    autor_id = auth.uid()
    and exists (select 1 from perfis where id = auth.uid())          -- precisa ser conta (não anônimo)
    and (
      codigo is null
      or public.sou_dono(codigo)
      or exists (select 1 from evento_parceiros ep where ep.codigo = publicacoes.codigo and ep.parceiro_id = auth.uid())
    )
  );

create policy "apagar publicação (autor ou dono do evento)" on publicacoes
  for delete to authenticated using (autor_id = auth.uid() or (codigo is not null and public.sou_dono(codigo)));

-- o banco decide o "Patrocinado"
create function public.definir_promo() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.codigo is null then
    new.promo := exists (select 1 from perfis where id = new.autor_id and papel = 'parceiro');
  else
    new.promo := not exists (select 1 from eventos where codigo = new.codigo and dono_id = new.autor_id);
  end if;
  return new;
end $$;

create trigger antes_de_publicar
  before insert on publicacoes
  for each row execute function public.definir_promo();


-- curtidas (❤️): uma por pessoa
create table publicacao_curtidas (
  publicacao_id uuid not null references publicacoes(id) on delete cascade,
  participante_id uuid not null default auth.uid(),
  codigo text,                                   -- pro tempo real filtrar por evento
  primary key (publicacao_id, participante_id)
);

alter table publicacao_curtidas enable row level security;

create policy "ver curtidas de publicação" on publicacao_curtidas for select to authenticated using (true);
create policy "curtir publicação" on publicacao_curtidas for insert to authenticated with check (participante_id = auth.uid());
create policy "descurtir publicação" on publicacao_curtidas for delete to authenticated using (participante_id = auth.uid());


-- -----------------------------------------------------------------------------
-- 2) STORIES (24h)
-- -----------------------------------------------------------------------------
create table stories (
  id uuid primary key default gen_random_uuid(),
  autor_id uuid not null default auth.uid() references perfis(id) on delete cascade,
  imagem text not null check (imagem not like 'data:%' and length(imagem) <= 500),
  texto text check (texto is null or length(texto) <= 200),
  criado_em timestamptz not null default now()
);

create index stories_recentes on stories (autor_id, criado_em);

alter table stories enable row level security;

-- só aparecem os das últimas 24 horas
create policy "ver stories de hoje" on stories
  for select to authenticated using (criado_em > now() - interval '24 hours');

create policy "criar meu story" on stories
  for insert to authenticated with check (autor_id = auth.uid() and exists (select 1 from perfis where id = auth.uid()));

create policy "apagar meu story" on stories
  for delete to authenticated using (autor_id = auth.uid());

-- quem já viu (pra bolinha colorida sumir e o artista ver quantos viram)
create table story_vistos (
  story_id uuid not null references stories(id) on delete cascade,
  pessoa_id uuid not null default auth.uid(),
  primary key (story_id, pessoa_id)
);

alter table story_vistos enable row level security;

create policy "ver vistos" on story_vistos for select to authenticated using (true);
create policy "marcar que vi" on story_vistos for insert to authenticated with check (pessoa_id = auth.uid());


-- -----------------------------------------------------------------------------
-- 3) TEMPO REAL
-- -----------------------------------------------------------------------------
alter publication supabase_realtime add table publicacoes;
alter publication supabase_realtime add table publicacao_curtidas;
alter publication supabase_realtime add table stories;
alter publication supabase_realtime add table story_vistos;
alter table publicacoes replica identity full;
alter table publicacao_curtidas replica identity full;
alter table stories replica identity full;
alter table story_vistos replica identity full;


-- -----------------------------------------------------------------------------
-- 4) EXEMPLOS (os mesmos do simulado), ligados às contas de teste pelo @
-- -----------------------------------------------------------------------------
insert into publicacoes (codigo, autor_id, texto, imagem, criado_em)
select x.codigo, p.id, x.texto, x.imagem, now() - x.ha
from (values
  -- no feed dos eventos
  ('10', 'djteste', 'Hoje é dia de festa! Bora fazer barulho que a noite tá só começando 🔊', 'assets/exemplos/palco.svg', interval '40 minutes'),
  ('10', 'bardoze',    'Chopp em dobro até as 23h pra quem tá no Show #10! Mostra o app no balcão 🍻', 'assets/exemplos/chopp.svg', interval '25 minutes'),
  ('10', 'djteste', 'Bastidores antes de subir no palco 👀', 'assets/exemplos/palco.svg', interval '10 minutes'),
  ('20', 'anasouza',   'Os slides da palestra vão ficar disponíveis aqui no final. Manda tuas perguntas no chat! 💬', null, interval '20 minutes'),
  ('30', 'leorisada',  'Hoje tem piada nova. Se não rir, a culpa é tua 😂', 'assets/exemplos/risada.svg', interval '15 minutes'),
  -- prontas do perfil (codigo null)
  (null, 'djteste', 'Hoje tem set novo! Pede tua música pelo app 🎧', 'assets/exemplos/palco.svg', interval '5000 minutes'),
  (null, 'djteste', 'Obrigado pela energia, galera! Até a próxima 🙌', null, interval '4000 minutes'),
  (null, 'bardoze',    'Chopp em dobro até as 23h! Mostra o app no balcão 🍻', 'assets/exemplos/chopp.svg', interval '3000 minutes'),
  (null, 'bardoze',    'Drink da casa com 30% off pra quem tá no evento 🍹', 'assets/exemplos/drink.svg', interval '2900 minutes'),
  (null, 'bardoze',    'Porção de batata grátis na compra de 2 chopps 🍟', 'assets/exemplos/porcao.svg', interval '2800 minutes'),
  (null, 'anasouza',   'Obrigada pela presença! Os slides estão no meu site 📊', 'assets/exemplos/microfone.svg', interval '2000 minutes'),
  (null, 'leorisada',  'Bora rir? Manda teu tema pelo app que eu improviso 😂', 'assets/exemplos/risada.svg', interval '1000 minutes')
) as x(codigo, handle, texto, imagem, ha)
join perfis p on p.handle = x.handle;

insert into stories (autor_id, imagem, texto, criado_em)
select p.id, x.imagem, x.texto, now() - x.ha
from (values
  ('djteste', 'assets/exemplos/palco.svg', 'Passagem de som feita ✅ Hoje vai ser histórico!', interval '90 minutes'),
  ('djteste', 'assets/exemplos/palco.svg', 'Pede tua música pelo app 🎧', interval '30 minutes'),
  ('bardoze', 'assets/exemplos/chopp.svg', 'Chopp em dobro até 23h 🍻', interval '45 minutes'),
  ('anasouza', 'assets/exemplos/microfone.svg', 'Começando em 10 min! Já manda tua pergunta 💬', interval '20 minutes'),
  ('leorisada', 'assets/exemplos/risada.svg', 'Hoje tem piada nova 😂', interval '25 minutes')
) as x(handle, imagem, texto, ha)
join perfis p on p.handle = x.handle;
