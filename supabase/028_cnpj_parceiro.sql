-- =============================================================================
-- 028 — Parceiro cadastra a EMPRESA (CNPJ), não pessoa física (CPF)
-- Rode DEPOIS do 027. Pode rodar de novo.
--
-- • Artista / palestrante / comediante: continua com CPF + nascimento.
-- • Parceiro (bar, restaurante, marca…): razão social + nome fantasia + CNPJ,
--   sem data de nascimento. O banco confere os dígitos do CNPJ.
-- =============================================================================

-- CNPJ válido: 14 números + dígitos verificadores
create or replace function public.cnpj_valido(p text) returns boolean
language plpgsql immutable as $$
declare
  pesos1 int[] := array[5,4,3,2,9,8,7,6,5,4,3,2];
  pesos2 int[] := array[6,5,4,3,2,9,8,7,6,5,4,3,2];
  soma int;
  resto int;
  k int;
begin
  if p is null or p !~ '^\d{14}$' or p ~ '^(\d)\1{13}$' then
    return false;
  end if;
  soma := 0;
  for k in 1..12 loop soma := soma + substr(p, k, 1)::int * pesos1[k]; end loop;
  resto := soma % 11;
  if (case when resto < 2 then 0 else 11 - resto end) <> substr(p, 13, 1)::int then return false; end if;
  soma := 0;
  for k in 1..13 loop soma := soma + substr(p, k, 1)::int * pesos2[k]; end loop;
  resto := soma % 11;
  return (case when resto < 2 then 0 else 11 - resto end) = substr(p, 14, 1)::int;
end $$;

-- novas colunas da empresa
alter table perfis_privados add column if not exists cnpj text;
alter table perfis_privados add column if not exists nome_fantasia text;

alter table perfis_privados drop constraint if exists perfis_privados_cnpj_key;
alter table perfis_privados add constraint perfis_privados_cnpj_key unique (cnpj);
alter table perfis_privados drop constraint if exists cnpj_valido;
alter table perfis_privados add constraint cnpj_valido check (cnpj is null or public.cnpj_valido(cnpj));
alter table perfis_privados drop constraint if exists nome_fantasia_tamanho;
alter table perfis_privados add constraint nome_fantasia_tamanho check (nome_fantasia is null or length(trim(nome_fantasia)) between 2 and 120);

-- CPF e nascimento passam a ser opcionais (empresa não tem)…
alter table perfis_privados alter column cpf drop not null;
alter table perfis_privados alter column nascimento drop not null;
alter table perfis_privados drop constraint if exists perfis_privados_cpf_check;
alter table perfis_privados add constraint perfis_privados_cpf_check check (cpf is null or public.cpf_valido(cpf));

-- …mas cada conta tem que ter UM documento: CPF (+ nascimento) ou CNPJ
alter table perfis_privados drop constraint if exists documento_obrigatorio;
alter table perfis_privados add constraint documento_obrigatorio
  check ((cpf is not null and nascimento is not null) or cnpj is not null);

-- parceiro → CNPJ; artista/palestrante/comediante → CPF
create or replace function public.documento_do_papel() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_papel text;
begin
  select papel into v_papel from perfis where id = new.id;
  if v_papel = 'parceiro' then
    if new.cnpj is null then
      raise exception 'Parceiro se cadastra com o CNPJ da empresa.' using errcode = 'P0001';
    end if;
    new.cpf := null;
    new.nascimento := null;
  elsif new.cpf is null or new.nascimento is null then
    raise exception 'Informe CPF e data de nascimento.' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists documento_do_papel on perfis_privados;
create trigger documento_do_papel before insert or update on perfis_privados
  for each row execute function public.documento_do_papel();

-- conferência: tem que aparecer "true | false | false"
select public.cnpj_valido('11222333000181') as cnpj_ok,
       public.cnpj_valido('11222333000182') as digito_errado,
       public.cnpj_valido('11111111111111') as repetido;
