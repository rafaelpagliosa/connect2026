-- =============================================================================
-- 017 — Painel administrativo (/adm)
-- Rode DEPOIS do 016 (usa o controle de tentativas dele).
--
-- >>> ANTES DE RODAR: troque o código secreto na linha marcada com  >>> TROQUE <<<
--     (é com ele que alguém vira administrador em /adm. Depois dá pra trocar
--      pelo próprio painel, em Configurações.)
--
-- O que cria:
--   - admins            → quem é administrador
--   - admin_config      → o código secreto (guardado criptografado, ninguém lê)
--   - admin_log         → registro de tudo que os administradores fazem
--   - banidos           → contas/aparelhos suspensos (não conseguem mandar nada)
--   - palavras_proibidas→ o banco recusa textos com essas palavras
--   - funções adm_*     → tudo do painel (só funcionam pra administrador)
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;


-- -----------------------------------------------------------------------------
-- 1) TABELAS
-- -----------------------------------------------------------------------------
create table if not exists admins (
  usuario_id uuid primary key references auth.users(id) on delete cascade,
  criado_em timestamptz not null default now()
);
alter table admins enable row level security;            -- sem regras: só pelas funções

create table if not exists admin_config (
  id int primary key default 1 check (id = 1),
  segredo_hash text not null
);
alter table admin_config enable row level security;      -- ninguém lê o hash

-- >>> TROQUE <<<  o texto entre aspas pelo SEU código secreto (mínimo 8 caracteres)
insert into admin_config (id, segredo_hash)
values (1, extensions.crypt('TROQUE-ESTE-CODIGO', extensions.gen_salt('bf')))
on conflict (id) do nothing;   -- rodar de novo NÃO apaga um código já trocado

create table if not exists admin_log (
  id bigint generated always as identity primary key,
  admin_id uuid,
  acao text not null,
  alvo text,
  detalhe jsonb,
  criado_em timestamptz not null default now()
);
create index if not exists admin_log_recentes on admin_log (criado_em desc);
alter table admin_log enable row level security;

create table if not exists banidos (
  usuario_id uuid primary key,
  nome text,
  motivo text check (motivo is null or length(motivo) <= 300),
  por uuid,
  criado_em timestamptz not null default now()
);
alter table banidos enable row level security;

create table if not exists palavras_proibidas (
  palavra text primary key check (palavra ~ '^[a-z0-9]+( [a-z0-9]+)*$' and length(palavra) between 2 and 60),
  criado_por uuid default auth.uid(),
  criado_em timestamptz not null default now()
);
alter table palavras_proibidas enable row level security;


-- -----------------------------------------------------------------------------
-- 2) QUEM É ADMIN
-- -----------------------------------------------------------------------------
create or replace function public.eh_admin() returns boolean
language sql security definer set search_path = public stable as $$
  select exists (select 1 from admins where usuario_id = auth.uid());
$$;
grant execute on function public.eh_admin() to authenticated;

create or replace function public.exigir_admin() returns void
language plpgsql security definer set search_path = public stable as $$
begin
  if not public.eh_admin() then
    raise exception 'Acesso restrito à administração.' using errcode = 'P0001';
  end if;
end $$;
revoke execute on function public.exigir_admin() from public, anon, authenticated;

create or replace function public.adm_registrar(p_acao text, p_alvo text, p_detalhe jsonb default null) returns void
language sql security definer set search_path = public as $$
  insert into admin_log (admin_id, acao, alvo, detalhe) values (auth.uid(), p_acao, p_alvo, p_detalhe);
$$;
revoke execute on function public.adm_registrar(text, text, jsonb) from public, anon, authenticated;

-- confere o código secreto (com limite de tentativas)
create or replace function public.codigo_admin_confere(p_codigo text) returns boolean
language plpgsql security definer set search_path = public, extensions volatile as $$
declare
  quem text := coalesce(auth.uid()::text, 'sem-login');
  h text;
begin
  if public.usos_recentes('adm-erro:' || quem, interval '1 hour') >= 5
     or public.usos_recentes('adm-erro', interval '1 hour') >= 30 then
    raise exception 'Muitas tentativas erradas. Tente de novo mais tarde.' using errcode = 'P0001';
  end if;
  select segredo_hash into h from admin_config where id = 1;
  if h is null then return false; end if;
  if extensions.crypt('TROQUE-ESTE-CODIGO', h) = h then
    raise exception 'O código secreto ainda é o padrão. Troque no script 017 e rode de novo a parte do admin_config.' using errcode = 'P0001';
  end if;
  if extensions.crypt(coalesce(p_codigo, ''), h) = h then
    return true;
  end if;
  perform public.registrar_uso('adm-erro:' || quem);
  perform public.registrar_uso('adm-erro');
  return false;
