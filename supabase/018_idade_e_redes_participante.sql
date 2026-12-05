-- =============================================================================
-- 018 — Participante: só maior de 18 anos + redes sociais no perfil do evento
-- Rode no SQL Editor do Supabase (cole tudo e clique em Run). Pode rodar de novo.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1) SÓ MAIOR DE 18: o banco recusa data de nascimento de menor de idade
--    ("not valid" = vale pro que entrar daqui pra frente)
-- -----------------------------------------------------------------------------
alter table participantes_privado drop constraint if exists maior_de_idade;
alter table participantes_privado add constraint maior_de_idade
  check (nascimento <= (current_date - interval '18 years')::date) not valid;

-- mensagem clara quando alguém tenta (em vez do erro técnico do "check")
create or replace function public.exigir_maior_de_idade() returns trigger
language plpgsql as $$
begin
  if new.nascimento > (current_date - interval '18 years')::date then
    raise exception 'Só pode entrar no evento quem tem 18 anos ou mais.' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists exigir_maior_de_idade on participantes_privado;
create trigger exigir_maior_de_idade before insert or update on participantes_privado
  for each row execute function public.exigir_maior_de_idade();


-- -----------------------------------------------------------------------------
-- 2) REDES SOCIAIS DO PARTICIPANTE ({ instagram, tiktok, … })
--    Aparecem pra galera do evento quando tocam no nome/foto da pessoa.
-- -----------------------------------------------------------------------------
alter table participantes add column if not exists redes jsonb not null default '{}'::jsonb;

alter table participantes drop constraint if exists redes_validas;
alter table participantes add constraint redes_validas check (
  jsonb_typeof(redes) = 'object' and length(redes::text) <= 1000
) not valid;
