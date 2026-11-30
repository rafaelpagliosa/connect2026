-- =============================================================================
-- 012 — Participantes no banco (com restringir/excluir) + cadastro completo
--        do artista (CPF, nascimento, endereço)
-- Rode no SQL Editor do Supabase (cole tudo e clique em Run).
--
-- PRIVACIDADE (LGPD):
--   - o que aparece pra todo mundo do evento: nome, mesa, foto/emoji
--   - data de nascimento do participante: tabela à parte, só a própria pessoa
--     e o DONO do evento leem (o dono vê a idade)
--   - CPF/endereço do artista: tabela privada, só o próprio dono da conta lê
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1) PARTICIPANTES (quem entrou no evento)
-- -----------------------------------------------------------------------------
create table participantes (
  codigo text not null references eventos(codigo) on delete cascade,
  participante_id uuid not null default auth.uid(),
  nome text not null check (length(trim(nome)) between 1 and 40),
  mesa int check (mesa is null or mesa between 1 and 9999),
  foto text check (foto is null or (foto not like 'data:%' and length(foto) <= 500)),
  emoji text check (emoji is null or length(emoji) <= 16),
  status text not null default 'ativo' check (status in ('ativo', 'bloqueado')),
  bloqueado_em timestamptz,
  aceitou_em timestamptz,
  criado_em timestamptz not null default now(),
  primary key (codigo, participante_id)
);

alter table participantes enable row level security;

create policy "ver participantes" on participantes for select to authenticated using (true);

-- entra em nome de si mesmo, sempre como "ativo"
create policy "entrar no evento" on participantes for insert to authenticated
  with check (participante_id = auth.uid() and status = 'ativo');

-- a pessoa edita o próprio perfil (o status ela NÃO muda: ver trigger abaixo);
-- o dono do evento pode mudar o status (restringir/liberar)
create policy "editar participante (eu ou dono)" on participantes for update to authenticated
  using (participante_id = auth.uid() or public.sou_dono(codigo))
  with check (participante_id = auth.uid() or public.sou_dono(codigo));

-- sair do evento: só se não estiver restringido (pra não "sair e entrar de novo");
-- o dono pode excluir qualquer um
create policy "sair ou excluir" on participantes for delete to authenticated
  using ((participante_id = auth.uid() and status = 'ativo') or public.sou_dono(codigo));

-- quem não é dono não mexe no status (nem no seu próprio)
create function public.proteger_status_participante() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.sou_dono(new.codigo) then
    new.status := old.status;
    new.bloqueado_em := old.bloqueado_em;
  elsif new.status is distinct from old.status then
    new.bloqueado_em := case when new.status = 'bloqueado' then now() else null end;
  end if;
  return new;
end $$;

create trigger antes_de_editar_participante
  before update on participantes
  for each row execute function public.proteger_status_participante();


-- data de nascimento do participante (privada: a pessoa e o dono do evento)
create table participantes_privado (
  codigo text not null,
  participante_id uuid not null default auth.uid(),
  nascimento date not null check (nascimento between date '1900-01-01' and current_date),
  primary key (codigo, participante_id),
  foreign key (codigo, participante_id) references participantes(codigo, participante_id) on delete cascade
);

alter table participantes_privado enable row level security;

create policy "ver nascimento (eu ou dono)" on participantes_privado for select to authenticated
  using (participante_id = auth.uid() or public.sou_dono(codigo));
create policy "informar meu nascimento" on participantes_privado for insert to authenticated
  with check (participante_id = auth.uid());
create policy "corrigir meu nascimento" on participantes_privado for update to authenticated
  using (participante_id = auth.uid()) with check (participante_id = auth.uid());


-- -----------------------------------------------------------------------------
-- 2) RESTRINGIDO NÃO INTERAGE: o banco recusa pedidos, recados, chat, fotos…
--    (mesma lista de tabelas da regra do "evento finalizado")
-- -----------------------------------------------------------------------------
create function public.bloquear_se_restringido() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from participantes
             where codigo = new.codigo and participante_id = auth.uid() and status = 'bloqueado') then
    raise exception 'Você foi restringido neste evento pelo organizador.' using errcode = 'P0001';
  end if;
  return new;
end $$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'pedidos', 'pedido_hypes', 'recados', 'recado_curtidas', 'presentes',
    'mensagens', 'enquete_votos', 'rapida_respostas',
    'reacoes', 'temas', 'tema_votos', 'sorteio_participantes',
    'fotos_evento', 'publicacao_curtidas'
  ] loop
    execute format(
      'create trigger participante_restringido before insert on %I for each row execute function public.bloquear_se_restringido()', t);
  end loop;
end $$;


-- -----------------------------------------------------------------------------
-- 3) CADASTRO COMPLETO DO ARTISTA/ORGANIZADOR (privado)
-- -----------------------------------------------------------------------------
-- CPF válido (dígitos verificadores), só números
create function public.cpf_valido(p text) returns boolean
language plpgsql immutable as $$
declare
  d int[];
  s int;
  r int;
  i int;
begin
  if p !~ '^\d{11}$' or p ~ '^(\d)\1{10}$' then return false; end if;
  d := array(select substr(p, i, 1)::int from generate_series(1, 11) i);
  s := 0; for i in 1..9 loop s := s + d[i] * (11 - i); end loop;
  r := (s * 10) % 11; if r = 10 then r := 0; end if;
  if r <> d[10] then return false; end if;
  s := 0; for i in 1..10 loop s := s + d[i] * (12 - i); end loop;
  r := (s * 10) % 11; if r = 10 then r := 0; end if;
  return r = d[11];
end $$;

create table perfis_privados (
  id uuid primary key default auth.uid() references perfis(id) on delete cascade,
  nome_completo text not null check (length(trim(nome_completo)) between 3 and 120),
  cpf text not null unique check (public.cpf_valido(cpf)),
  nascimento date not null check (nascimento between date '1900-01-01' and current_date - interval '16 years'),
  telefone text not null check (telefone ~ '^\d{10,11}$'),
  cep text not null check (cep ~ '^\d{8}$'),
  logradouro text not null check (length(trim(logradouro)) between 2 and 120),
  numero text not null check (length(trim(numero)) between 1 and 10),
  complemento text check (complemento is null or length(complemento) <= 60),
  bairro text not null check (length(trim(bairro)) between 2 and 80),
  cidade text not null check (length(trim(cidade)) between 2 and 80),
  uf text not null check (uf ~ '^[A-Z]{2}$'),
  atualizado_em timestamptz not null default now()
);

alter table perfis_privados enable row level security;

-- só o dono da conta lê e escreve (nem o app público, nem outros artistas)
create policy "ver meus dados" on perfis_privados for select to authenticated using (id = auth.uid());
create policy "salvar meus dados" on perfis_privados for insert to authenticated with check (id = auth.uid());
create policy "editar meus dados" on perfis_privados for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());


-- -----------------------------------------------------------------------------
-- 4) TEMPO REAL (lista do painel e contador do telão)
-- -----------------------------------------------------------------------------
alter publication supabase_realtime add table participantes;
alter table participantes replica identity full;
