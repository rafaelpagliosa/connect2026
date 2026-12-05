-- =============================================================================
-- 033 — Denúncias (exigência da App Store / Google Play pra app com conteúdo da galera)
-- Rode DEPOIS do 032. Pode rodar de novo.
--
--  - qualquer pessoa logada denuncia uma pessoa ou um conteúdo (recado, foto,
--    mensagem do chat, mensagem privada, publicação)
--  - a mesma pessoa não denuncia a mesma coisa duas vezes
--  - só a administração vê as denúncias (aba "Denúncias" no /adm)
--  - quem foi denunciado não fica sabendo quem denunciou
-- =============================================================================

create table if not exists denuncias (
  id uuid primary key default gen_random_uuid(),
  quem uuid not null default auth.uid(),
  denunciado uuid not null,
  denunciado_nome text check (length(denunciado_nome) <= 80),
  codigo text,                                   -- evento onde aconteceu
  tipo text not null check (tipo in ('pessoa', 'recado', 'foto', 'mensagem', 'privada', 'publicacao')),
  alvo_id text,                                  -- id do conteúdo (null = a pessoa)
  alvo_texto text check (length(alvo_texto) <= 600), -- cópia do texto/imagem denunciado (pode ser apagado depois)
  motivo text not null check (motivo in ('spam', 'ofensivo', 'sexual', 'violencia', 'falso', 'menor', 'outro')),
  detalhe text check (length(detalhe) <= 500),
  status text not null default 'aberta' check (status in ('aberta', 'resolvida', 'descartada')),
  resolvido_por uuid,
  resolvido_em timestamptz,
  criado_em timestamptz not null default now(),
  check (quem <> denunciado)
);

create unique index if not exists denuncias_unica on denuncias (quem, tipo, coalesce(alvo_id, denunciado::text));
create index if not exists denuncias_status on denuncias (status, criado_em desc);

alter table denuncias enable row level security;

drop policy if exists "denunciar" on denuncias;
create policy "denunciar" on denuncias for insert to authenticated
  with check (quem = auth.uid() and status = 'aberta');

drop policy if exists "admin ve denuncias" on denuncias;
create policy "admin ve denuncias" on denuncias for select to authenticated using (public.eh_admin());

drop trigger if exists limitar_ritmo on denuncias;
create trigger limitar_ritmo before insert on denuncias
  for each row execute function public.limitar_ritmo('quem', '10', '10 minutes', 'Você mandou muitas denúncias seguidas. Espere um pouco.');

-- ------------------------------------------------------------- painel admin
create or replace function public.adm_denuncias(p_status text default 'aberta') returns jsonb
language plpgsql security definer set search_path = public stable as $$
begin
  perform public.exigir_admin();
  return (
    select coalesce(jsonb_agg(x order by x->>'ultima' desc), '[]'::jsonb) from (
      -- agrupa: várias pessoas denunciando a mesma coisa viram um item só
      select jsonb_build_object(
        'tipo', d.tipo, 'alvo_id', d.alvo_id, 'denunciado', d.denunciado,
        'denunciado_nome', coalesce(max(p.nome), max(d.denunciado_nome)),
        'codigo', max(d.codigo), 'alvo_texto', max(d.alvo_texto),
        'qtd', count(*), 'motivos', jsonb_agg(distinct d.motivo),
        'detalhes', coalesce(jsonb_agg(d.detalhe) filter (where d.detalhe is not null and d.detalhe <> ''), '[]'::jsonb),
        'ids', jsonb_agg(d.id), 'ultima', max(d.criado_em),
        'banido', exists (select 1 from banidos b where b.usuario_id = d.denunciado),
        'denuncias_contra', (select count(*) from denuncias z where z.denunciado = d.denunciado)
      ) as x
      from denuncias d
      left join perfis p on p.id = d.denunciado
      where d.status = coalesce(p_status, 'aberta')
      group by d.tipo, d.alvo_id, d.denunciado
      limit 200
    ) t
  );
end $$;

create or replace function public.adm_resolver_denuncias(p_ids uuid[], p_status text) returns void
language plpgsql security definer set search_path = public volatile as $$
begin
  perform public.exigir_admin();
  if p_status not in ('resolvida', 'descartada', 'aberta') then
    raise exception 'Status inválido.' using errcode = 'P0001';
  end if;
  update denuncias set status = p_status,
    resolvido_por = case when p_status = 'aberta' then null else auth.uid() end,
    resolvido_em = case when p_status = 'aberta' then null else now() end
  where id = any(p_ids);
  perform public.adm_registrar('denúncia ' || p_status, array_to_string(p_ids, ','), null);
end $$;

revoke all on function public.adm_denuncias(text) from public, anon;
revoke all on function public.adm_resolver_denuncias(uuid[], text) from public, anon;
grant execute on function public.adm_denuncias(text) to authenticated;
grant execute on function public.adm_resolver_denuncias(uuid[], text) to authenticated;

-- quantas denúncias abertas (pro número na aba do painel)
create or replace function public.adm_denuncias_abertas() returns int
language plpgsql security definer set search_path = public stable as $$
begin
  perform public.exigir_admin();
  return (select count(distinct (tipo, coalesce(alvo_id, denunciado::text))) from denuncias where status = 'aberta');
end $$;
revoke all on function public.adm_denuncias_abertas() from public, anon;
grant execute on function public.adm_denuncias_abertas() to authenticated;
