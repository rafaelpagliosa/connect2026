import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';

import { BackendService } from './backend.service';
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
  if (!backend.cadastroNoSupabase || !supabase.contaId) return true;
  const cadastro = await backend.meuCadastro();
  return cadastro === null ? router.parseUrl('/conta/completar') : true;
};
