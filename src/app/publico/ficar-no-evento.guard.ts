import { inject } from '@angular/core';
import { CanDeactivateFn, Router } from '@angular/router';
import { ToastController } from '@ionic/angular';

let ultimoAviso = 0;

/**
 * Dentro de um evento, o "voltar" (do celular ou do navegador) NÃO tira a pessoa
 * do evento: ele só anda entre as telas do próprio evento.
 * Sair do evento é só pelo botão "Sair do evento" no Perfil (ou quando o app
 * manda sair, ex.: o organizador excluiu a pessoa) — essas saídas não são "voltar",
 * então passam livres.
 */
export const ficarNoEvento: CanDeactivateFn<unknown> = (_tela, atual, _estado, proximo) => {
  const nav = inject(Router).getCurrentNavigation();
  if (nav?.trigger !== 'popstate') return true;            // botão do app: pode

  const id = atual.paramMap.get('id');
  if (id && proximo.url.startsWith(`/evento/${id}/`)) return true;   // continua no mesmo evento

  // tentou sair do evento pelo voltar: fica, e explica como sair (sem repetir o aviso toda hora)
  if (Date.now() - ultimoAviso > 4000) {
    ultimoAviso = Date.now();
    inject(ToastController)
      .create({ message: 'Pra sair do evento, vá em Perfil → Sair do evento.', duration: 2600 })
      .then(t => t.present());
  }
  return false;
};
