-- =============================================================================
-- 003 — Contas (perfis) e eventos
-- Rode no SQL Editor do Supabase (cole tudo e clique em Run).
--
-- Antes de rodar: Authentication → Sign In / Providers → Email →
--   DESLIGUE "Confirm email" (durante o desenvolvimento), senão o cadastro
--   fica esperando a pessoa clicar no link do e-mail.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1) PERFIS — dados públicos de quem organiza ou apoia o evento.
--    O login (e-mail/senha) fica no próprio Supabase Auth (tabela auth.users);
--    aqui só fica o que pode aparecer no app.
-- -----------------------------------------------------------------------------
create table perfis (
  id uuid primary key references auth.users(id) on delete cascade,
  nome text not null,
  papel text not null check (papel in ('artista', 'palestrante', 'comediante', 'parceiro')),
  handle text not null unique,                       -- o @ do perfil
  bio text not null default '',
  foto text,
  emoji text,
  redes jsonb not null default '{}'::jsonb,          -- { instagram, tiktok, ... }
  criado_em timestamptz not null default now()
);

alter table perfis enable row level security;

-- qualquer um no app vê perfis (é a página pública do artista)
create policy "ver perfis" on perfis
  for select to authenticated using (true);

-- cada um só edita o PRÓPRIO perfil
create policy "editar meu perfil" on perfis
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Cria o perfil AUTOMATICAMENTE quando alguém se cadastra com e-mail.
-- (o público anônimo não ganha perfil)
create function public.criar_perfil() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  base text;
begin
  if new.is_anonymous then
    return new;
  end if;

  base := coalesce(
    nullif(new.raw_user_meta_data->>'handle', ''),
    regexp_replace(lower(coalesce(new.raw_user_meta_data->>'nome', split_part(new.email, '@', 1))), '[^a-z0-9]', '', 'g')
  );
  if base = '' then base := 'conta'; end if;
  while exists (select 1 from perfis where handle = base) loop   -- @ único
    base := base || floor(random() * 10)::int;
  end loop;

  insert into perfis (id, nome, papel, handle)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data->>'nome', ''), split_part(new.email, '@', 1)),
    coalesce(nullif(new.raw_user_meta_data->>'papel', ''), 'artista'),
    base
  );
  return new;
end $$;

create trigger ao_criar_usuario
  after insert on auth.users
  for each row execute function public.criar_perfil();


-- -----------------------------------------------------------------------------
-- 2) EVENTOS — o número do evento é gerado pelo banco (4 dígitos, sem repetir)
-- -----------------------------------------------------------------------------
create function public.novo_codigo_evento() returns text
language plpgsql as $$
declare
  c text;
begin
  loop
    c := (1000 + floor(random() * 9000))::int::text;
    exit when not exists (select 1 from eventos where codigo = c);
  end loop;
  return c;
end $$;

create table eventos (
  codigo text primary key default public.novo_codigo_evento(),
  tipo text not null check (tipo in ('show', 'palestra', 'humor')),
  titulo text not null,
  local text not null default '',
  capa text,
  data date,
  hora text,
  descricao text,
  dono_id uuid not null default auth.uid() references perfis(id) on delete cascade,
  ao_vivo boolean not null default true,
  criado_em timestamptz not null default now()
);

alter table eventos enable row level security;

-- todo mundo no app vê os eventos (o público precisa achar pelo número)
create policy "ver eventos" on eventos
  for select to authenticated using (true);

-- só artista/palestrante/comediante cria evento, e sempre em nome de si mesmo
create policy "criar evento" on eventos
  for insert to authenticated with check (
    dono_id = auth.uid()
    and exists (select 1 from perfis p where p.id = auth.uid() and p.papel <> 'parceiro')
  );

-- só o dono edita ou apaga
create policy "editar meu evento" on eventos
  for update to authenticated using (dono_id = auth.uid()) with check (dono_id = auth.uid());

create policy "apagar meu evento" on eventos
  for delete to authenticated using (dono_id = auth.uid());


