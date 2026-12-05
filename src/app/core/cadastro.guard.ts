import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';

import { BackendService } from './backend.service';
import { SessaoService } from './sessao.service';
import { SupabaseService } from './supabase.service';

/**
 * Área do organizador: quem está logado e ainda não completou o cadastro
 * (CPF, nascimento, endereço…) vai pra tela "Complete seu cadastro".
 * Se não der pra saber (sem banco/erro), deixa passar.
 */
export const cadastroCompletoGuard: CanActivateFn = async () => {
  const backend = inject(BackendService);
  const supabase = inject(SupabaseService);
  const router = inject(Router);
  const sessao = inject(SessaoService);
  if (!backend.cadastroNoSupabase || !supabase.contaId) return true;
  const cadastro = await backend.meuCadastro();
  if (cadastro === null) return router.parseUrl('/conta/completar');
  // parceiro é empresa: quem ainda está só com CPF completa com o CNPJ
  if (cadastro && sessao.conta?.papel === 'parceiro' && !cadastro.cnpj && backend.colunaCnpjExiste) {
    return router.parseUrl('/conta/completar');
  }
  return true;
};
