-- =============================================================================
-- 026 — Excluir minha conta (público) — Configurações e privacidade
-- Rode DEPOIS do 025. Pode rodar de novo.
--
-- A pessoa apaga a PRÓPRIA conta pelo app (LGPD: direito de eliminação).
--   • só vale pra conta do público (artista/organizador tem eventos: fala com o suporte)
--   • apaga tudo que tem o id dela: participações, pedidos, recados, presentes,
--     curtidas, mensagens, fotos… (toda tabela com participante_id / autor_id / pessoa_id)
--   • apaga o perfil salvo e o login (auth.users)
-- Ninguém apaga a conta de outra pessoa: a função usa sempre auth.uid().
-- =============================================================================

create or replace function public.excluir_minha_conta() returns void
language plpgsql security definer set search_path = public as $$
declare
  eu uuid := auth.uid();
  t record;
begin
  if eu is null then
    raise exception 'Entre na sua conta para excluir.';
  end if;

  -- conta de artista/organizador não se apaga por aqui (tem eventos, assinaturas…)
  if exists (select 1 from perfis where id = eu) then
    raise exception 'Conta de artista: fale com o suporte do CONNECT para excluir.';
  end if;

  -- tudo que é da pessoa, em qualquer tabela do app
  for t in
    select c.table_name, c.column_name
    from information_schema.columns c
    join information_schema.tables tb
      on tb.table_schema = c.table_schema and tb.table_name = c.table_name and tb.table_type = 'BASE TABLE'
    where c.table_schema = 'public'
      and c.column_name in ('participante_id', 'autor_id', 'pessoa_id', 'quem', 'de', 'para', 'bloqueado')
      and c.data_type = 'uuid'
  loop
    begin
      execute format('delete from public.%I where %I = $1', t.table_name, t.column_name) using eu;
    exception when others then
      null; -- tabela com outra regra (ex.: FK): o resto segue; o cascade do login cuida
    end;
  end loop;

  delete from perfis_publico where id = eu;
  delete from auth.users where id = eu;
end $$;

revoke all on function public.excluir_minha_conta() from public, anon;
grant execute on function public.excluir_minha_conta() to authenticated;
