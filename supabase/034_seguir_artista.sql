-- =============================================================================
-- 034 — Seguir artista / estabelecimento
-- Rode DEPOIS do 033. Pode rodar de novo.
--
--  - quem tem conta segue um artista (ou bar/parceiro) e vê os próximos
--    eventos dele no mapa e em "Meu perfil"
--  - a lista de quem eu sigo é só minha; o artista vê QUANTOS seguem (não quem)
--  - base pro push "fulano marcou evento novo" (quando o push existir)
-- =============================================================================

create table if not exists seguindo (
  quem uuid not null default auth.uid(),
  conta_id uuid not null references perfis(id) on delete cascade,
  criado_em timestamptz not null default now(),
  primary key (quem, conta_id),
  check (quem <> conta_id)
);

create index if not exists seguindo_conta on seguindo (conta_id);

alter table seguindo enable row level security;

drop policy if exists "ver quem eu sigo" on seguindo;
create policy "ver quem eu sigo" on seguindo for select to authenticated using (quem = auth.uid());

-- só conta de verdade (não o anônimo do público) segue
drop policy if exists "seguir" on seguindo;
create policy "seguir" on seguindo for insert to authenticated
  with check (quem = auth.uid() and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);

drop policy if exists "deixar de seguir" on seguindo;
create policy "deixar de seguir" on seguindo for delete to authenticated using (quem = auth.uid());

drop trigger if exists limitar_ritmo on seguindo;
create trigger limitar_ritmo before insert on seguindo
  for each row execute function public.limitar_ritmo('quem', '60', '1 minute', 'Calma! Muitas ações seguidas.');

-- quantos seguem a conta (qualquer um vê o número)
create or replace function public.total_seguidores(p_conta uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from seguindo where conta_id = p_conta;
$$;
revoke all on function public.total_seguidores(uuid) from public;
grant execute on function public.total_seguidores(uuid) to anon, authenticated;
