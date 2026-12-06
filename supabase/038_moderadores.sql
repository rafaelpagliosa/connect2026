-- =============================================================================
-- 038 — Moderadores do evento
-- Rode DEPOIS do 037. Pode rodar de novo.
--
-- O dono do evento escolhe até 10 pessoas do público (com conta) como
-- MODERADORES. Dentro daquele evento, o moderador pode:
--   - apagar recado, mensagem do chat, foto da galera e tema
--   - recusar pedido de música
--   - silenciar alguém por 10 min, 30 min, 1 h ou até o fim do evento
--     (a pessoa continua vendo tudo, só não manda nada) — e tirar o silêncio
-- O moderador NÃO mexe no dono, nos parceiros nem em outros moderadores.
-- Tudo fica no "registro da moderação", que o dono e os moderadores veem.
-- O dono pode fazer tudo isso também (além de restringir/excluir, que já tinha).
-- =============================================================================

-- -------------------------------------------------------------- 1) tabelas
create table if not exists moderadores (
  codigo text not null references eventos(codigo) on delete cascade,
  usuario_id uuid not null,
  nome text not null default '',
  criado_em timestamptz not null default now(),
  primary key (codigo, usuario_id)
);
alter table moderadores enable row level security;
drop policy if exists "ver moderadores" on moderadores;
create policy "ver moderadores" on moderadores for select to authenticated using (true);   -- pro selo aparecer pra todos
-- (entrar/sair só pelas funções abaixo)

create table if not exists moderacao_log (
  id bigint generated always as identity primary key,
  codigo text not null references eventos(codigo) on delete cascade,
  quem uuid not null,
  quem_nome text not null default '',
  acao text not null,                -- apagou | recusou | silenciou | tirou_silencio | nomeou | removeu_moderador
  tipo text,                         -- recado | mensagem | foto | tema | pedido | pessoa
  alvo_id uuid,                      -- a pessoa atingida
  alvo_nome text,
  detalhe text,                      -- trecho do conteúdo / tempo do silêncio / motivo
  criado_em timestamptz not null default now()
);
create index if not exists moderacao_log_codigo on moderacao_log (codigo, criado_em desc);
alter table moderacao_log enable row level security;

alter table participantes add column if not exists silenciado_ate timestamptz;
alter table participantes add column if not exists silenciado_por uuid;

-- ------------------------------------------------------------ 2) quem é quem
create or replace function public.sou_moderador(p_codigo text) returns boolean
language sql security definer set search_path = public stable as $$
  select exists (select 1 from moderadores where codigo = p_codigo and usuario_id = auth.uid());
$$;
grant execute on function public.sou_moderador(text) to authenticated;

drop policy if exists "ver registro da moderação" on moderacao_log;
create policy "ver registro da moderação" on moderacao_log for select to authenticated
  using (public.sou_dono(codigo) or public.sou_moderador(codigo));

-- dono, parceiro ou moderador (o moderador não mexe neles)
create or replace function public.eh_equipe(p_codigo text, p_usuario uuid) returns boolean
language sql security definer set search_path = public stable as $$
  select exists (select 1 from eventos where codigo = p_codigo and dono_id = p_usuario)
      or exists (select 1 from evento_parceiros where codigo = p_codigo and parceiro_id = p_usuario)
      or exists (select 1 from moderadores where codigo = p_codigo and usuario_id = p_usuario);
$$;

-- nome de quem está agindo (no evento) pro registro
create or replace function public.nome_no_evento(p_codigo text, p_usuario uuid) returns text
language sql security definer set search_path = public stable as $$
  select coalesce(
    (select nome from perfis where id = p_usuario and exists (select 1 from eventos where codigo = p_codigo and dono_id = p_usuario)),
    (select nome from participantes where codigo = p_codigo and participante_id = p_usuario),
    (select nome from perfis where id = p_usuario),
    'Alguém');
$$;

-- confere a permissão + limite de ações (anti-abuso) e devolve se é o dono
create or replace function public.exigir_moderacao(p_codigo text) returns boolean
language plpgsql security definer set search_path = public as $$
declare dono boolean := public.sou_dono(p_codigo);
begin
  if not dono and not public.sou_moderador(p_codigo) then
    raise exception 'Só o organizador e os moderadores do evento podem fazer isso.' using errcode = 'P0001';
  end if;
  if not dono then
    if public.usos_recentes('moderar:' || auth.uid()::text, interval '10 minutes') >= 120 then
      raise exception 'Muitas ações seguidas. Espere uns minutos.' using errcode = 'P0001';
    end if;
    perform public.registrar_uso('moderar:' || auth.uid()::text);
  end if;
  return dono;
end $$;

create or replace function public.registrar_moderacao(p_codigo text, p_acao text, p_tipo text, p_alvo uuid, p_alvo_nome text, p_detalhe text)
returns void language sql security definer set search_path = public as $$
  insert into moderacao_log (codigo, quem, quem_nome, acao, tipo, alvo_id, alvo_nome, detalhe)
  values (p_codigo, auth.uid(), public.nome_no_evento(p_codigo, auth.uid()), p_acao, p_tipo, p_alvo, p_alvo_nome, left(p_detalhe, 200));