end $$;
revoke execute on function public.codigo_admin_confere(text) from public, anon;
grant execute on function public.codigo_admin_confere(text) to authenticated;

-- a conta logada vira admin (precisa do código secreto)
create or replace function public.tornar_admin(p_codigo text) returns boolean
language plpgsql security definer set search_path = public volatile as $$
begin
  if auth.uid() is null or coalesce((select is_anonymous from auth.users where id = auth.uid()), true) then
    raise exception 'Entre com uma conta de e-mail primeiro.' using errcode = 'P0001';
  end if;
  if not public.codigo_admin_confere(p_codigo) then
    return false;
  end if;
  insert into admins (usuario_id) values (auth.uid()) on conflict do nothing;
  perform public.adm_registrar('virou admin', auth.uid()::text);
  return true;
end $$;
revoke execute on function public.tornar_admin(text) from public, anon;
grant execute on function public.tornar_admin(text) to authenticated;

-- conta criada pelo /adm (metadado admin=1) não ganha perfil público de artista
create or replace function public.criar_perfil() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  base text;
begin
  if new.is_anonymous or coalesce(new.raw_user_meta_data->>'admin', '') = '1' then
    return new;
  end if;

  base := coalesce(
    nullif(new.raw_user_meta_data->>'handle', ''),
    regexp_replace(lower(coalesce(new.raw_user_meta_data->>'nome', split_part(new.email, '@', 1))), '[^a-z0-9]', '', 'g')
  );
  if base = '' then base := 'conta'; end if;
  while exists (select 1 from perfis where handle = base) loop   -- @ único
    base := base || floor(random() * 10)::int;
  end loop;

  insert into perfis (id, nome, papel, handle)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data->>'nome', ''), split_part(new.email, '@', 1)),
    coalesce(nullif(new.raw_user_meta_data->>'papel', ''), 'artista'),
    base
  );
  return new;
end $$;


-- -----------------------------------------------------------------------------
-- 3) BANIDOS: não mandam nada em lugar nenhum
-- -----------------------------------------------------------------------------
create or replace function public.bloquear_banido() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and exists (select 1 from banidos where usuario_id = auth.uid()) then
    raise exception 'Seu acesso ao CONNECT foi suspenso pela administração.' using errcode = 'P0001';
  end if;
  return new;
end $$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'pedidos', 'pedido_hypes', 'recados', 'recado_curtidas', 'presentes',
    'mensagens', 'enquetes', 'enquete_votos', 'perguntas_rapidas', 'rapida_respostas',
    'reacoes', 'temas', 'tema_votos', 'sorteios', 'sorteio_participantes',
    'fotos_evento', 'publicacoes', 'publicacao_curtidas', 'stories',
    'eventos', 'evento_parceiros', 'participantes'
  ] loop
    execute format('drop trigger if exists bloquear_banido on %I', t);
    execute format('create trigger bloquear_banido before insert on %I for each row execute function public.bloquear_banido()', t);
  end loop;
end $$;

drop trigger if exists bloquear_banido on perfis;
create trigger bloquear_banido before update on perfis for each row execute function public.bloquear_banido();

-- banido também não sobe imagem
create or replace function public.cabe_mais_imagem() returns boolean
language sql security definer set search_path = '' stable as $$
  select not exists (select 1 from public.banidos b where b.usuario_id = auth.uid())
    and (
      select count(*) from storage.objects o
      where o.bucket_id = 'imagens' and (storage.foldername(o.name))[1] = auth.uid()::text
    ) < case when exists (select 1 from public.perfis p where p.id = auth.uid()) then 500 else 60 end;
$$;

-- admin apaga imagem de qualquer um (moderação)
drop policy if exists "imagens: admin apaga" on storage.objects;
create policy "imagens: admin apaga" on storage.objects
  for delete to authenticated using (bucket_id = 'imagens' and public.eh_admin());


