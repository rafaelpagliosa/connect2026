import { Component, Input } from '@angular/core';

let proximo = 0;

/**
 * Carregando: spinner com o símbolo do CONNECT (o nome "skeleton" ficou por
 * compatibilidade — as telas continuam usando <app-skeleton>).
 *
 *  <app-skeleton tipo="lista" [itens]="4"></app-skeleton>
 *
 * tipos: lista (avatar + 2 linhas) · grade (quadrados) · post (publicação) · chat (balões)
 */
@Component({
    selector: 'app-skeleton',
    templateUrl: './skeleton.component.html',
    styleUrls: ['./skeleton.component.scss'],
    standalone: false
})
export class SkeletonComponent {
  @Input() tipo: 'lista' | 'grade' | 'post' | 'chat' = 'lista';
  @Input() itens = 4;

  /** id único do degradê (várias telas ficam no DOM ao mesmo tempo). */
  readonly idGrad = 'cf-spin-' + (++proximo);

  get lista(): number[] {
    return Array.from({ length: this.itens }, (_, i) => i);
  }

  /** Larguras variadas pra não parecer "copia e cola". */
  largura(i: number, base = 60): string {
    return `${base + ((i * 37) % 30)}%`;
  }
}