$$;
revoke all on function public.registrar_moderacao(text, text, text, uuid, text, text) from public, anon, authenticated;
revoke all on function public.exigir_moderacao(text) from public, anon, authenticated;

-- ---------------------------------------------------- 3) nomear / tirar
create or replace function public.mod_definir(p_codigo text, p_usuario uuid, p_ligar boolean) returns void
language plpgsql security definer set search_path = public as $$
declare nome_alvo text;
begin
  -- o próprio moderador pode largar o cargo; nomear/tirar os outros é só o dono
  if not public.sou_dono(p_codigo) and not (p_usuario = auth.uid() and not p_ligar and public.sou_moderador(p_codigo)) then
    raise exception 'Só o organizador do evento escolhe os moderadores.' using errcode = 'P0001';
  end if;
  select nome into nome_alvo from participantes where codigo = p_codigo and participante_id = p_usuario;

  if p_ligar then
    if nome_alvo is null then
      raise exception 'Essa pessoa não está mais no evento.' using errcode = 'P0001';
    end if;
    if exists (select 1 from auth.users where id = p_usuario and is_anonymous) then
      raise exception '% está sem conta. Pra ser moderador, a pessoa precisa entrar com uma conta.', nome_alvo using errcode = 'P0001';
    end if;
    if public.eh_equipe(p_codigo, p_usuario) and not exists (select 1 from moderadores where codigo = p_codigo and usuario_id = p_usuario) then
      raise exception 'O organizador e os parceiros já cuidam do evento.' using errcode = 'P0001';
    end if;
    if (select count(*) from moderadores where codigo = p_codigo) >= 10 then
      raise exception 'O evento já tem 10 moderadores (o máximo).' using errcode = 'P0001';
    end if;
    insert into moderadores (codigo, usuario_id, nome) values (p_codigo, p_usuario, nome_alvo)
    on conflict (codigo, usuario_id) do update set nome = excluded.nome;
    -- quem vira moderador não fica silenciado/restringido
    perform set_config('cf.moderando', '1', true);
    update participantes set silenciado_ate = null, silenciado_por = null, status = 'ativo'
    where codigo = p_codigo and participante_id = p_usuario;
    perform public.registrar_moderacao(p_codigo, 'nomeou', 'pessoa', p_usuario, nome_alvo, null);
  else
    delete from moderadores where codigo = p_codigo and usuario_id = p_usuario;
    perform public.registrar_moderacao(p_codigo, 'removeu_moderador', 'pessoa', p_usuario, coalesce(nome_alvo, 'Alguém'),
      case when p_usuario = auth.uid() then 'saiu do cargo' end);
  end if;
end $$;

-- -------------------------------------------------- 4) apagar conteúdo
create or replace function public.mod_apagar(p_codigo text, p_tipo text, p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  dono boolean := public.exigir_moderacao(p_codigo);
  tabela text; col text; autor uuid; nome_autor text; trecho text;
begin
  case p_tipo
    when 'recado' then tabela := 'recados'; col := 'participante_id';
    when 'mensagem' then tabela := 'mensagens'; col := 'autor_id';
    when 'foto' then tabela := 'fotos_evento'; col := 'participante_id';
    when 'tema' then tabela := 'temas'; col := 'participante_id';
    else raise exception 'Tipo de conteúdo inválido.' using errcode = 'P0001';
  end case;

  execute format('select %I, nome, %s from %I where id = $1 and codigo = $2', col,
                 case when p_tipo = 'foto' then '''(foto)''' else 'texto' end, tabela)
    into autor, nome_autor, trecho using p_id, p_codigo;
  if autor is null then return; end if;   -- já foi apagado

  if not dono and public.eh_equipe(p_codigo, autor) then
    raise exception 'Moderador não apaga o que o organizador, os parceiros ou outros moderadores mandaram.' using errcode = 'P0001';
  end if;

  execute format('delete from %I where id = $1', tabela) using p_id;
  perform public.registrar_moderacao(p_codigo, 'apagou', p_tipo, autor, nome_autor, trecho);
end $$;

-- ---------------------------------------------- 5) recusar pedido de música
create or replace function public.mod_recusar_pedido(p_codigo text, p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare dono boolean := public.exigir_moderacao(p_codigo); autor uuid; nome_autor text; trecho text;
begin
  select participante_id, nome, musica || coalesce(' — ' || artista, '') into autor, nome_autor, trecho
  from pedidos where id = p_id and codigo = p_codigo and status = 'fila';
  if autor is null then return; end if;
  if not dono and public.eh_equipe(p_codigo, autor) then
    raise exception 'Moderador não recusa pedido da equipe do evento.' using errcode = 'P0001';
  end if;
  update pedidos set status = 'recusada' where id = p_id;
  perform public.registrar_moderacao(p_codigo, 'recusou', 'pedido', autor, nome_autor, trecho);
end $$;

-- ---------------------------------------------------------- 6) silenciar
-- p_minutos: 10, 30, 60… · -1 = até o fim do evento · 0 = tirar o silêncio
create or replace function public.mod_silenciar(p_codigo text, p_usuario uuid, p_minutos int, p_motivo text default null)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare
  dono boolean := public.exigir_moderacao(p_codigo);
  nome_alvo text; ate timestamptz; ev record;
