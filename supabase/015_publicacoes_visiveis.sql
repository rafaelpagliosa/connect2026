-- =============================================================================
-- 015 — Publicações do perfil valem pra todos os eventos (com "visível/oculta")
-- Rode no SQL Editor do Supabase (cole tudo e clique em Run).
--
-- A publicação passa a ser do PERFIL (codigo = null) e aparece no feed de todos
-- os eventos de quem publicou (dono ou parceiro). Em vez de escolher evento por
-- evento, o autor só liga/desliga "visível".
-- =============================================================================

alter table publicacoes add column visivel boolean not null default true;

-- o autor pode editar a própria publicação (ex.: ocultar/mostrar)
create policy "editar minha publicação" on publicacoes for update to authenticated
  using (autor_id = auth.uid()) with check (autor_id = auth.uid());

-- ao editar, não dá pra trocar de evento, de autor nem tirar o "Patrocinado"
create function public.proteger_publicacao() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.codigo := old.codigo;
  new.autor_id := old.autor_id;
  new.promo := old.promo;
  new.criado_em := old.criado_em;
  return new;
end $$;

create trigger antes_de_editar_publicacao
  before update on publicacoes
  for each row execute function public.proteger_publicacao();
