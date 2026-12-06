-- =============================================================================
-- 036 — Alertas de atividade estranha no painel /adm
-- Rode DEPOIS do 035. Pode rodar de novo.
--
-- Nada novo é gravado: a função olha o que o banco já tem e aponta o que
-- parece ataque ou abuso nas últimas 24 h. Aparece na Visão geral do /adm.
--
--  - tentativas erradas do código secreto do admin
--  - tentativas erradas do PIN do telão
--  - pessoa com várias denúncias abertas
--  - pessoa mandando coisa demais (recados, pedidos, chat, fotos)
--  - enxurrada de contas anônimas novas (cara de robô)
--  - admin apagando/banindo muito (conta de admin pode ter sido invadida)
-- =============================================================================

create or replace function public.adm_alertas() returns jsonb
language plpgsql security definer set search_path = public stable as $$
declare
  a jsonb := '[]'::jsonb;
  n int;
  r record;
begin
  perform public.exigir_admin();

  -- 1) código secreto do admin
  select count(*) into n from limites_uso where chave = 'adm-erro' and criado_em > now() - interval '24 hours';
  if n >= 3 then
    a := a || jsonb_build_object('nivel', case when n >= 15 then 'alto' else 'medio' end, 'icone', 'key-outline',
      'titulo', n || ' tentativas erradas do código do admin',
      'texto', 'Nas últimas 24 h. Se não foi você, troque o código secreto em Configurações.');
  end if;

  -- 2) PIN do telão (por evento)
  for r in
    select split_part(chave, ':', 2) as codigo, count(*) as qtd from limites_uso
    where chave like 'pin-erro:%' and chave not like 'pin-erro:%:%' and criado_em > now() - interval '24 hours'
    group by 1 having count(*) >= 8 order by 2 desc limit 5
  loop
    a := a || jsonb_build_object('nivel', 'medio', 'icone', 'tv-outline',
      'titulo', r.qtd || ' PINs errados no telão do evento #' || r.codigo,
      'texto', 'Alguém pode estar tentando adivinhar o PIN. O artista pode gerar um novo no painel.', 'codigo', r.codigo);
  end loop;

  -- 3) várias denúncias abertas contra a mesma pessoa
  if to_regclass('public.denuncias') is not null then
    for r in
      select d.denunciado, max(coalesce(p.nome, d.denunciado_nome)) as nome, count(distinct d.quem) as qtd
      from denuncias d left join perfis p on p.id = d.denunciado
      where d.status = 'aberta'
      group by d.denunciado having count(distinct d.quem) >= 3 order by 3 desc limit 5
    loop
      a := a || jsonb_build_object('nivel', case when r.qtd >= 6 then 'alto' else 'medio' end, 'icone', 'flag-outline',
        'titulo', r.qtd || ' pessoas denunciaram ' || coalesce(r.nome, 'alguém'),
        'texto', 'Veja na aba Denúncias.', 'aba', 'denuncias', 'usuario', r.denunciado);
    end loop;
  end if;

  -- 4) mandando coisa demais na última hora (o limite por tabela segura, mas somando tudo chama atenção)
  for r in
    select x.pid, max(x.nome) as nome, count(*) as qtd from (
      select participante_id as pid, nome from recados where criado_em > now() - interval '1 hour'
      union all select participante_id, nome from pedidos where criado_em > now() - interval '1 hour'
      union all select autor_id, nome from mensagens where criado_em > now() - interval '1 hour' and not organizador
      union all select participante_id, nome from fotos_evento where criado_em > now() - interval '1 hour'
    ) x
    where x.pid is not null and not exists (select 1 from banidos b where b.usuario_id = x.pid)
    group by x.pid having count(*) >= 40 order by 3 desc limit 5
  loop
    a := a || jsonb_build_object('nivel', 'medio', 'icone', 'speedometer-outline',
      'titulo', coalesce(r.nome, 'Alguém') || ' mandou ' || r.qtd || ' coisas na última hora',
      'texto', 'Pode ser spam ou robô. Confira na Moderação e bana se for o caso.', 'aba', 'conteudo', 'usuario', r.pid);
  end loop;

  -- 5) enxurrada de contas anônimas
  select count(*) into n from auth.users where is_anonymous and created_at > now() - interval '1 hour';
  if n >= 300 then
    a := a || jsonb_build_object('nivel', case when n >= 1000 then 'alto' else 'medio' end, 'icone', 'people-outline',
      'titulo', n || ' contas anônimas novas na última hora',
      'texto', 'Normal em show lotado; muito acima disso pode ser robô. Considere ligar o captcha no Supabase.');
  end if;

  -- 6) admin apagando ou banindo demais
  for r in
    select l.admin_id, max(u.email) as email, count(*) as qtd from admin_log l left join auth.users u on u.id = l.admin_id
    where l.criado_em > now() - interval '1 hour' and (l.acao like 'apagou%' or l.acao like 'baniu%' or l.acao like 'excluiu%')
    group by l.admin_id having count(*) >= 25 order by 3 desc limit 3
  loop
    a := a || jsonb_build_object('nivel', 'alto', 'icone', 'shield-outline',
      'titulo', coalesce(r.email, 'Um admin') || ' fez ' || r.qtd || ' exclusões/banimentos na última hora',
      'texto', 'Se não for esperado, a conta pode ter sido invadida: tire o acesso em Configurações e troque a senha.', 'aba', 'registro');
  end loop;

  return a;
end $$;

revoke all on function public.adm_alertas() from public, anon;
grant execute on function public.adm_alertas() to authenticated;
