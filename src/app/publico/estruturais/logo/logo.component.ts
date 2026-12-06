import { Component, Input } from '@angular/core';

import { TipoEvento } from '../../../core/modelos';

let proximoId = 0;

/**
 * Letras "vazadas" (traço fino, com partes faltando), no estilo do FEST do logo original.
 * Cada letra ocupa a caixa a..b (27 de largura), altura 13.5 → 48.
 */
const LETRAS: Record<string, (a: number, b: number) => string> = {
  F: (a, b) => `M${a} 13.5H${b}M${a} 31H${b}M${a} 31V48`,
  E: (a, b) => `M${a} 13.5H${b - 1.5}M${a} 31H${b - 1.5}M${a} 46.5H${b - 1.5}`,
  S: (a, b) => `M${b} 13.5H${a}V31H${b}V46.5H${a}`,
  T: (a, b) => `M${a} 13.5H${b}M${(a + b) / 2} 13.5V48`,
  A: (a, b) => `M${a} 48V31M${a} 13.5H${b}V48M${a} 31H${b}`,
  L: (a, b) => `M${a} 13.5V46.5H${b}`,
  K: (a, b) => `M${a} 13.5V48M${b} 13.5L${a + 3} 31L${b} 48`,
  // O quase fechado: só um pequeno vão no topo (senão lê como "U")
  O: (a, b) => `M${a + 9} 13.5H${a}V46.5H${b}V13.5H${a + 17}`,
};

/** Complemento da marca em cada modo. O app geral é só CONNECT. */
export const SUFIXO_MODO: Record<TipoEvento, string> = {
  show: 'FEST',
  palestra: 'TALK',
  humor: 'LOL',
};

/**
 * Logo CONNECT em SVG, fiel ao connectFestLogo.png original (nítido em qualquer tamanho).
 *  - CONNECT: fonte ultra pesada e condensada (Anton), na cor do texto atual
 *  - complemento do modo (FEST / TALK / LOL): traço fino "vazado", degradê por letra
 *
 * Uso:
 *   <app-logo></app-logo>                    → CONNECT (app geral)
 *   <app-logo modo="show"></app-logo>        → CONNECT FEST
 *   <app-logo modo="palestra" [animado]="true"></app-logo>
 * O tamanho vem da altura (CSS) do elemento.
 */
@Component({
    selector: 'app-logo',
    templateUrl: './logo.component.html',
    styleUrls: ['./logo.component.scss'],
    standalone: false
})
export class LogoComponent {
  /** Desenha o complemento traço a traço ao aparecer. */
  @Input() animado = false;

  /** Brilho passando pelas letras (ligado em todos os logos; [reflexo]="false" desliga). */
  @Input() reflexo = true;

  /** Força o CONNECT branco (ex.: sobre fotos/fundos escuros). */
  @Input() claro = false;

  /** Modo do evento (define o complemento). Vazio = só CONNECT. */
  @Input() modo?: TipoEvento | '' | null;

  // ids únicos: o Ionic mantém várias telas no DOM ao mesmo tempo
  private readonly n = proximoId++;

  get idReflexo(): string {
    return 'cf-reflexo-' + this.n;
  }

  // A marca é só CONNECT em todos os modos (o complemento FEST/TALK/LOL foi aposentado).
  // O `modo` continua aceito pra não quebrar as telas que ainda passam ele.
  get letras(): { id: string; d: string; x1: number; x2: number }[] {
    const sufixo = '';
    return sufixo.split('').map((ch, i) => {
      const a = 198 + Math.round(i * 30.3 * 2) / 2;
      const b = a + 27;
      return { id: `cf-logo-${this.n}-${i}`, d: LETRAS[ch](a, b), x1: a - 1, x2: b + 1 };
    });
  }

  /** Largura do desenho (só CONNECT ou CONNECT + complemento). */
  get largura(): number {
    const n = 0;
    return n ? 198 + n * 30.3 + 1 : 197;
  }

  trackLetra(_: number, l: { id: string }) {
    return l.id;
  }
}
