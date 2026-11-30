-- =============================================================================
-- 013 — Corrige a validação de CPF do script 012
-- Rode no SQL Editor do Supabase (cole tudo e clique em Run).
--
-- O erro "column reference "i" is ambiguous" acontecia porque a função usava
-- o nome "i" tanto pra variável quanto dentro da consulta. Aqui ela é trocada
-- (mesma regra: 11 números + dígitos verificadores). Nada mais muda.
-- =============================================================================

create or replace function public.cpf_valido(p text) returns boolean
language plpgsql immutable as $$
declare
  d int[];
  soma int;
  resto int;
  k int;
begin
  if p is null or p !~ '^\d{11}$' or p ~ '^(\d)\1{10}$' then
    return false;
  end if;

  d := array(select substr(p, pos, 1)::int from generate_series(1, 11) as pos);

  soma := 0;
  for k in 1..9 loop soma := soma + d[k] * (11 - k); end loop;
  resto := (soma * 10) % 11;
  if resto = 10 then resto := 0; end if;
  if resto <> d[10] then return false; end if;

  soma := 0;
  for k in 1..10 loop soma := soma + d[k] * (12 - k); end loop;
  resto := (soma * 10) % 11;
  if resto = 10 then resto := 0; end if;
  return resto = d[11];
end $$;

-- conferência: tem que aparecer "true | false | false"
select public.cpf_valido('52998224725') as cpf_valido_ok,
       public.cpf_valido('52998224724') as digito_errado,
       public.cpf_valido('11111111111') as repetido;
