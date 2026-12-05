-- =============================================================================
-- 024 — @ do usuário (público)
-- Rode DEPOIS do 023. Pode rodar de novo.
--
-- Quem cria conta escolhe um @ (como no Instagram). Ele aparece na tela inicial
-- (com a foto), no perfil do evento e quando alguém toca no nome da pessoa.
-- O @ é único no CONNECT inteiro (não repete nem com o @ dos artistas).
-- =============================================================================

alter table perfis_publico add column if not exists handle text;
alter table perfis_publico drop constraint if exists handle_formato;
alter table perfis_publico add constraint handle_formato
  check (handle is null or handle ~ '^[a-z0-9._]{3,30}$');
create unique index if not exists perfis_publico_handle on perfis_publico (handle) where handle is not null;

-- o @ também vai pro participante do evento (é o que a galera vê)
alter table participantes add column if not exists handle text;
alter table participantes drop constraint if exists handle_formato;
alter table participantes add constraint handle_formato
  check (handle is null or handle ~ '^[a-z0-9._]{3,30}$') not valid;

-- não pode repetir o @ de um artista
create or replace function public.handle_publico_livre() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.handle is not null and exists (select 1 from perfis where handle = new.handle) then
    raise exception 'Esse @ já está em uso. Escolha outro.' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists handle_publico_livre on perfis_publico;
create trigger handle_publico_livre before insert or update of handle on perfis_publico
  for each row execute function public.handle_publico_livre();

-- palavras proibidas valem no @ também
drop trigger if exists filtrar_palavras on perfis_publico;
create trigger filtrar_palavras before insert or update on perfis_publico
  for each row execute function public.filtrar_palavras('nome', 'bio', 'handle');

-- o app confere se o @ está livre antes de criar a conta (sem expor de quem é)
create or replace function public.handle_disponivel(p_handle text) returns boolean
language sql security definer set search_path = public stable as $$
  select lower(trim(p_handle)) ~ '^[a-z0-9._]{3,30}$'
     and not exists (select 1 from perfis where handle = lower(trim(p_handle)))
     and not exists (select 1 from perfis_publico where handle = lower(trim(p_handle)) and id <> auth.uid());
$$;
grant execute on function public.handle_disponivel(text) to authenticated;
