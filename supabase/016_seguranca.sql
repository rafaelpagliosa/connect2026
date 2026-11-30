-- =============================================================================
-- 016 — Segurança (anti-abuso)
-- Rode no SQL Editor do Supabase (cole tudo e clique em Run).
-- Pode rodar de novo sem problema (o script se refaz por cima).
--
-- O que muda:
--   1) PIN do telão: no máximo 5 tentativas erradas a cada 10 min por pessoa
--      (e 30 por hora no evento todo) — acaba com o "chutar os 10.000 códigos"
--   2) Buscar parceiro pelo e-mail: só conta de verdade (não o público anônimo)
--      e no máximo 20 buscas por hora
--   3) Anti-spam: limite de envios por pessoa em pedidos, recados, presentes,
--      chat, temas, fotos, publicações, stories e criação de eventos
--   4) Imagens: o banco só aceita imagem do NOSSO Storage ou das imagens do app
--      (ninguém consegue apontar pra um link de fora)
--   5) Tamanho máximo nos textos que ainda não tinham limite
--   6) Ninguém troca o próprio "papel" (ex.: virar parceiro pra ganhar selo)
--   7) Cota de imagens no Storage por pessoa
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 0) CONTROLE DE TENTATIVAS (tabela interna: ninguém lê nem escreve pelo app)
-- -----------------------------------------------------------------------------
create table if not exists limites_uso (
  chave text not null,
  criado_em timestamptz not null default now()
);
create index if not exists limites_uso_chave on limites_uso (chave, criado_em desc);
alter table limites_uso enable row level security;   -- sem regras = fechado pro app

create or replace function public.usos_recentes(p_chave text, p_janela interval) returns int
language sql security definer set search_path = public stable as $$
  select count(*)::int from limites_uso where chave = p_chave and criado_em > now() - p_janela;
$$;

create or replace function public.registrar_uso(p_chave text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into limites_uso (chave) values (p_chave);
  -- faxina de vez em quando (o que tem mais de 1 dia não serve pra nada)
  if random() < 0.02 then
    delete from limites_uso where criado_em < now() - interval '1 day';
  end if;
end $$;

revoke execute on function public.usos_recentes(text, interval) from public, anon, authenticated;
revoke execute on function public.registrar_uso(text) from public, anon, authenticated;


-- -----------------------------------------------------------------------------
-- 1) PIN DO TELÃO com limite de tentativas erradas
-- -----------------------------------------------------------------------------
create or replace function public.validar_pin_telao(p_codigo text, p_pin text) returns boolean
language plpgsql security definer set search_path = public volatile as $$
declare
  quem text := coalesce(auth.uid()::text, 'sem-login');
  ok boolean;
begin
  if public.usos_recentes('pin-erro:' || p_codigo || ':' || quem, interval '10 minutes') >= 5
     or public.usos_recentes('pin-erro:' || p_codigo, interval '1 hour') >= 30 then
    raise exception 'Muitas tentativas erradas. Espere alguns minutos e tente de novo.' using errcode = 'P0001';
  end if;

  select exists (select 1 from evento_telao where codigo = p_codigo and pin = trim(p_pin)) into ok;

  if not ok then
    perform public.registrar_uso('pin-erro:' || p_codigo || ':' || quem);
    perform public.registrar_uso('pin-erro:' || p_codigo);
  end if;
  return ok;
end $$;

grant execute on function public.validar_pin_telao(text, text) to anon, authenticated;


-- -----------------------------------------------------------------------------
-- 2) BUSCAR PARCEIRO: só conta (não anônimo), com limite
-- -----------------------------------------------------------------------------
create or replace function public.buscar_parceiro(p_email text)
returns table (id uuid, nome text, papel text)
language plpgsql security definer set search_path = public volatile as $$
#variable_conflict use_column
begin
  if not exists (select 1 from perfis pf where pf.id = auth.uid()) then
    raise exception 'Entre na sua conta pra adicionar parceiros.' using errcode = 'P0001';
  end if;
  if public.usos_recentes('parceiro:' || auth.uid()::text, interval '1 hour') >= 20 then
    raise exception 'Muitas buscas seguidas. Tente de novo daqui a pouco.' using errcode = 'P0001';
  end if;
  perform public.registrar_uso('parceiro:' || auth.uid()::text);

  return query
    select p.id, p.nome, p.papel
    from auth.users u
    join perfis p on p.id = u.id
    where lower(u.email) = lower(trim(p_email));
end $$;

revoke execute on function public.buscar_parceiro(text) from public, anon;
grant execute on function public.buscar_parceiro(text) to authenticated;


-- -----------------------------------------------------------------------------
-- 3) ANTI-SPAM: no máximo N envios por pessoa numa janela de tempo
--    limitar_ritmo(coluna_da_pessoa, máximo, janela, mensagem)
-- -----------------------------------------------------------------------------
create or replace function public.limitar_ritmo() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  col text := tg_argv[0];
  maximo int := tg_argv[1]::int;
  janela interval := tg_argv[2]::interval;
  quem uuid;
  n int;
begin
  execute format('select ($1).%I', col) using new into quem;
  if quem is null then return new; end if;
  execute format('select count(*) from %I where %I = $1 and criado_em > now() - $2', tg_table_name, col)
    using quem, janela into n;
  if n >= maximo then
    raise exception '%', tg_argv[3] using errcode = 'P0001';
  end if;
  return new;
end $$;

do $$
declare
  r record;
