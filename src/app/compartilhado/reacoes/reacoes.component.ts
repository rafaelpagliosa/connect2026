import { Component, ElementRef, HostListener, Input } from '@angular/core';

import { BackendService } from '../../core/backend.service';
import { AlvoReacao, EMOJIS_REACAO } from '../../core/modelos';

/**
 * Reagir a uma publicação / foto do álbum: botão que abre a fileira de emojis
 * (❤️🔥😂😮👏🙌) e o resumo ("❤️🔥 12"). Uma reação por pessoa (troca ou tira).
 */
@Component({
    selector: 'app-reagir',
    templateUrl: './reacoes.component.html',
    styleUrls: ['./reacoes.component.scss'],
    standalone: false
})
export class ReacoesComponent {
  @Input({ required: true }) alvo!: AlvoReacao;
  @Input({ required: true }) alvoId!: string;

  readonly emojis = EMOJIS_REACAO;
  aberto = false;
  pulou: string | null = null;

  constructor(private backend: BackendService, private el: ElementRef<HTMLElement>) { }

  get minha(): string | null {
    return this.backend.minhaReacao(this.alvo, this.alvoId);
  }

  get resumo(): { emoji: string; qtd: number }[] {
    return this.backend.reacoesResumo(this.alvo, this.alvoId);
  }

  get total(): number {
    return this.resumo.reduce((t, r) => t + r.qtd, 0);
  }

  alternar(ev: Event): void {
    ev.stopPropagation();
    this.aberto = !this.aberto;
  }

  reagir(emoji: string, ev: Event): void {
    ev.stopPropagation();
    this.backend.reagirConteudo(this.alvo, this.alvoId, emoji);
    this.aberto = false;
    this.pulou = emoji;
    setTimeout(() => this.pulou = null, 500);
  }

  /** Clicou fora: fecha a fileira. */
  @HostListener('document:click', ['$event'])
  fora(ev: Event): void {
    if (this.aberto && !this.el.nativeElement.contains(ev.target as Node)) this.aberto = false;
  }
}