-- -----------------------------------------------------------------------------
-- 4) PALAVRAS PROIBIDAS
--    Compara sem acento, sem maiúscula e com "leet" (0→o, 1→i, 3→e, 4→a, 5→s,
--    7→t, @→a, $→s), palavra inteira. Ex.: "B0B@" pega "boba".
-- -----------------------------------------------------------------------------
create or replace function public.normalizar_texto(t text) returns text
language sql immutable as $$
  select trim(regexp_replace(
    translate(lower(coalesce(t, '')),
      'áàâãäéèêëíìîïóòôõöúùûüçñ013457@$',
      'aaaaaeeeeiiiiooooouuuucnoieastas'),
    '[^a-z0-9]+', ' ', 'g'));
$$;

create or replace function public.tem_palavra_proibida(t text) returns boolean
language sql security definer set search_path = public stable as $$
  select t is not null and exists (
    select 1 from palavras_proibidas
    where ' ' || public.normalizar_texto(t) || ' ' like '% ' || palavra || ' %'
  );
$$;

create or replace function public.filtrar_palavras() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  dados jsonb := to_jsonb(new);
  col text;
begin
  if not exists (select 1 from palavras_proibidas) then return new; end if;
  foreach col in array tg_argv loop
    if public.tem_palavra_proibida(dados->>col) then
      raise exception 'O texto tem uma palavra não permitida no CONNECT. Reescreva e tente de novo.' using errcode = 'P0001';
    end if;
  end loop;
  return new;
end $$;

do $$
declare
  r record;
begin
  for r in select * from (values
    ('pedidos',               array['nome', 'musica', 'artista']),
    ('recados',               array['nome', 'texto']),
    ('presentes',             array['nome']),
    ('mensagens',             array['nome', 'texto']),
    ('temas',                 array['nome', 'texto']),
    ('fotos_evento',          array['nome']),
    ('publicacoes',           array['texto']),
    ('stories',               array['texto']),
    ('perfis',                array['nome', 'handle', 'bio']),
    ('eventos',               array['titulo', 'local', 'descricao']),
    ('participantes',         array['nome']),
    ('sorteio_participantes', array['nome']),
    ('sorteios',              array['premio']),
    ('enquetes',              array['pergunta', 'opcoes']),
    ('perguntas_rapidas',     array['texto'])
  ) as x(tabela, cols)
  loop
    execute format('drop trigger if exists filtrar_palavras on %I', r.tabela);
    execute format('create trigger filtrar_palavras before insert or update on %I for each row execute function public.filtrar_palavras(%s)',
      r.tabela, (select string_agg(quote_literal(c), ', ') from unnest(r.cols) c));
  end loop;
end $$;


-- -----------------------------------------------------------------------------
-- 5) FUNÇÕES DO PAINEL (todas começam conferindo se é admin)
-- -----------------------------------------------------------------------------

-- números da visão geral
create or replace function public.adm_resumo() returns jsonb
language plpgsql security definer set search_path = public stable as $$
declare
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  perform public.exigir_admin();
  return jsonb_build_object(
    'contas',            (select count(*) from auth.users where not coalesce(is_anonymous, false)),
    'contas_7d',         (select count(*) from auth.users where not coalesce(is_anonymous, false) and created_at > now() - interval '7 days'),
    'artistas',          (select count(*) from perfis where papel in ('artista', 'palestrante', 'comediante')),
    'parceiros',         (select count(*) from perfis where papel = 'parceiro'),
    'eventos',           (select count(*) from eventos),
    'eventos_hoje',      (select count(*) from eventos where data = hoje and encerrado_em is null),
    'eventos_futuros',   (select count(*) from eventos where data > hoje),
    'participantes',     (select count(*) from participantes),
    'participantes_7d',  (select count(*) from participantes where criado_em > now() - interval '7 days'),
    'pedidos',           (select count(*) from pedidos),
    'recados',           (select count(*) from recados),
    'mensagens',         (select count(*) from mensagens),
    'fotos',             (select count(*) from fotos_evento),
    'publicacoes',       (select count(*) from publicacoes),
    'presentes',         (select count(*) from presentes),
    'banidos',           (select count(*) from banidos),
    'palavras',          (select count(*) from palavras_proibidas),
    'admins',            (select count(*) from admins),
    'hoje', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'codigo', e.codigo, 'titulo', e.titulo, 'tipo', e.tipo, 'local', e.local, 'hora', e.hora,
        'dono', p.nome, 'participantes', (select count(*) from participantes x where x.codigo = e.codigo)
      ) order by e.hora nulls last), '[]'::jsonb)
      from eventos e left join perfis p on p.id = e.dono_id
      where e.data = hoje and e.encerrado_em is null
    ),
    'por_dia', (
      select coalesce(jsonb_agg(jsonb_build_object('dia', d::date, 'participantes',
        (select count(*) from participantes x where (x.criado_em at time zone 'America/Sao_Paulo')::date = d::date)) order by d), '[]'::jsonb)
      from generate_series(hoje - 13, hoje, interval '1 day') d
    )
  );