begin
  for r in select * from (values
    ('pedidos',      'participante_id', 5,  '10 minutes', 'Você já pediu bastante música agora. Espere uns minutos pra pedir de novo.'),
    ('recados',      'participante_id', 8,  '5 minutes',  'Calma! Muitos recados seguidos. Espere um pouquinho.'),
    ('presentes',    'participante_id', 15, '5 minutes',  'Muitos presentes seguidos. Espere um pouquinho.'),
    ('mensagens',    'autor_id',        15, '1 minute',   'Calma! Você está mandando mensagens muito rápido.'),
    ('temas',        'participante_id', 5,  '10 minutes', 'Você já sugeriu bastante tema agora. Espere uns minutos.'),
    ('fotos_evento', 'participante_id', 10, '10 minutes', 'Muitas fotos seguidas. Espere uns minutos pra mandar mais.'),
    ('publicacoes',  'autor_id',        30, '1 hour',     'Muitas publicações em pouco tempo. Tente de novo mais tarde.'),
    ('stories',      'autor_id',        20, '1 hour',     'Muitos stories em pouco tempo. Tente de novo mais tarde.'),
    ('eventos',      'dono_id',         20, '1 day',      'Você já criou muitos eventos hoje. Tente de novo amanhã.')
  ) as x(tabela, col, maximo, janela, msg)
  loop
    execute format('create index if not exists %I on %I (%I, criado_em desc)', r.tabela || '_ritmo', r.tabela, r.col);
    execute format('drop trigger if exists limitar_ritmo on %I', r.tabela);
    execute format(
      'create trigger limitar_ritmo before insert on %I for each row execute function public.limitar_ritmo(%L, %L, %L, %L)',
      r.tabela, r.col, r.maximo::text, r.janela, r.msg);
  end loop;
end $$;


-- -----------------------------------------------------------------------------
-- 4) IMAGENS: só do nosso Storage (bucket "imagens") ou das imagens do app
--    ("not valid" = vale pro que entrar daqui pra frente, sem travar o que já existe)
-- -----------------------------------------------------------------------------
create or replace function public.imagem_permitida(p text) returns boolean
language sql immutable as $$
  select p is null
      or (p like 'assets/%' and p !~ '\.\.' and length(p) <= 200)
      or (p like 'https://zbtntmjlimmdqwrhdkvu.supabase.co/storage/v1/object/public/imagens/%' and length(p) <= 500);
$$;

alter table perfis       drop constraint if exists foto_permitida;
alter table eventos      drop constraint if exists capa_permitida;
alter table publicacoes  drop constraint if exists imagem_permitida;
alter table stories      drop constraint if exists imagem_permitida;
alter table fotos_evento drop constraint if exists imagem_permitida;

alter table perfis       add constraint foto_permitida   check (public.imagem_permitida(foto))   not valid;
alter table eventos      add constraint capa_permitida   check (public.imagem_permitida(capa))   not valid;
alter table publicacoes  add constraint imagem_permitida check (public.imagem_permitida(imagem)) not valid;
alter table stories      add constraint imagem_permitida check (public.imagem_permitida(imagem)) not valid;
alter table fotos_evento add constraint imagem_permitida check (public.imagem_permitida(imagem)) not valid;


-- -----------------------------------------------------------------------------
-- 5) TAMANHO DOS TEXTOS que ainda não tinham limite
--    (folgado em relação à tela, só pra barrar quem manda direto pela API)
-- -----------------------------------------------------------------------------
alter table pedidos drop constraint if exists pedidos_tamanhos;
alter table pedidos add constraint pedidos_tamanhos check (
  length(nome) between 1 and 60
  and length(musica) between 1 and 150
  and (artista is null or length(artista) <= 150)
  and (motivo is null or length(motivo) <= 200)
  and status in ('fila', 'tocada', 'recusada')
) not valid;

alter table perfis drop constraint if exists perfis_tamanhos;
alter table perfis add constraint perfis_tamanhos check (
  length(nome) between 1 and 60
  and handle ~ '^[a-z0-9._]{1,40}$'
  and length(bio) <= 500
  and (emoji is null or length(emoji) <= 16)
  and length(redes::text) <= 2000
) not valid;

alter table eventos drop constraint if exists eventos_tamanhos;
alter table eventos add constraint eventos_tamanhos check (
  length(titulo) between 1 and 100
  and length(local) <= 150
  and (descricao is null or length(descricao) <= 1000)
  and (hora is null or length(hora) <= 10)
) not valid;


-- -----------------------------------------------------------------------------
-- 6) PAPEL DA CONTA não muda pelo app (artista não vira parceiro e vice-versa)
-- -----------------------------------------------------------------------------
create or replace function public.proteger_papel() returns trigger
language plpgsql as $$
begin
  if new.papel is distinct from old.papel and auth.uid() is not null then
    raise exception 'O tipo da conta não pode ser trocado por aqui.' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists proteger_papel on perfis;
create trigger proteger_papel before update on perfis
  for each row execute function public.proteger_papel();


-- -----------------------------------------------------------------------------
-- 7) COTA NO STORAGE: conta = até 500 imagens; público anônimo = até 60
-- -----------------------------------------------------------------------------
create or replace function public.cabe_mais_imagem() returns boolean
language sql security definer set search_path = '' stable as $$
  select (
    select count(*) from storage.objects o
    where o.bucket_id = 'imagens' and (storage.foldername(o.name))[1] = auth.uid()::text
  ) < case when exists (select 1 from public.perfis p where p.id = auth.uid()) then 500 else 60 end;
$$;

grant execute on function public.cabe_mais_imagem() to authenticated;

drop policy if exists "imagens: subir na minha pasta" on storage.objects;
create policy "imagens: subir na minha pasta" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'imagens'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.cabe_mais_imagem()
  );
