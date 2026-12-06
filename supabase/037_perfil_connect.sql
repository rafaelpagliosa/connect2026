-- =============================================================================
-- 037 — Perfil oficial do CONNECT (publicações e stories feitos pelo /adm)
-- Rode DEPOIS do 036. Pode rodar de novo.
--
--  - cria a conta "CONNECT" (@connect). Ninguém faz login nela: a senha é
--    aleatória e descartada. Quem publica é o admin, pelas funções adm_connect_*
--  - publicações e stories ganham "tipos": em quais tipos de evento aparecem
--    (show, palestra, humor). Vazio/null = em TODOS os eventos.
--  - o app mostra o que o CONNECT publica no feed e nos stories de todo evento
--    (respeitando os tipos), com selo de oficial.
-- =============================================================================

-- 1) novo papel "connect" (só esta conta usa)
alter table perfis drop constraint if exists perfis_papel_check;
alter table perfis add constraint perfis_papel_check
  check (papel in ('artista', 'palestrante', 'comediante', 'parceiro', 'connect'));

-- 2) a conta (o gatilho ao_criar_usuario cria o perfil a partir do metadata)
do $$
declare novo uuid := gen_random_uuid();
begin
  if exists (select 1 from perfis where papel = 'connect') then return; end if;
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    created_at, updated_at, raw_app_meta_data, raw_user_meta_data, is_anonymous,
    confirmation_token, recovery_token, email_change_token_new, email_change
  ) values (
    novo, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    'oficial@connect.invalid', extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf')), now(),
    now(), now(), '{"provider":"email","providers":["email"]}'::jsonb,
    '{"nome":"CONNECT","handle":"connect","papel":"connect"}'::jsonb, false,
    '', '', '', ''
  );
  -- se o gatilho não criou (ou criou com outro papel), garante aqui
  insert into perfis (id, nome, papel, handle, bio, foto)
  values (novo, 'CONNECT', 'connect', 'connect', 'Perfil oficial do CONNECT ✨', 'assets/icon/icon-192.png')
  on conflict (id) do update set papel = 'connect';
  update perfis set bio = 'Perfil oficial do CONNECT ✨', foto = 'assets/icon/icon-192.png'
  where id = novo and bio = '' and foto is null;
end $$;

create or replace function public.perfil_connect_id() returns uuid
language sql security definer set search_path = public stable as $$
  select id from perfis where papel = 'connect' limit 1;
$$;
grant execute on function public.perfil_connect_id() to authenticated, anon;

-- 3) em quais tipos de evento aparece (null = todos)
alter table publicacoes add column if not exists tipos text[];
alter table stories add column if not exists tipos text[];
alter table publicacoes drop constraint if exists tipos_validos;
alter table publicacoes add constraint tipos_validos check (tipos is null or tipos <@ array['show', 'palestra', 'humor']);
alter table stories drop constraint if exists tipos_validos;
alter table stories add constraint tipos_validos check (tipos is null or tipos <@ array['show', 'palestra', 'humor']);

-- ninguém além do admin publica como CONNECT (nem tenta pelo app)
create or replace function public.proteger_connect() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.autor_id = public.perfil_connect_id() and not public.eh_admin() then
    raise exception 'Só a administração publica no perfil do CONNECT.' using errcode = 'P0001';
  end if;
  if new.autor_id <> coalesce(public.perfil_connect_id(), '00000000-0000-0000-0000-000000000000'::uuid) then
    new.tipos := null;   -- "tipos" é só do CONNECT
  end if;
  return new;
end $$;

drop trigger if exists proteger_connect on publicacoes;
create trigger proteger_connect before insert on publicacoes for each row execute function public.proteger_connect();
drop trigger if exists proteger_connect on stories;
create trigger proteger_connect before insert on stories for each row execute function public.proteger_connect();