end $$;

-- contas (artistas, parceiros, admins)
create or replace function public.adm_contas(p_busca text default null) returns jsonb
language plpgsql security definer set search_path = public stable as $$
declare
  b text := nullif(trim(coalesce(p_busca, '')), '');
begin
  perform public.exigir_admin();
  return (
    select coalesce(jsonb_agg(x.j order by x.criado desc), '[]'::jsonb) from (
      select u.created_at as criado, jsonb_build_object(
        'id', u.id, 'email', u.email, 'criado_em', u.created_at, 'ultimo_acesso', u.last_sign_in_at,
        'nome', p.nome, 'handle', p.handle, 'papel', p.papel, 'foto', p.foto,
        'admin', exists (select 1 from admins a where a.usuario_id = u.id),
        'banido', exists (select 1 from banidos bn where bn.usuario_id = u.id),
        'cadastro_completo', exists (select 1 from perfis_privados pp where pp.id = u.id),
        'eventos', (select count(*) from eventos e where e.dono_id = u.id)
      ) as j
      from auth.users u
      left join perfis p on p.id = u.id
      where not coalesce(u.is_anonymous, false)
        and (b is null or u.email ilike '%' || b || '%' or p.nome ilike '%' || b || '%' or p.handle ilike '%' || b || '%')
      order by u.created_at desc
      limit 300
    ) x
  );
end $$;

