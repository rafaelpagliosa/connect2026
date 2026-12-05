-- =============================================================================
-- 022 — Perfil salvo na conta do público
-- Rode DEPOIS do 021 (e do 016/017, que criam imagem_permitida e filtrar_palavras).
-- Pode rodar de novo.
--
-- Quem tem conta não precisa preencher nome, foto, redes, nascimento e semáforo
-- de novo em cada evento: fica tudo guardado aqui, e a entrada já vem preenchida.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- PERFIL SALVO NA CONTA DO PÚBLICO
--    Nome, foto/avatar, redes, nascimento e semáforo ficam guardados na conta:
--    a pessoa não precisa preencher tudo de novo em cada evento.
--    Só o DONO lê (o que os outros veem continua sendo o participante do evento).
-- -----------------------------------------------------------------------------
create table if not exists perfis_publico (
  id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  nome text check (nome is null or length(trim(nome)) between 1 and 40),
  foto text check (foto is null or public.imagem_permitida(foto)),
  emoji text check (emoji is null or length(emoji) <= 16),
  redes jsonb not null default '{}'::jsonb check (jsonb_typeof(redes) = 'object' and length(redes::text) <= 1000),
  nascimento date check (nascimento is null or nascimento <= (current_date - interval '18 years')::date),
  semaforo text check (semaforo is null or semaforo in ('solteiro', 'comprometido')),
  atualizado_em timestamptz not null default now()
);

alter table perfis_publico enable row level security;

drop policy if exists "ver meu perfil salvo" on perfis_publico;
create policy "ver meu perfil salvo" on perfis_publico for select to authenticated using (id = auth.uid());

-- só conta de verdade guarda perfil (anônimo não)
drop policy if exists "criar meu perfil salvo" on perfis_publico;
create policy "criar meu perfil salvo" on perfis_publico for insert to authenticated
  with check (id = auth.uid() and not coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false));

drop policy if exists "editar meu perfil salvo" on perfis_publico;
create policy "editar meu perfil salvo" on perfis_publico for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

drop trigger if exists filtrar_palavras on perfis_publico;
create trigger filtrar_palavras before insert or update on perfis_publico
  for each row execute function public.filtrar_palavras('nome');
