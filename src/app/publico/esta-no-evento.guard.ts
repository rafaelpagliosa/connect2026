import { inject } from '@angular/core';
import { CanActivateFn, Router, UrlTree } from '@angular/router';
import { filter, firstValueFrom, map, race, startWith, timer } from 'rxjs';

import { BackendService } from '../core/backend.service';
import { SessaoService } from '../core/sessao.service';
import { registrarErroCodigo } from './tentativas-codigo';

/**
 * Telas de dentro do evento (/evento/:id/...) só abrem pra quem ENTROU nele
 * (passou pela entrada: nome, idade, aceite). Quem troca o número na URL:
 *  - evento não existe → volta pra entrada e conta como número errado
 *    (na 4ª vez aparece o joguinho de espera)
 *  - evento existe, mas a pessoa não entrou → vai pra entrada desse evento
 *    (é o mesmo caminho de quem abre um link de convite)
 */
export const estaNoEventoGuard: CanActivateFn = async rota => {
  const backend = inject(BackendService);
  const router = inject(Router);
  const pessoa = inject(SessaoService).pessoaId;
  const id = String(rota.paramMap.get('id') || '').trim();

  const entrada = (comCodigo: boolean): UrlTree =>
    router.createUrlTree(['/evento/inicio'], comCodigo ? { queryParams: { codigo: id } } : {});

  if (!/^\d{1,10}$/.test(id) || !backend.evento(id)) {
    registrarErroCodigo();
    return entrada(false);
  }

  const entrou = () => !!backend.participante(pessoa, id)?.aceitouPrivacidade;
  if (entrou()) return true;

  // a lista do banco ainda não chegou (entrou por outro aparelho?): espera um pouco
  if (!backend.pronto('participantes', id)) {
    const chegou = await firstValueFrom(race(
      backend.mudou$.pipe(startWith(null), filter(() => backend.pronto('participantes', id) || entrou()), map(() => true)),
      timer(5000).pipe(map(() => false)),
    ));
    if (!chegou) return true;   // banco lento: deixa abrir (o cabeçalho tira a pessoa se ela não estiver no evento)
    if (entrou()) return true;
  }
  return entrada(true);
};