begin
  select nome into nome_alvo from participantes where codigo = p_codigo and participante_id = p_usuario;
  if nome_alvo is null then raise exception 'Essa pessoa não está mais no evento.' using errcode = 'P0001'; end if;
  if p_usuario = auth.uid() then raise exception 'Você não pode se silenciar.' using errcode = 'P0001'; end if;
  if (not dono and public.eh_equipe(p_codigo, p_usuario))
     or exists (select 1 from eventos where codigo = p_codigo and dono_id = p_usuario) then
    raise exception 'Não dá pra silenciar a equipe do evento.' using errcode = 'P0001';
  end if;

  if p_minutos = 0 then
    ate := null;
  elsif p_minutos < 0 then
    select data, encerrado_em into ev from eventos where codigo = p_codigo;
    ate := case when ev.data is null then now() + interval '12 hours'
                else ((ev.data + 1)::timestamp + interval '6 hours') at time zone 'America/Sao_Paulo' end;
    if ate <= now() then ate := now() + interval '12 hours'; end if;
  else
    ate := now() + make_interval(mins => least(p_minutos, 24 * 60));
  end if;

  perform set_config('cf.moderando', '1', true);
  update participantes set silenciado_ate = ate, silenciado_por = case when ate is null then null else auth.uid() end
  where codigo = p_codigo and participante_id = p_usuario;

  perform public.registrar_moderacao(p_codigo, case when ate is null then 'tirou_silencio' else 'silenciou' end, 'pessoa',
    p_usuario, nome_alvo,
    case when ate is null then null
         when p_minutos < 0 then 'até o fim do evento'
         else p_minutos || ' min' end || coalesce(' · ' || nullif(trim(p_motivo), ''), ''));
  return ate;
end $$;

grant execute on function public.mod_definir(text, uuid, boolean) to authenticated;
grant execute on function public.mod_apagar(text, text, uuid) to authenticated;
grant execute on function public.mod_recusar_pedido(text, uuid) to authenticated;
grant execute on function public.mod_silenciar(text, uuid, int, text) to authenticated;
revoke execute on function public.mod_definir(text, uuid, boolean) from anon;
revoke execute on function public.mod_apagar(text, text, uuid) from anon;
revoke execute on function public.mod_recusar_pedido(text, uuid) from anon;
revoke execute on function public.mod_silenciar(text, uuid, int, text) from anon;

-- ------------------------------------------- 7) as regras do banco
-- só o dono (ou as funções de moderação acima) mexe em status/silêncio
create or replace function public.proteger_status_participante() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('cf.moderando', true), '') = '1' then
    return new;
  end if;
  if not public.sou_dono(new.codigo) then
    new.status := old.status;
    new.bloqueado_em := old.bloqueado_em;
    new.silenciado_ate := old.silenciado_ate;
    new.silenciado_por := old.silenciado_por;
  elsif new.status is distinct from old.status then
    new.bloqueado_em := case when new.status = 'bloqueado' then now() else null end;
  end if;
  return new;
end $$;

-- silenciado não manda nada até a hora acabar (mesma lista do "restringido")
create or replace function public.bloquear_se_restringido() returns trigger
language plpgsql security definer set search_path = public as $$
declare ate timestamptz;
begin
  if exists (select 1 from participantes
             where codigo = new.codigo and participante_id = auth.uid() and status = 'bloqueado') then
    raise exception 'Você foi restringido neste evento pelo organizador.' using errcode = 'P0001';
  end if;
  select silenciado_ate into ate from participantes
  where codigo = new.codigo and participante_id = auth.uid() and silenciado_ate > now();
  if ate is not null then
    raise exception 'Você foi silenciado por um moderador até %.', to_char(ate at time zone 'America/Sao_Paulo', 'HH24:MI')
      using errcode = 'P0001';
  end if;
  return new;
end $$;

-- sair do evento estando silenciado não "zera" o silêncio
drop policy if exists "sair ou excluir" on participantes;
create policy "sair ou excluir" on participantes for delete to authenticated
  using ((participante_id = auth.uid() and status = 'ativo' and (silenciado_ate is null or silenciado_ate < now()))
         or public.sou_dono(codigo));

-- ------------------------------------------------------------- 8) tempo real
do $$ begin
  begin alter publication supabase_realtime add table moderadores; exception when others then null; end;
  begin alter publication supabase_realtime add table moderacao_log; exception when others then null; end;
end $$;
alter table moderadores replica identity full;
