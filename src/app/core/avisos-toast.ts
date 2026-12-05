import { Injectable } from '@angular/core';
import { ToastController } from '@ionic/angular';
import type { ToastOptions } from '@ionic/core';
import { EnvioService } from './envio.service';

type TipoAviso = 'sucesso' | 'erro' | 'aviso';

const ERRO = /só pode|não respond|sem internet|sem conexão|desculpa|não deu|não consegu|não foi poss|não encontrad|erro|falh|inválid|incorret|muitas|muito rápido|bastante|suspens|recusad|você foi restring|não pode|não permitid|rode o script|já foi finaliz|ainda não começou|já aconteceu|calma|venceu|restrito|não confere/i;
const AVISO = /^(escolhe|escreve|preencha|digite|ninguém|ainda|pra sair|para sair)/i;

/**
 * Todos os toasts do app passam por aqui (substitui o ToastController do Ionic)
 * e viram o mesmo cartão dos envios (EnvioService), embaixo da tela:
 *  - o tipo (sucesso / erro / aviso) é descoberto pela mensagem, ou pela cor pedida;
 *  - um botão com ação (ex.: "Desfazer") vira o botão do cartão.
 * Quem chama continua usando create() + present() normalmente.
 */
@Injectable()
export class AvisosToastController extends ToastController {

  constructor(private envio: EnvioService) {
    super();
  }

  override create(opts: ToastOptions = {}): Promise<HTMLIonToastElement> {
    const msg = typeof opts.message === 'string' ? opts.message : '';
    const tipo: TipoAviso =
      opts.color === 'danger' || opts.icon === 'alert-circle-outline' || ERRO.test(msg) ? 'erro'
        : AVISO.test(msg) ? 'aviso' : 'sucesso';
    const botao = (opts.buttons || []).find(b => typeof b !== 'string' && b.role !== 'cancel' && typeof b.handler === 'function') as any;
    const duracao = Math.max(opts.duration ?? 2600, tipo === 'erro' ? 3800 : 2400);
    const envio = this.envio;
    const falso = {
      present: async () => envio.aviso(msg, tipo, {
        duracao, acao: botao ? { texto: botao.text || 'OK', fazer: () => botao.handler() } : undefined,
      }),
      dismiss: async () => { envio.fechar(); return true; },
      onDidDismiss: () => new Promise(res => setTimeout(() => res({}), duracao)),
      onWillDismiss: () => new Promise(res => setTimeout(() => res({}), duracao)),
    };
    return Promise.resolve(falso as unknown as HTMLIonToastElement);
  }
}
