-- =============================================================================
-- 009 — Humor (reações e temas) + sorteio de brindes (palestra e humor)
-- Rode no SQL Editor do Supabase (cole tudo e clique em Run).
--
-- Regras:
--   - REAÇÕES: cada um reage em nome de si mesmo; anti-spam de 20 a cada 10s
--   - TEMAS: o público sugere e vota (1 voto por pessoa); só o dono marca "usado"
--   - SORTEIO: só o dono cria/apaga; o público entra 1 vez enquanto está aberto;
--     quem SORTEIA é o servidor (ninguém escolhe o vencedor mexendo no app)
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1) REAÇÕES (o "risômetro")
-- -----------------------------------------------------------------------------
create table reacoes (
  id bigint generated always as identity primary key,
  codigo text not null references eventos(codigo) on delete cascade,
  participante_id uuid not null default auth.uid(),
  emoji text not null check (length(emoji) between 1 and 16),
  criado_em timestamptz not null default now()
);

create index reacoes_evento on reacoes (codigo, criado_em desc);
create index reacoes_pessoa on reacoes (participante_id, criado_em desc);

alter table reacoes enable row level security;

create policy "ver reações" on reacoes for select to authenticated using (true);
create policy "reagir" on reacoes for insert to authenticated with check (participante_id = auth.uid());

-- anti-spam: no máximo 20 reações a cada 10 segundos por pessoa
create function public.limitar_reacoes() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from reacoes
      where participante_id = new.participante_id and criado_em > now() - interval '10 seconds') >= 20 then
    raise exception 'calma! muitas reações seguidas' using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger antes_de_reagir
  before insert on reacoes
  for each row execute function public.limitar_reacoes();

-- totais por emoji + quantas EU mandei (sem baixar todas as linhas)
create function public.resumo_reacoes(p_codigo text)
returns table (emoji text, total bigint, minhas bigint)
language sql security definer set search_path = public stable as $$
  select emoji, count(*), count(*) filter (where participante_id = auth.uid())
  from reacoes where codigo = p_codigo group by emoji;
$$;

grant execute on function public.resumo_reacoes(text) to authenticated;


-- -----------------------------------------------------------------------------
-- 2) TEMAS (o público sugere o assunto da piada)
-- -----------------------------------------------------------------------------
create table temas (
  id uuid primary key default gen_random_uuid(),
  codigo text not null references eventos(codigo) on delete cascade,
  participante_id uuid not null default auth.uid(),
  nome text not null check (length(nome) between 1 and 60),
  texto text not null check (length(trim(texto)) between 1 and 140),
  usado boolean not null default false,
  criado_em timestamptz not null default now()
);

alter table temas enable row level security;

create policy "ver temas" on temas for select to authenticated using (true);
create policy "sugerir tema" on temas for insert to authenticated with check (participante_id = auth.uid() and not usado);
create policy "dono marca tema usado" on temas for update to authenticated
  using (public.sou_dono(codigo)) with check (public.sou_dono(codigo));
create policy "apagar tema (autor ou dono)" on temas for delete to authenticated
  using (participante_id = auth.uid() or public.sou_dono(codigo));

create table tema_votos (
  tema_id uuid not null references temas(id) on delete cascade,
  participante_id uuid not null default auth.uid(),
  codigo text not null,
  primary key (tema_id, participante_id)
);

alter table tema_votos enable row level security;

create policy "ver votos de tema" on tema_votos for select to authenticated using (true);
create policy "votar tema" on tema_votos for insert to authenticated with check (participante_id = auth.uid());
create policy "tirar voto de tema" on tema_votos for delete to authenticated using (participante_id = auth.uid());


-- -----------------------------------------------------------------------------
-- 3) SORTEIO DE BRINDES
-- -----------------------------------------------------------------------------
create table sorteios (
  id uuid primary key default gen_random_uuid(),
  codigo text not null references eventos(codigo) on delete cascade,
  premio text not null check (length(trim(premio)) between 1 and 80),
  status text not null default 'aberto' check (status in ('aberto', 'sorteado')),
  vencedor_id uuid,
  vencedor_nome text,
  criado_em timestamptz not null default now(),
  sorteado_em timestamptz
);

alter table sorteios enable row level security;

create policy "ver sorteios" on sorteios for select to authenticated using (true);
create policy "dono cria sorteio" on sorteios for insert to authenticated
  with check (public.sou_dono(codigo) and status = 'aberto' and vencedor_id is null);
create policy "dono apaga sorteio" on sorteios for delete to authenticated using (public.sou_dono(codigo));
-- (sem regra de UPDATE: o vencedor só é gravado pela função sortear() abaixo)

create table sorteio_participantes (
  sorteio_id uuid not null references sorteios(id) on delete cascade,
  participante_id uuid not null default auth.uid(),
  nome text not null check (length(nome) between 1 and 60),
  codigo text not null,
  primary key (sorteio_id, participante_id)
);

alter table sorteio_participantes enable row level security;

create policy "ver participantes" on sorteio_participantes for select to authenticated using (true);
create policy "entrar no sorteio (aberto)" on sorteio_participantes for insert to authenticated with check (
  participante_id = auth.uid()
  and exists (select 1 from sorteios s where s.id = sorteio_id and s.status = 'aberto' and s.codigo = sorteio_participantes.codigo)
);

-- o servidor sorteia (só o dono pode chamar); pode chamar de novo pra "sortear outro"
create function public.sortear(p_sorteio uuid)
returns table (vencedor_id uuid, vencedor_nome text)
language plpgsql security definer set search_path = public as $$
declare
  v_codigo text;
  v record;
begin
  select codigo into v_codigo from sorteios where id = p_sorteio;
  if v_codigo is null then raise exception 'Sorteio não encontrado.'; end if;
  if not public.sou_dono(v_codigo) then raise exception 'Só o dono do evento sorteia.'; end if;

  select sp.participante_id, sp.nome into v
  from sorteio_participantes sp where sp.sorteio_id = p_sorteio
  order by random() limit 1;
  if v.participante_id is null then raise exception 'Ninguém entrou no sorteio ainda.'; end if;

  update sorteios
     set status = 'sorteado', vencedor_id = v.participante_id, vencedor_nome = v.nome, sorteado_em = now()
   where id = p_sorteio;

  return query select v.participante_id, v.nome;
end $$;

revoke execute on function public.sortear(uuid) from public, anon;
grant execute on function public.sortear(uuid) to authenticated;


-- -----------------------------------------------------------------------------
-- 4) TEMPO REAL
-- -----------------------------------------------------------------------------
alter publication supabase_realtime add table reacoes;
alter publication supabase_realtime add table temas;
alter publication supabase_realtime add table tema_votos;
alter publication supabase_realtime add table sorteios;
alter publication supabase_realtime add table sorteio_participantes;
alter table temas replica identity full;
alter table tema_votos replica identity full;
alter table sorteios replica identity full;
alter table sorteio_participantes replica identity full;


-- -----------------------------------------------------------------------------
-- 5) EXEMPLOS no humor #30
-- -----------------------------------------------------------------------------
insert into temas (codigo, participante_id, nome, texto, criado_em) values
  ('30', gen_random_uuid(), 'Bia', 'Grupo da família no WhatsApp', now() - interval '12 minutes'),
  ('30', gen_random_uuid(), 'Caio', 'Academia em janeiro', now() - interval '8 minutes'),
  ('30', gen_random_uuid(), 'Duda', 'Reunião que podia ser um e-mail', now() - interval '3 minutes');
