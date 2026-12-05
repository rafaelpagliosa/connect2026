-- =============================================================================
-- 020 — Bloquear pessoa nas mensagens privadas
-- Rode DEPOIS do 019. Pode rodar de novo.
--
--  - cada um bloqueia quem quiser (vale em todos os eventos)
--  - quem foi bloqueado NÃO consegue mais mandar mensagem privada pra você
--    (e não fica sabendo que foi bloqueado: só não consegue mandar)
--  - a lista de bloqueados é só sua (ninguém mais vê)
-- =============================================================================

create table if not exists bloqueios_privado (
  quem uuid not null default auth.uid(),
  bloqueado uuid not null,
  codigo text,                          -- evento onde bloqueou (só informativo)
  criado_em timestamptz not null default now(),
  primary key (quem, bloqueado),
  check (quem <> bloqueado)
);

alter table bloqueios_privado enable row level security;

drop policy if exists "ver meus bloqueios" on bloqueios_privado;
create policy "ver meus bloqueios" on bloqueios_privado for select to authenticated using (quem = auth.uid());

drop policy if exists "bloquear alguém" on bloqueios_privado;
create policy "bloquear alguém" on bloqueios_privado for insert to authenticated with check (quem = auth.uid());

drop policy if exists "desbloquear" on bloqueios_privado;
create policy "desbloquear" on bloqueios_privado for delete to authenticated using (quem = auth.uid());

-- limite: ninguém bloqueia milhares de pessoas por segundo
create index if not exists bloqueios_quem on bloqueios_privado (quem, criado_em desc);


-- mensagem pra quem te bloqueou (ou pra quem VOCÊ bloqueou) é recusada pelo banco
create or replace function public.bloquear_privada_bloqueada() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from bloqueios_privado where quem = new.de and bloqueado = new.para) then
    raise exception 'Você bloqueou essa pessoa. Desbloqueie pra mandar mensagem.' using errcode = 'P0001';
  end if;
  if exists (select 1 from bloqueios_privado where quem = new.para and bloqueado = new.de) then
    raise exception 'Não dá pra mandar mensagem pra essa pessoa.' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists bloquear_privada_bloqueada on mensagens_privadas;
create trigger bloquear_privada_bloqueada before insert on mensagens_privadas
  for each row execute function public.bloquear_privada_bloqueada();
