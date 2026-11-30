-- =============================================================================
-- 005 — Palestra: chat ao vivo, enquetes e resposta rápida (Sim/Não)
-- Rode no SQL Editor do Supabase (cole tudo e clique em Run).
--
-- Regras:
--   - todo mundo no app VÊ (público, palestrante e telão)
--   - o público manda mensagem, vota e responde SÓ em nome de si mesmo
--   - só o DONO do evento cria/abre/fecha/apaga enquete e pergunta rápida
--   - voto e resposta só valem enquanto a enquete/pergunta está ABERTA
-- =============================================================================

-- função de apoio: "eu sou o dono desse evento?" (deixa as regras mais curtas)
create function public.sou_dono(p_codigo text) returns boolean
language sql security definer set search_path = public stable as $$
  select exists (select 1 from eventos where codigo = p_codigo and dono_id = auth.uid());
$$;


-- -----------------------------------------------------------------------------
-- 1) CHAT
-- -----------------------------------------------------------------------------
create table mensagens (
  id uuid primary key default gen_random_uuid(),
  codigo text not null references eventos(codigo) on delete cascade,
  autor_id uuid not null default auth.uid(),
  nome text not null check (length(nome) between 1 and 60),
  texto text not null check (length(trim(texto)) between 1 and 500),
  organizador boolean not null default false,     -- mensagem em destaque do palestrante
  criado_em timestamptz not null default now()
);

create index mensagens_codigo on mensagens (codigo, criado_em desc);

alter table mensagens enable row level security;

create policy "ver mensagens" on mensagens
  for select to authenticated using (true);

-- em nome de si mesmo; o "destaque de palestrante" só o dono consegue marcar
create policy "mandar minha mensagem" on mensagens
  for insert to authenticated with check (
    autor_id = auth.uid() and (not organizador or public.sou_dono(codigo))
  );

create policy "apagar mensagem (autor ou dono)" on mensagens
  for delete to authenticated using (autor_id = auth.uid() or public.sou_dono(codigo));


-- -----------------------------------------------------------------------------
-- 2) ENQUETES — as opções ficam numa lista: [{ "id": "a1", "texto": "Sim" }, …]
-- -----------------------------------------------------------------------------
create table enquetes (
  id uuid primary key default gen_random_uuid(),
  codigo text not null references eventos(codigo) on delete cascade,
  pergunta text not null check (length(trim(pergunta)) between 1 and 200),
  opcoes jsonb not null check (jsonb_typeof(opcoes) = 'array' and jsonb_array_length(opcoes) between 2 and 6),
  aberta boolean not null default true,
  criado_em timestamptz not null default now()
);

alter table enquetes enable row level security;

create policy "ver enquetes" on enquetes for select to authenticated using (true);
create policy "dono cria enquete" on enquetes for insert to authenticated with check (public.sou_dono(codigo));
create policy "dono abre/fecha enquete" on enquetes for update to authenticated
  using (public.sou_dono(codigo)) with check (public.sou_dono(codigo));
create policy "dono apaga enquete" on enquetes for delete to authenticated using (public.sou_dono(codigo));

-- um voto por pessoa por enquete (dá pra trocar enquanto estiver aberta)
create table enquete_votos (
  enquete_id uuid not null references enquetes(id) on delete cascade,
  participante_id uuid not null default auth.uid(),
  opcao_id text not null,
  codigo text not null,                          -- pro tempo real filtrar por evento
  primary key (enquete_id, participante_id)
);

alter table enquete_votos enable row level security;

create policy "ver votos" on enquete_votos for select to authenticated using (true);

create policy "votar (aberta)" on enquete_votos for insert to authenticated with check (
  participante_id = auth.uid()
  and exists (select 1 from enquetes e where e.id = enquete_id and e.aberta and e.codigo = enquete_votos.codigo
              and e.opcoes @> jsonb_build_array(jsonb_build_object('id', opcao_id)))
);

