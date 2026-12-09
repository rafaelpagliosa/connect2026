-- =============================================================================
-- 040 · Conversa no privado com o PARCEIRO do evento
--
-- Antes: só dava pra mandar mensagem privada entre duas pessoas que estão no
-- evento (participantes). Agora também:
--   · quem está no evento  → parceiro do evento (o bar/a casa)
--   · parceiro do evento   → quem está no evento (pra responder)
-- O parceiro escolhe se quer receber mensagens do público (perfis.aceita_mensagens).
-- O resto continua igual: evento finalizado trava, restringido/silenciado não
-- manda, bloqueio no privado vale, precisa ter conta.
-- =============================================================================

-- liga/desliga "receber mensagens do público" (vale pra conta toda; padrão: ligado)
alter table perfis add column if not exists aceita_mensagens boolean not null default true;

drop policy if exists "mandar mensagem privada" on mensagens_privadas;
create policy "mandar mensagem privada" on mensagens_privadas for insert to authenticated
  with check (
    de = auth.uid()
    and (
      -- eu estou no evento e mando pra alguém do evento ou pra um parceiro dele (se ele aceita)
      (
        exists (select 1 from participantes p
                where p.codigo = mensagens_privadas.codigo and p.participante_id = auth.uid())
        and (
          exists (select 1 from participantes p
                  where p.codigo = mensagens_privadas.codigo and p.participante_id = mensagens_privadas.para)
          or exists (select 1 from evento_parceiros ep
                     join perfis pf on pf.id = ep.parceiro_id
                     where ep.codigo = mensagens_privadas.codigo and ep.parceiro_id = mensagens_privadas.para
                       and pf.aceita_mensagens)
        )
      )
      -- eu sou parceiro do evento e respondo alguém que está no evento
      or (
        exists (select 1 from evento_parceiros ep
                where ep.codigo = mensagens_privadas.codigo and ep.parceiro_id = auth.uid())
        and exists (select 1 from participantes p
                    where p.codigo = mensagens_privadas.codigo and p.participante_id = mensagens_privadas.para)
      )
    )
  );
