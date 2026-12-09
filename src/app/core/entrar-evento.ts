import { Router } from '@angular/router';

import { BackendService } from './backend.service';
import { EnvioService } from './envio.service';
import { Evento, diaCurto, situacaoEvento } from './modelos';

/**
 * Abrir um evento de fora dele (Seguindo, perfil do artista/bar).
 * O número do evento é a chave de entrada: aqui ele NUNCA vai preenchido.
 *  - ainda não é o dia: avisa e fica onde está
 *  - já entrou nesse evento antes: vai direto pra home dele
 *  - nunca entrou: abre a entrada vazia (escaneia o QR ou digita o número do local)
 */
export async function abrirEventoDeFora(e: Evento, backend: BackendService, router: Router, envio: EnvioService): Promise<void> {
  if (situacaoEvento(e) === 'antes') {
    envio.aviso(`A entrada abre no dia: ${diaCurto(e.data)}${e.hora ? ' às ' + e.hora : ''}. A gente te avisa!`, 'aviso', { duracao: 4000 });
    return;
  }
  const jaEntrei = (await backend.meusEventosParticipados()).some(p => String(p.evento.codigo) === String(e.codigo));
  if (jaEntrei) {
    router.navigate(['/evento', e.codigo, 'home']);
    return;
  }
  envio.aviso('Pra entrar, escaneie o QR code ou digite o número do evento que está no local.', 'aviso', { duracao: 4500 });
  router.navigate(['/evento/inicio']);
}
