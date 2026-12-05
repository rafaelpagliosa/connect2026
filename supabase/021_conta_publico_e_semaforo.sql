-- =============================================================================
-- 021 — Conta do público (e-mail + senha pra interagir) + semáforo
-- Rode DEPOIS do 019 (usa eventos.recursos). Pode rodar de novo.
--
--  1) Quem entra só com nome e idade (sessão anônima) VÊ tudo, mas para
--     INTERAGIR precisa de conta. A conta é criada em cima da sessão anônima
--     (mesmo id), então nada do que a pessoa já fez se perde.
--  2) Conta do público (metadado publico=1) não vira perfil de artista.
--  3) Semáforo: solteiro(a) / comprometido(a) no participante. Só aparece
--     quando o artista liga o recurso "semaforo" no evento (vem desligado).
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1) INTERAGIR EXIGE CONTA (anônimo só vê)
-- -----------------------------------------------------------------------------
create or replace function public.exigir_conta() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Crie sua conta (e-mail e senha) para participar.' using errcode = 'P0001';
  end if;
  return new;
end $$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'pedidos', 'pedido_hypes', 'recados', 'recado_curtidas', 'presentes',
    'fotos_evento', 'mensagens', 'enquete_votos', 'rapida_respostas',
    'reacoes', 'temas', 'tema_votos', 'sorteio_participantes',
    'publicacao_curtidas', 'mensagens_privadas'
  ] loop
    execute format('drop trigger if exists exigir_conta on %I', t);
    execute format('create trigger exigir_conta before insert on %I for each row execute function public.exigir_conta()', t);
  end loop;
end $$;


-- -----------------------------------------------------------------------------
-- 2) CONTA DO PÚBLICO NÃO GANHA PERFIL DE ARTISTA
--    (mesma função do 017, agora também pulando publico=1)
-- -----------------------------------------------------------------------------
create or replace function public.criar_perfil() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  base text;
begin
  if new.is_anonymous
     or coalesce(new.raw_user_meta_data->>'admin', '') = '1'
     or coalesce(new.raw_user_meta_data->>'publico', '') = '1' then
    return new;
  end if;

  base := coalesce(
    nullif(new.raw_user_meta_data->>'handle', ''),
    regexp_replace(lower(coalesce(new.raw_user_meta_data->>'nome', split_part(new.email, '@', 1))), '[^a-z0-9]', '', 'g')
  );
  if base = '' then base := 'conta'; end if;
  while exists (select 1 from perfis where handle = base) loop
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
-- 3) SEMÁFORO (solteiro / comprometido)
-- -----------------------------------------------------------------------------
alter table participantes add column if not exists semaforo text;

alter table participantes drop constraint if exists semaforo_valido;
alter table participantes add constraint semaforo_valido
  check (semaforo is null or semaforo in ('solteiro', 'comprometido'));

-- se o artista não ligou o semáforo no evento, o banco não guarda
create or replace function public.semaforo_so_se_ligado() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.semaforo is not null
     and coalesce((select (recursos ->> 'semaforo')::boolean from eventos where codigo = new.codigo), false) = false then
    new.semaforo := null;
  end if;
  return new;
end $$;

drop trigger if exists semaforo_so_se_ligado on participantes;
create trigger semaforo_so_se_ligado before insert or update on participantes
  for each row execute function public.semaforo_so_se_ligado();
