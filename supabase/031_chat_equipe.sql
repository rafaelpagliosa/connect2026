-- =============================================================================
-- 031 — Chat da equipe: artista (dono do evento) ↔ parceiros do evento
-- Rode DEPOIS do 030. Pode rodar de novo.
--
-- Comunicação rápida pelo app entre quem organiza o evento: o dono e os
-- parceiros (bar, garçons, casa…). Só eles leem e escrevem; o público não vê.
-- =============================================================================

create table if not exists mensagens_equipe (
  id uuid primary key default gen_random_uuid(),
  codigo text not null references eventos(codigo) on delete cascade,
  de uuid not null default auth.uid(),
  de_nome text not null check (length(trim(de_nome)) between 1 and 60),
  texto text not null check (length(trim(texto)) between 1 and 500),
  criado_em timestamptz not null default now()
);

create index if not exists mensagens_equipe_codigo on mensagens_equipe (codigo, criado_em desc);

alter table mensagens_equipe enable row level security;

-- é da equipe do evento? (dono ou parceiro)
create or replace function public.da_equipe(p_codigo text)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from eventos e where e.codigo = p_codigo and e.dono_id = auth.uid())
      or exists (select 1 from evento_parceiros ep where ep.codigo = p_codigo and ep.parceiro_id = auth.uid());
$$;

revoke all on function public.da_equipe(text) from public, anon;
grant execute on function public.da_equipe(text) to authenticated;

drop policy if exists "equipe le" on mensagens_equipe;
create policy "equipe le" on mensagens_equipe for select to authenticated
  using (public.da_equipe(codigo));

drop policy if exists "equipe escreve" on mensagens_equipe;
create policy "equipe escreve" on mensagens_equipe for insert to authenticated
  with check (de = auth.uid() and public.da_equipe(codigo));

-- cada um apaga o que mandou
drop policy if exists "apagar minha mensagem da equipe" on mensagens_equipe;
create policy "apagar minha mensagem da equipe" on mensagens_equipe for delete to authenticated
  using (de = auth.uid());

drop trigger if exists limitar_ritmo on mensagens_equipe;
create trigger limitar_ritmo before insert on mensagens_equipe
  for each row execute function public.limitar_ritmo('de', '30', '1 minute', 'Calma! Você está mandando mensagens muito rápido.');

-- tempo real
do $$
begin
  begin
    alter publication supabase_realtime add table mensagens_equipe;
  exception when duplicate_object then null;
  end;
end $$;