create policy "trocar voto (aberta)" on enquete_votos for update to authenticated
  using (participante_id = auth.uid())
  with check (
    participante_id = auth.uid()
    and exists (select 1 from enquetes e where e.id = enquete_id and e.aberta
                and e.opcoes @> jsonb_build_array(jsonb_build_object('id', opcao_id)))
  );


-- -----------------------------------------------------------------------------
-- 3) RESPOSTA RÁPIDA (Sim/Não) — só UMA no ar por evento
-- -----------------------------------------------------------------------------
create table perguntas_rapidas (
  id uuid primary key default gen_random_uuid(),
  codigo text not null references eventos(codigo) on delete cascade,
  texto text not null check (length(trim(texto)) between 1 and 200),
  aberta boolean not null default true,
  criado_em timestamptz not null default now()
);

-- o banco garante: no máximo uma aberta por evento
create unique index uma_rapida_aberta on perguntas_rapidas (codigo) where aberta;

alter table perguntas_rapidas enable row level security;

create policy "ver perguntas" on perguntas_rapidas for select to authenticated using (true);
create policy "dono lança pergunta" on perguntas_rapidas for insert to authenticated with check (public.sou_dono(codigo));
create policy "dono encerra pergunta" on perguntas_rapidas for update to authenticated
  using (public.sou_dono(codigo)) with check (public.sou_dono(codigo));

create table rapida_respostas (
  pergunta_id uuid not null references perguntas_rapidas(id) on delete cascade,
  participante_id uuid not null default auth.uid(),
  resposta text not null check (resposta in ('sim', 'nao')),
  codigo text not null,
  primary key (pergunta_id, participante_id)
);

alter table rapida_respostas enable row level security;

create policy "ver respostas" on rapida_respostas for select to authenticated using (true);

create policy "responder (aberta)" on rapida_respostas for insert to authenticated with check (
  participante_id = auth.uid()
  and exists (select 1 from perguntas_rapidas p where p.id = pergunta_id and p.aberta and p.codigo = rapida_respostas.codigo)
);

create policy "mudar resposta (aberta)" on rapida_respostas for update to authenticated
  using (participante_id = auth.uid())
  with check (
    participante_id = auth.uid()
    and exists (select 1 from perguntas_rapidas p where p.id = pergunta_id and p.aberta)
  );


-- -----------------------------------------------------------------------------
-- 4) TEMPO REAL
-- -----------------------------------------------------------------------------
alter publication supabase_realtime add table mensagens;
alter publication supabase_realtime add table enquetes;
alter publication supabase_realtime add table enquete_votos;
alter publication supabase_realtime add table perguntas_rapidas;
alter publication supabase_realtime add table rapida_respostas;
alter table mensagens replica identity full;
alter table enquetes replica identity full;
alter table enquete_votos replica identity full;
alter table perguntas_rapidas replica identity full;
alter table rapida_respostas replica identity full;


-- -----------------------------------------------------------------------------
-- 5) EXEMPLOS na palestra #20
-- -----------------------------------------------------------------------------
insert into mensagens (codigo, autor_id, nome, texto, organizador, criado_em)
select '20', e.dono_id, p.nome, 'Boa noite, pessoal! Mandem perguntas por aqui 👋', true, now() - interval '18 minutes'
from eventos e join perfis p on p.id = e.dono_id where e.codigo = '20';

insert into mensagens (codigo, autor_id, nome, texto, criado_em) values
  ('20', gen_random_uuid(), 'Carlos', 'IA vai substituir o atendimento humano?', now() - interval '9 minutes'),
  ('20', gen_random_uuid(), 'Fernanda', 'Quais ferramentas você recomenda pra começar?', now() - interval '4 minutes');

insert into enquetes (codigo, pergunta, opcoes, criado_em) values
  ('20', 'Qual tema você quer que eu aprofunde?',
   '[{"id":"o1","texto":"Automação"},{"id":"o2","texto":"Atendimento"},{"id":"o3","texto":"Marketing"}]',
   now() - interval '6 minutes');
