import { Injectable } from '@angular/core';
import { AlertController } from '@ionic/angular';

export interface OpcoesConfirmar {
  titulo: string;
  texto?: string;
  /** Texto do botão de confirmar (padrão: o verbo da pergunta). */
  botao?: string;
  cancelar?: string;
  /** Ação destrutiva: botão vermelho. */
  perigo?: boolean;
}

/** Verbos que pedem botão vermelho (ação destrutiva). */
const DESTRUTIVOS = ['apagar', 'excluir', 'remover', 'tirar', 'finalizar', 'restringir', 'banir', 'sair'];
/** Rótulo do botão quando o verbo sozinho fica estranho. */
const ROTULOS: Record<string, string> = { tirar: 'Tirar do ar', gerar: 'Gerar novo', sortear: 'Sortear de novo' };

/**
 * Janela de confirmação no visual do CONNECT (no lugar do confirm() do navegador).
 *
 *   if (await this.dialogo.confirmar('Apagar essa enquete?')) …
 *   await this.dialogo.confirmar({ titulo: 'Finalizar?', texto: '…', botao: 'Finalizar', perigo: true })
 *
 * Com texto simples, a primeira frase vira o título e o resto vira a explicação.
 */
@Injectable({ providedIn: 'root' })
export class DialogoService {

  constructor(private alert: AlertController) { }

  async confirmar(pergunta: string | OpcoesConfirmar): Promise<boolean> {
    const o = typeof pergunta === 'string' ? this.montar(pergunta) : pergunta;
    const verbo = o.titulo.trim().split(/\s+/)[0].toLowerCase().replace(/[^a-zà-ú]/g, '');
    const perigo = o.perigo ?? DESTRUTIVOS.includes(verbo);
    const botao = o.botao || ROTULOS[verbo] || (verbo ? verbo[0].toUpperCase() + verbo.slice(1) : 'Confirmar');

    const a = await this.alert.create({
      header: o.titulo,
      message: o.texto,
      cssClass: ['cf-alerta', perigo ? 'cf-alerta--perigo' : ''],
      buttons: [
        { text: o.cancelar || 'Cancelar', role: 'cancel', cssClass: 'cf-alerta-cancelar' },
        { text: botao, role: 'confirm', cssClass: 'cf-alerta-ok' },
      ],
    });
    await a.present();
    const { role } = await a.onDidDismiss();
    return role === 'confirm';
  }

  /** "Título?\n\nExplicação" ou "Título? Explicação." → título + texto. */
  private montar(t: string): OpcoesConfirmar {
    const [primeira, ...resto] = t.split(/\n\s*\n/);
    if (resto.length) return { titulo: primeira.trim(), texto: resto.join('\n\n').trim() };
    const m = t.match(/^(.+?\?)\s+(.+)$/s);
    return m ? { titulo: m[1].trim(), texto: m[2].trim() } : { titulo: t.trim() };
  }
}
