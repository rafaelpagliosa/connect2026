-- =============================================================================
-- 035 — "Baixar meus dados" (LGPD, direito de acesso) + limite nos bloqueios
-- Rode DEPOIS do 034. Pode rodar de novo.
--
--  - meus_dados(): junta TUDO que é da pessoa logada (perfil, cadastro,
--    participações, pedidos, recados, mensagens, fotos, curtidas…) num JSON
--    que o app baixa como arquivo. Só devolve o que é DELA.
--  - denúncias: vem só as que ela FEZ (as contra ela não, pra não expor quem denunciou)
--  - bloqueios: limite de 30 por minuto (não tinha)
-- =============================================================================

create or replace function public.meus_dados() returns jsonb
language plpgsql security definer set search_path = public stable as $$
declare
  eu uuid := auth.uid();
  r record;
  saida jsonb := jsonb_build_object('gerado_em', now(), 'usuario_id', eu);
  parte jsonb;
begin
  if eu is null then
    raise exception 'Entre na sua conta pra baixar seus dados.' using errcode = 'P0001';
  end if;

  -- conta (e-mail e datas do login)
  select jsonb_build_object('email', u.email, 'criada_em', u.created_at, 'ultimo_acesso', u.last_sign_in_at, 'anonima', u.is_anonymous)
    into parte from auth.users u where u.id = eu;
  saida := saida || jsonb_build_object('conta', parte);

  -- tabela -> coluna que aponta pra pessoa (tabela que não existe no banco é pulada)
  for r in select * from (values
    ('perfis', 'id'), ('perfis_publico', 'id'), ('perfis_privados', 'id'), ('eventos', 'dono_id'),
    ('participantes', 'participante_id'), ('participantes_privado', 'participante_id'),
    ('pedidos', 'participante_id'), ('pedido_hypes', 'participante_id'),
    ('recados', 'participante_id'), ('recado_curtidas', 'participante_id'),
    ('presentes', 'participante_id'), ('mensagens', 'autor_id'),
    ('mensagens_privadas', 'de'), ('mensagens_privadas', 'para'),
    ('enquete_votos', 'participante_id'), ('rapida_respostas', 'participante_id'),
    ('publicacoes', 'autor_id'), ('publicacao_curtidas', 'participante_id'),
    ('stories', 'autor_id'), ('story_vistos', 'pessoa_id'),
    ('fotos_evento', 'participante_id'), ('foto_vistos', 'pessoa_id'),
    ('reacoes', 'participante_id'), ('reacoes_conteudo', 'pessoa_id'),
    ('temas', 'participante_id'), ('tema_votos', 'participante_id'),
    ('sorteio_participantes', 'participante_id'), ('chamados_garcom', 'participante_id'),
    ('mensagens_equipe', 'de'), ('bloqueios_privado', 'quem'),
    ('denuncias', 'quem'), ('seguindo', 'quem')
  ) as t(tabela, coluna)
  loop
    if to_regclass('public.' || r.tabela) is null then continue; end if;
    if not exists (select 1 from information_schema.columns
                   where table_schema = 'public' and table_name = r.tabela and column_name = r.coluna) then continue; end if;
    execute format('select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from (select * from %I where %I = $1 limit 5000) t',
                   r.tabela, r.coluna) using eu into parte;
    if jsonb_array_length(parte) = 0 then continue; end if;
    -- mensagens privadas aparecem 2x (mandadas e recebidas): junta numa chave só
    saida := saida || jsonb_build_object(r.tabela,
      coalesce(saida -> r.tabela, '[]'::jsonb) || parte);
  end loop;

  return saida;
end $$;

revoke all on function public.meus_dados() from public, anon;
grant execute on function public.meus_dados() to authenticated;

-- ------------------------------------------------------- limite nos bloqueios
drop trigger if exists limitar_ritmo on bloqueios_privado;
create trigger limitar_ritmo before insert on bloqueios_privado
  for each row execute function public.limitar_ritmo('quem', '30', '1 minute', 'Calma! Muitos bloqueios seguidos.');