-- 4) funções do /adm
create or replace function public.adm_connect_publicar(p_texto text, p_imagem text, p_tipos text[] default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare novo uuid; c uuid := public.perfil_connect_id();
begin
  perform public.exigir_admin();
  if c is null then raise exception 'Perfil do CONNECT não existe. Rode o script 037 de novo.' using errcode = 'P0001'; end if;
  insert into publicacoes (codigo, autor_id, texto, imagem, tipos)
  values (null, c, coalesce(trim(p_texto), ''), nullif(p_imagem, ''), nullif(p_tipos, '{}'))
  returning id into novo;
  perform public.adm_registrar('publicou no perfil do CONNECT', novo::text, jsonb_build_object('tipos', p_tipos));
  return novo;
end $$;

create or replace function public.adm_connect_story(p_imagem text, p_texto text, p_estilo jsonb default null, p_tipos text[] default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare novo uuid; c uuid := public.perfil_connect_id();
begin
  perform public.exigir_admin();
  if c is null then raise exception 'Perfil do CONNECT não existe. Rode o script 037 de novo.' using errcode = 'P0001'; end if;
  insert into stories (autor_id, imagem, texto, estilo, tipos)
  values (c, nullif(p_imagem, ''), nullif(trim(coalesce(p_texto, '')), ''), p_estilo, nullif(p_tipos, '{}'))
  returning id into novo;
  perform public.adm_registrar('postou story no perfil do CONNECT', novo::text, jsonb_build_object('tipos', p_tipos));
  return novo;
end $$;

create or replace function public.adm_connect_editar(p_id uuid, p_visivel boolean, p_tipos text[])
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.exigir_admin();
  update publicacoes set visivel = p_visivel, tipos = nullif(p_tipos, '{}')
  where id = p_id and autor_id = public.perfil_connect_id();
end $$;

create or replace function public.adm_connect_apagar(p_tipo text, p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.exigir_admin();
  if p_tipo = 'story' then
    delete from stories where id = p_id and autor_id = public.perfil_connect_id();
  else
    delete from publicacoes where id = p_id and autor_id = public.perfil_connect_id();
  end if;
  perform public.adm_registrar('apagou do perfil do CONNECT', p_id::text, jsonb_build_object('tipo', p_tipo));
end $$;

create or replace function public.adm_connect_perfil(p_nome text, p_bio text, p_foto text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.exigir_admin();
  update perfis set nome = coalesce(nullif(trim(p_nome), ''), nome), bio = coalesce(p_bio, ''), foto = coalesce(nullif(p_foto, ''), 'assets/icon/icon-192.png')
  where id = public.perfil_connect_id();
  perform public.adm_registrar('editou o perfil do CONNECT', null, null);
end $$;

-- tudo do CONNECT (inclusive stories vencidos, pro histórico do painel)
create or replace function public.adm_connect_conteudo()
returns jsonb language plpgsql security definer set search_path = public stable as $$
declare c uuid := public.perfil_connect_id();
begin
  perform public.exigir_admin();
  return jsonb_build_object(
    'perfil', (select to_jsonb(p) from (select id, nome, handle, bio, foto from perfis where id = c) p),
    'publicacoes', coalesce((select jsonb_agg(to_jsonb(x) order by x.criado_em desc) from (
      select p.id, p.texto, p.imagem, p.visivel, p.tipos, p.criado_em,
             (select count(*) from publicacao_curtidas pc where pc.publicacao_id = p.id) as curtidas
      from publicacoes p where p.autor_id = c) x), '[]'::jsonb),
    'stories', coalesce((select jsonb_agg(to_jsonb(x) order by x.criado_em desc) from (
      select s.id, s.texto, s.imagem, s.estilo, s.tipos, s.criado_em,
             (select count(*) from story_vistos v where v.story_id = s.id) as vistos
      from stories s where s.autor_id = c and s.criado_em > now() - interval '7 days') x), '[]'::jsonb)
  );
end $$;

revoke all on function public.adm_connect_publicar(text, text, text[]) from public, anon;
revoke all on function public.adm_connect_story(text, text, jsonb, text[]) from public, anon;
revoke all on function public.adm_connect_editar(uuid, boolean, text[]) from public, anon;
revoke all on function public.adm_connect_apagar(text, uuid) from public, anon;
revoke all on function public.adm_connect_perfil(text, text, text) from public, anon;
revoke all on function public.adm_connect_conteudo() from public, anon;
grant execute on function public.adm_connect_publicar(text, text, text[]) to authenticated;
grant execute on function public.adm_connect_story(text, text, jsonb, text[]) to authenticated;
grant execute on function public.adm_connect_editar(uuid, boolean, text[]) to authenticated;
grant execute on function public.adm_connect_apagar(text, uuid) to authenticated;
grant execute on function public.adm_connect_perfil(text, text, text) to authenticated;
grant execute on function public.adm_connect_conteudo() to authenticated;

-- 5) admin sobe imagens pro CONNECT: mesma cota de quem tem perfil (500)
create or replace function public.cabe_mais_imagem() returns boolean
language sql security definer set search_path = '' stable as $$
  select (
    select count(*) from storage.objects o
    where o.bucket_id = 'imagens' and (storage.foldername(o.name))[1] = auth.uid()::text
  ) < case when exists (select 1 from public.perfis p where p.id = auth.uid())
              or exists (select 1 from public.admins a where a.usuario_id = auth.uid()) then 500 else 60 end;
$$;
