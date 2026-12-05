import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';

import { BackendService } from '../core/backend.service';
import { RECURSO_DA_ROTA, recursoLigado } from '../core/modelos';

/**
 * Tela de um recurso que o dono desligou (ex.: abriu /evento/10/musicas por um
 * link antigo): volta pra Home do evento em vez de mostrar uma tela que não funciona.
 */
export const recursoLigadoGuard: CanActivateFn = rota => {
  const id = rota.paramMap.get('id') || '';
  const tela = rota.url[1]?.path || '';
  // mensagens do artista abrem mesmo com o privado desligado
  if (tela === 'mensagens' && rota.paramMap.get('pessoa') === 'artista') return true;
  const recurso = RECURSO_DA_ROTA[tela];
  if (!recurso || recursoLigado(inject(BackendService).evento(id), recurso)) return true;
  return inject(Router).parseUrl(`/evento/${id}/home`);
};