-- dados privados de uma conta (fica registrado no log)
create or replace function public.adm_cadastro(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public volatile as $$
declare
  r jsonb;
begin
  perform public.exigir_admin();
  select to_jsonb(pp) into r from perfis_privados pp where pp.id = p_id;
  perform public.adm_registrar('viu dados privados', p_id::text);
  return r;
end $$;

-- eventos (todos)
create or replace function public.adm_eventos(p_busca text default null) returns jsonb
language plpgsql security definer set search_path = public stable as $$
declare
  b text := nullif(trim(coalesce(p_busca, '')), '');
begin
  perform public.exigir_admin();
  return (
    select coalesce(jsonb_agg(x.j order by x.data desc nulls last, x.criado desc), '[]'::jsonb) from (
      select e.data, e.criado_em as criado, jsonb_build_object(
        'codigo', e.codigo, 'titulo', e.titulo, 'tipo', e.tipo, 'local', e.local, 'data', e.data, 'hora', e.hora,
        'capa', e.capa, 'encerrado_em', e.encerrado_em, 'criado_em', e.criado_em,
        'dono_id', e.dono_id, 'dono', p.nome, 'dono_handle', p.handle,
        'participantes', (select count(*) from participantes x where x.codigo = e.codigo),
        'pedidos', (select count(*) from pedidos x where x.codigo = e.codigo),
        'fotos', (select count(*) from fotos_evento x where x.codigo = e.codigo)
      ) as j
      from eventos e
      left join perfis p on p.id = e.dono_id
      where b is null or e.codigo = b or e.titulo ilike '%' || b || '%' or e.local ilike '%' || b || '%' or p.nome ilike '%' || b || '%'
      order by e.data desc nulls last
      limit 300
    ) x
  );
end $$;

-- finalizar / reabrir qualquer evento
create or replace function public.adm_finalizar(p_codigo text, p_finalizar boolean) returns void
language plpgsql security definer set search_path = public volatile as $$
begin
  perform public.exigir_admin();
  update eventos
     set encerrado_em = case when p_finalizar then now() else null end,
         ao_vivo = not p_finalizar
   where codigo = p_codigo;
  perform public.adm_registrar(case when p_finalizar then 'finalizou evento' else 'reabriu evento' end, p_codigo);
end $$;

-- apagar qualquer coisa da moderação (guarda uma cópia no log)
create or replace function public.adm_apagar(p_tabela text, p_id text) returns void
language plpgsql security definer set search_path = public volatile as $$
declare
  pk text;
  copia jsonb;
begin
  perform public.exigir_admin();
  if p_tabela not in ('pedidos', 'recados', 'presentes', 'mensagens', 'temas', 'fotos_evento',
                      'publicacoes', 'stories', 'eventos', 'enquetes', 'sorteios', 'perguntas_rapidas') then
    raise exception 'Tabela não permitida.' using errcode = 'P0001';
  end if;
  pk := case when p_tabela = 'eventos' then 'codigo' else 'id' end;
  execute format('select to_jsonb(t) from %I t where t.%I::text = $1', p_tabela, pk) using p_id into copia;
  execute format('delete from %I where %I::text = $1', p_tabela, pk) using p_id;
  perform public.adm_registrar('apagou ' || p_tabela, p_id, copia);
end $$;

-- banir / desbanir (conta ou aparelho anônimo)
create or replace function public.adm_banir(p_usuario uuid, p_nome text default null, p_motivo text default null) returns void
language plpgsql security definer set search_path = public volatile as $$
begin
  perform public.exigir_admin();
  if exists (select 1 from admins where usuario_id = p_usuario) then
    raise exception 'Não dá pra banir um administrador.' using errcode = 'P0001';
  end if;
  insert into banidos (usuario_id, nome, motivo, por)
  values (p_usuario, left(p_nome, 80), nullif(trim(coalesce(p_motivo, '')), ''), auth.uid())
  on conflict (usuario_id) do update set motivo = excluded.motivo, nome = coalesce(excluded.nome, banidos.nome);
  perform public.adm_registrar('baniu', p_usuario::text, jsonb_build_object('nome', p_nome, 'motivo', p_motivo));
end $$;

create or replace function public.adm_desbanir(p_usuario uuid) returns void
language plpgsql security definer set search_path = public volatile as $$
begin
  perform public.exigir_admin();
  delete from banidos where usuario_id = p_usuario;
  perform public.adm_registrar('desbaniu', p_usuario::text);
end $$;

create or replace function public.adm_banidos() returns jsonb
language plpgsql security definer set search_path = public stable as $$
begin
  perform public.exigir_admin();
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'usuario_id', b.usuario_id, 'nome', coalesce(p.nome, b.nome), 'email', u.email,
      'anonimo', coalesce(u.is_anonymous, true), 'motivo', b.motivo, 'criado_em', b.criado_em,
      'por', (select email from auth.users x where x.id = b.por)
    ) order by b.criado_em desc), '[]'::jsonb)
    from banidos b
    left join auth.users u on u.id = b.usuario_id
    left join perfis p on p.id = b.usuario_id
  );
end $$;

-- excluir conta de vez (apaga perfil, eventos e tudo ligado a ela)
create or replace function public.adm_excluir_conta(p_id uuid) returns void
language plpgsql security definer set search_path = public volatile as $$
declare
  copia jsonb;
begin
  perform public.exigir_admin();
  if exists (select 1 from admins where usuario_id = p_id) then
    raise exception 'Remova o acesso de administrador antes de excluir essa conta.' using errcode = 'P0001';
  end if;
  select jsonb_build_object('email', u.email, 'nome', p.nome, 'handle', p.handle) into copia
  from auth.users u left join perfis p on p.id = u.id where u.id = p_id;
  delete from auth.users where id = p_id;
  perform public.adm_registrar('excluiu conta', p_id::text, copia);
end $$;

-- palavras proibidas
create or replace function public.adm_palavras() returns jsonb
language plpgsql security definer set search_path = public stable as $$
begin
  perform public.exigir_admin();
  return (select coalesce(jsonb_agg(jsonb_build_object('palavra', palavra, 'criado_em', criado_em) order by palavra), '[]'::jsonb)
          from palavras_proibidas);
end $$;

create or replace function public.adm_adicionar_palavras(p_lista text[]) returns int
language plpgsql security definer set search_path = public volatile as $$
declare
  w text;
  n int := 0;
  novas text[] := '{}';
begin
  perform public.exigir_admin();
  foreach w in array coalesce(p_lista, '{}') loop
    w := public.normalizar_texto(w);
    if length(w) between 2 and 60 then
      insert into palavras_proibidas (palavra) values (w) on conflict do nothing;
      if found then n := n + 1; novas := novas || w; end if;
    end if;
  end loop;
  if n > 0 then perform public.adm_registrar('adicionou palavras', n::text, to_jsonb(novas)); end if;
  return n;
