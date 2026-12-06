import { Component, ElementRef, EventEmitter, Input, Output } from '@angular/core';

import { AdesivoStory, EstiloStory, Evento, FILTROS_STORY, FUNDOS_STORY, PosStory, dataEvento } from '../../core/modelos';

/**
 * Desenha um story com o estilo escolhido pelo organizador:
 * fundo (foto com filtro ou cor), texto (fonte, cor, destaque, tamanho, posição)
 * e adesivos do evento (#número, data/hora, local, AO VIVO) + emojis.
 *
 * O editor (Novo story) e o visualizador usam o mesmo componente, então
 * a prévia é exatamente o que o público vê.
 * Com [camadas]="true" não desenha a foto (o visualizador já desenha a dele).
 * Com [editavel]="true" dá pra arrastar texto, adesivos e emojis (emite estiloChange).
 */
@Component({
    selector: 'app-story-arte',
    templateUrl: './story-arte.component.html',
    styleUrls: ['./story-arte.component.scss'],
    standalone: false
})
export class StoryArteComponent {
  @Input() imagem?: string;
  @Input() texto?: string;
  @Input() estilo?: EstiloStory;
  /** Evento onde o story está sendo visto (pros adesivos). */
  @Input() evento?: Evento;
  /** true = só fundo colorido, texto e adesivos (sem a foto). */
  @Input() camadas = false;
  /** Editor: arrastar os elementos. */
  @Input() editavel = false;
  /** Elemento selecionado no editor: 'texto' | 'a:<adesivo>' | 'e:<índice>'. */
  @Input() selecionado?: string;

  @Output() estiloChange = new EventEmitter<EstiloStory>();
  @Output() selecionadoChange = new EventEmitter<string | undefined>();

  constructor(private el: ElementRef<HTMLElement>) { }

  get fundoCss(): string | null {
    const f = this.estilo?.fundo;
    return !this.imagem && f ? (FUNDOS_STORY[f]?.css || FUNDOS_STORY['noite'].css) : null;
  }

  get filtroCss(): string {
    return FILTROS_STORY[this.estilo?.filtro || 'normal']?.css || 'none';
  }

  get classes(): string {
    const e = this.estilo || {};
    return [
      'f-' + (e.fonte || 'moderna'),
      'p-' + (e.posicao || 'meio'),
      't-' + (e.tamanho || 'm'),
      'd-' + (e.destaque || 'sombra'),
      e.tx ? 'tx-livre' : '',
      e.ap ? 'ap-livre' : '',
      this.editavel ? 'editavel' : '',
    ].join(' ');
  }

  get corTexto(): string {
    return this.estilo?.cor || (this.estilo?.fundo === 'branco' && !this.imagem ? '#0B0B0F' : '#FFFFFF');
  }

  tem(a: string): boolean {
    return !!this.estilo?.adesivos?.includes(a as any);
  }

  get quando(): string {
    return this.evento ? dataEvento(this.evento) : '';
  }

  /** Estilo (posição/escala/giro) de um elemento com posição livre. */
  pos(p?: PosStory): Record<string, string> | null {
    if (!p) return null;
    return {
      left: p.x + '%',
      top: p.y + '%',
      transform: `translate(-50%, -50%) rotate(${p.r || 0}deg) scale(${p.s || 1})`,
    };
  }

  posAdesivo(a: string): Record<string, string> | null {
    return this.pos(this.estilo?.ap?.[a as AdesivoStory]);
  }

  // ---------------------------------------------------------------- arrastar (editor)
  private arrasto?: { chave: string; dx: number; dy: number; rect: DOMRect };

  apertou(ev: PointerEvent, chave: string): void {
    if (!this.editavel) return;
    ev.preventDefault();
    ev.stopPropagation();
    const arte = this.el.nativeElement.querySelector('.arte') as HTMLElement;
    const rect = arte.getBoundingClientRect();
    // primeira vez que mexe: guarda a posição atual de tudo daquele tipo (nada "pula")
    let e: EstiloStory = { ...(this.estilo || {}) };
    if (chave === 'texto' && !e.tx) e.tx = this.centroDe('.arte-texto', rect) || { x: 50, y: 50 };
    if (chave.startsWith('a:') && !e.ap) {
      const ap: Partial<Record<AdesivoStory, PosStory>> = {};
      arte.querySelectorAll<HTMLElement>('.adesivo[data-a]').forEach(n => {
        const c = this.centroDoEl(n, rect);
        ap[n.dataset['a'] as AdesivoStory] = { x: c.x, y: c.y, r: n.classList.contains('par') ? 2 : -2 };
      });
      e.ap = ap;
    }
    const atual = this.lerPos(e, chave);
    const px = (ev.clientX - rect.left) / rect.width * 100, py = (ev.clientY - rect.top) / rect.height * 100;
    this.arrasto = { chave, dx: px - (atual?.x ?? px), dy: py - (atual?.y ?? py), rect };
    (ev.currentTarget as Element).setPointerCapture?.(ev.pointerId);
    this.selecionadoChange.emit(chave);
    if (e !== this.estilo) this.estiloChange.emit(e);
  }

  moveu(ev: PointerEvent): void {
    const a = this.arrasto;
    if (!a || !this.estilo) return;
    const x = this.limitar((ev.clientX - a.rect.left) / a.rect.width * 100 - a.dx);
    const y = this.limitar((ev.clientY - a.rect.top) / a.rect.height * 100 - a.dy);
    this.estiloChange.emit(this.comPos(this.estilo, a.chave, { x, y }));
  }

  soltou(): void {
    this.arrasto = undefined;
  }

  private limitar(v: number): number {
    return Math.round(Math.min(98, Math.max(2, v)) * 10) / 10;
  }

  private centroDe(sel: string, rect: DOMRect): PosStory | undefined {
    const n = this.el.nativeElement.querySelector(sel) as HTMLElement | null;
    return n ? this.centroDoEl(n, rect) : undefined;
  }

  private centroDoEl(n: HTMLElement, rect: DOMRect): PosStory {
    const r = n.getBoundingClientRect();
    return { x: this.limitar((r.left + r.width / 2 - rect.left) / rect.width * 100), y: this.limitar((r.top + r.height / 2 - rect.top) / rect.height * 100) };
  }

  private lerPos(e: EstiloStory, chave: string): PosStory | undefined {
    if (chave === 'texto') return e.tx;
    if (chave.startsWith('a:')) return e.ap?.[chave.slice(2) as AdesivoStory];
    if (chave.startsWith('e:')) return e.em?.[+chave.slice(2)];
    return undefined;
  }

  /** Novo estilo com a posição (ou escala/giro) de um elemento mudada. */
  comPos(e: EstiloStory, chave: string, m: Partial<PosStory>): EstiloStory {
    const n: EstiloStory = { ...e };
    if (chave === 'texto') n.tx = { ...(n.tx || { x: 50, y: 50 }), ...m };
    else if (chave.startsWith('a:')) {
      const a = chave.slice(2) as AdesivoStory;
      n.ap = { ...(n.ap || {}), [a]: { ...(n.ap?.[a] || { x: 50, y: 70 }), ...m } };
    } else if (chave.startsWith('e:')) {
      const i = +chave.slice(2);
      n.em = (n.em || []).map((x, k) => k === i ? { ...x, ...m } : x);
    }
    return n;
  }
}
