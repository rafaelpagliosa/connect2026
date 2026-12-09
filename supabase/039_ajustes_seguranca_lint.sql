-- =============================================================================
-- 039 — Ajustes apontados pelo "Security Advisor" do Supabase
-- Rode DEPOIS do 038. Pode rodar de novo.
--
--  1) search_path fixo nas funções que estavam sem (evita que alguém troque o
--     caminho de busca e faça a função chamar outra coisa)
--  2) funções de GATILHO (trigger) não podem mais ser chamadas pela API
--     (/rest/v1/rpc/...). O gatilho continua funcionando igual: o Postgres não
--     confere permissão de EXECUTE quando o gatilho dispara.
--  3) funções que só fazem sentido com sessão saem do papel "anon" (quem nem
--     sessão anônima tem). O app sempre entra com sessão (anônima ou conta),
--     então ninguém do app usa o "anon".
--
-- O que continua aparecendo de propósito (não é erro):
--  - "Signed-In Users Can Execute SECURITY DEFINER": adm_*, mod_*, etc. são
--    chamadas pelo app e cada uma confere lá dentro quem pode (exigir_admin,
--    sou_dono, sou_moderador...).
--  - funções usadas dentro das regras (sou_dono, sou_equipe, eh_admin...):
--    precisam ficar liberadas, senão as regras quebram.
--  - "Anonymous Access Policies": o público entra com conta anônima, é o
--    jeito que o app funciona.
-- =============================================================================

-- 1) search_path fixo
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as assinatura
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('novo_codigo_evento', 'cpf_valido', 'cnpj_valido', 'imagem_permitida', 'proteger_papel',
                        'normalizar_texto', 'so_marcar_lida', 'so_marcar_lida_artista', 'exigir_maior_de_idade')
  loop
    execute format('alter function %s set search_path = public, extensions', f.assinatura);
  end loop;
end $$;

-- 2) funções de gatilho: ninguém chama pela API
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as assinatura
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prorettype = 'trigger'::regtype
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.assinatura);
  end loop;
end $$;

-- 3) só com sessão (tira do "anon", mantém pra quem está logado/anônimo)
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as assinatura
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('mod_definir', 'mod_apagar', 'mod_recusar_pedido', 'mod_silenciar',
                        'eh_equipe', 'nome_no_evento', 'perfil_connect_id', 'tem_palavra_proibida',
                        'total_seguidores', 'resumo_reacoes', 'handle_disponivel', 'validar_pin_telao',
                        'recurso_ligado')
  loop
    execute format('revoke execute on function %s from public, anon', f.assinatura);
    execute format('grant execute on function %s to authenticated', f.assinatura);
  end loop;
end $$;