end $$;

create or replace function public.adm_remover_palavra(p_palavra text) returns void
language plpgsql security definer set search_path = public volatile as $$
begin
  perform public.exigir_admin();
  delete from palavras_proibidas where palavra = p_palavra;
  perform public.adm_registrar('removeu palavra', p_palavra);
end $$;

-- testar um texto contra a lista
create or replace function public.adm_testar_texto(p_texto text) returns boolean
language plpgsql security definer set search_path = public stable as $$
begin
  perform public.exigir_admin();
  return public.tem_palavra_proibida(p_texto);
end $$;

-- administradores
create or replace function public.adm_admins() returns jsonb
language plpgsql security definer set search_path = public stable as $$
begin
  perform public.exigir_admin();
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'usuario_id', a.usuario_id, 'email', u.email, 'nome', coalesce(p.nome, u.raw_user_meta_data->>'nome'),
      'criado_em', a.criado_em, 'ultimo_acesso', u.last_sign_in_at, 'eu', a.usuario_id = auth.uid()
    ) order by a.criado_em), '[]'::jsonb)
    from admins a join auth.users u on u.id = a.usuario_id left join perfis p on p.id = a.usuario_id
  );
end $$;

create or replace function public.adm_promover(p_id uuid) returns void
language plpgsql security definer set search_path = public volatile as $$
begin
  perform public.exigir_admin();
  if coalesce((select is_anonymous from auth.users where id = p_id), true) then
    raise exception 'Só contas com e-mail podem ser administradoras.' using errcode = 'P0001';
  end if;
  delete from banidos where usuario_id = p_id;
  insert into admins (usuario_id) values (p_id) on conflict do nothing;
  perform public.adm_registrar('deu acesso de admin', p_id::text);
end $$;

create or replace function public.adm_remover_admin(p_id uuid) returns void
language plpgsql security definer set search_path = public volatile as $$
begin
  perform public.exigir_admin();
  if (select count(*) from admins) <= 1 then
    raise exception 'Precisa ficar pelo menos um administrador.' using errcode = 'P0001';
  end if;
  delete from admins where usuario_id = p_id;
  perform public.adm_registrar('tirou acesso de admin', p_id::text);
end $$;

create or replace function public.adm_trocar_codigo(p_atual text, p_novo text) returns void
language plpgsql security definer set search_path = public, extensions volatile as $$
begin
  perform public.exigir_admin();
  if length(coalesce(p_novo, '')) < 8 then
    raise exception 'O código novo precisa de pelo menos 8 caracteres.' using errcode = 'P0001';
  end if;
  if not public.codigo_admin_confere(p_atual) then
    raise exception 'O código atual não confere.' using errcode = 'P0001';
  end if;
  update admin_config set segredo_hash = extensions.crypt(p_novo, extensions.gen_salt('bf')) where id = 1;
  perform public.adm_registrar('trocou o código secreto', null);
end $$;

-- registro de ações
create or replace function public.adm_log(p_limite int default 200) returns jsonb
language plpgsql security definer set search_path = public stable as $$
begin
  perform public.exigir_admin();
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', l.id, 'acao', l.acao, 'alvo', l.alvo, 'detalhe', l.detalhe, 'criado_em', l.criado_em,
      'admin', coalesce(u.email, '—')
    ) order by l.id desc), '[]'::jsonb)
    from (select * from admin_log order by id desc limit least(greatest(p_limite, 1), 1000)) l
    left join auth.users u on u.id = l.admin_id
  );
end $$;

-- quem pode chamar o quê
do $$
declare
  f text;
begin
  foreach f in array array[
    'adm_resumo()', 'adm_contas(text)', 'adm_cadastro(uuid)', 'adm_eventos(text)', 'adm_finalizar(text, boolean)',
    'adm_apagar(text, text)', 'adm_banir(uuid, text, text)', 'adm_desbanir(uuid)', 'adm_banidos()',
    'adm_excluir_conta(uuid)', 'adm_palavras()', 'adm_adicionar_palavras(text[])', 'adm_remover_palavra(text)',
    'adm_testar_texto(text)', 'adm_admins()', 'adm_promover(uuid)', 'adm_remover_admin(uuid)',
    'adm_trocar_codigo(text, text)', 'adm_log(int)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