-- -----------------------------------------------------------------------------
-- 3) PARCEIROS DO EVENTO — só o dono adiciona/remove
-- -----------------------------------------------------------------------------
create table evento_parceiros (
  codigo text not null references eventos(codigo) on delete cascade,
  parceiro_id uuid not null references perfis(id) on delete cascade,
  primary key (codigo, parceiro_id)
);

alter table evento_parceiros enable row level security;

create policy "ver parceiros" on evento_parceiros
  for select to authenticated using (true);

create policy "dono adiciona parceiro" on evento_parceiros
  for insert to authenticated with check (
    exists (select 1 from eventos e where e.codigo = evento_parceiros.codigo and e.dono_id = auth.uid())
  );

create policy "dono remove parceiro" on evento_parceiros
  for delete to authenticated using (
    exists (select 1 from eventos e where e.codigo = evento_parceiros.codigo and e.dono_id = auth.uid())
  );

-- Achar parceiro pelo e-mail SEM expor os e-mails de ninguém:
-- a função roda no servidor e devolve só id/nome/papel.
create function public.buscar_parceiro(p_email text)
returns table (id uuid, nome text, papel text)
language sql security definer set search_path = public stable as $$
  select p.id, p.nome, p.papel
  from auth.users u
  join perfis p on p.id = u.id
  where lower(u.email) = lower(trim(p_email));
$$;

grant execute on function public.buscar_parceiro(text) to authenticated;


-- -----------------------------------------------------------------------------
-- 4) TELÃO — o código fica numa tabela que SÓ O DONO lê.
--    Qualquer um pode TENTAR um código (função validar_pin_telao),
--    mas ninguém consegue LER o código certo.
-- -----------------------------------------------------------------------------
create table evento_telao (
  codigo text primary key references eventos(codigo) on delete cascade,
  pin text not null default lpad(floor(random() * 10000)::int::text, 4, '0')
);

alter table evento_telao enable row level security;

create policy "dono vê o código do telão" on evento_telao
  for select to authenticated using (
    exists (select 1 from eventos e where e.codigo = evento_telao.codigo and e.dono_id = auth.uid())
  );

create policy "dono troca o código do telão" on evento_telao
  for update to authenticated
  using (exists (select 1 from eventos e where e.codigo = evento_telao.codigo and e.dono_id = auth.uid()))
  with check (exists (select 1 from eventos e where e.codigo = evento_telao.codigo and e.dono_id = auth.uid()));

-- todo evento novo já nasce com um código de telão
create function public.criar_telao() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into evento_telao (codigo) values (new.codigo);
  return new;
end $$;

create trigger ao_criar_evento
  after insert on eventos
  for each row execute function public.criar_telao();

create function public.validar_pin_telao(p_codigo text, p_pin text) returns boolean
language sql security definer set search_path = public stable as $$
  select exists (select 1 from evento_telao where codigo = p_codigo and pin = p_pin);
$$;

grant execute on function public.validar_pin_telao(text, text) to anon, authenticated;


-- -----------------------------------------------------------------------------
-- 5) PEDIDOS: troca a regra temporária por "só o dono do evento marca ✓/✕"
-- -----------------------------------------------------------------------------
drop policy "TEMPORARIO atualizar status" on pedidos;

create policy "dono do evento marca status" on pedidos
  for update to authenticated
  using (exists (select 1 from eventos e where e.codigo = pedidos.codigo and e.dono_id = auth.uid()))
  with check (exists (select 1 from eventos e where e.codigo = pedidos.codigo and e.dono_id = auth.uid()));


-- -----------------------------------------------------------------------------
-- 6) TEMPO REAL nas tabelas novas (o código do telão fica de fora, de propósito)
-- -----------------------------------------------------------------------------
alter publication supabase_realtime add table perfis;
alter publication supabase_realtime add table eventos;
alter publication supabase_realtime add table evento_parceiros;
alter table evento_parceiros replica identity full;
