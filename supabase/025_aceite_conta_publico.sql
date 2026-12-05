-- =============================================================================
-- 025 — Aceite dos Termos e da Política na criação da conta (público)
-- Rode DEPOIS do 024. Pode rodar de novo.
--
-- Guarda no perfil da conta:
--   aceite     = 'S' quando a pessoa marcou "Li e aceito" ao criar a conta
--   aceite_em  = data/hora do aceite (pega a hora do SERVIDOR, não do celular)
--   criado_em  = data/hora do cadastro (quando o perfil da conta foi criado)
-- =============================================================================

alter table perfis_publico add column if not exists aceite text;
alter table perfis_publico add column if not exists aceite_em timestamptz;
alter table perfis_publico add column if not exists criado_em timestamptz not null default now();

alter table perfis_publico drop constraint if exists aceite_valido;
alter table perfis_publico add constraint aceite_valido check (aceite is null or aceite in ('S', 'N'));

-- a hora do aceite e do cadastro quem marca é o banco (ninguém "volta no tempo" pelo app)
create or replace function public.registrar_aceite() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.criado_em := now();
  else
    new.criado_em := old.criado_em;          -- o cadastro não muda depois
  end if;

  if new.aceite = 'S' and (tg_op = 'INSERT' or old.aceite is distinct from 'S') then
    new.aceite_em := now();                  -- aceitou agora
  elsif tg_op = 'UPDATE' then
    new.aceite := coalesce(old.aceite, new.aceite);   -- aceite dado não é desfeito pelo app
    new.aceite_em := old.aceite_em;
  end if;
  return new;
end $$;

drop trigger if exists registrar_aceite on perfis_publico;
create trigger registrar_aceite before insert or update on perfis_publico
  for each row execute function public.registrar_aceite();
