import { Component, ElementRef, Input, ViewChild } from '@angular/core';

import { BackendService } from '../../core/backend.service';
import { NIVEIS_SELO, NivelSelo, proximoSelo, seloPara } from '../../core/modelos';

/**
 * Selo da pessoa no CONNECT (somando as interações de todos os eventos): Bronze (10), Prata (20), Ouro (30),
 * Platina (40) e Diamante (50).
 *  - <app-selo [codigo] [pessoa]>                  → selinho ao lado do nome (some abaixo de 10)
 *  - <app-selo [codigo] [pessoa] [completo]="true"> → cartão com a barra até o próximo selo
 */
@Component({
    selector: 'app-selo',
    templateUrl: './selo.component.html',
    styleUrls: ['./selo.component.scss'],
    standalone: false
})
export class SeloComponent {
  /** Evento onde o selo aparece (opcional; só pra contexto). */
  @Input() codigo = '';
  @Input({ required: true }) pessoa!: string;
  @Input() completo = false;
  /** Não mostra nada: só serve pra abrir a explicação (ex.: medalha do /eu). */
  @Input() soExplicacao = false;
  /** No cartão completo: "Você" ou o nome da pessoa. */
  @Input() eu = false;

  readonly niveis = NIVEIS_SELO;
  /** Folha "o que é esse selo" aberta. */
  explicando = false;

  /** O que conta como interação (em qualquer evento do CONNECT). */
  readonly comoConta: { icone: string; txt: string }[] = [
    { icone: 'musical-notes-outline', txt: 'Pedir música ou dar hype num pedido' },
    { icone: 'chatbubbles-outline', txt: 'Mandar ou curtir recado' },
    { icone: 'gift-outline', txt: 'Mandar presente pro artista' },
    { icone: 'heart-outline', txt: 'Curtir publicação' },
    { icone: 'chatbox-ellipses-outline', txt: 'Mandar mensagem no chat da palestra' },
    { icone: 'bar-chart-outline', txt: 'Votar nas enquetes' },
    { icone: 'bulb-outline', txt: 'Sugerir ou votar em temas do humor' },
    { icone: 'flash-outline', txt: 'Responder as perguntas rápidas' },
  ];

  get nomePessoa(): string {
    return (this.codigo && this.backend.participante(this.pessoa, String(this.codigo))?.nome) || 'Essa pessoa';
  }

  @ViewChild('folha') set folha(el: ElementRef<HTMLElement> | undefined) {
    if (el) document.body.appendChild(el.nativeElement);
  }

  abrirExplicacao(ev?: Event): void {
    ev?.stopPropagation();
    this.explicando = true;
  }

  fecharExplicacao(ev?: Event): void {
    ev?.stopPropagation();
    this.explicando = false;
  }

  constructor(private backend: BackendService) { }

  /** Moderador(a) deste evento? */
  get moderador(): boolean {
    return !!this.codigo && this.backend.ehModerador(String(this.codigo), this.pessoa);
  }

  get total(): number {
    return this.pessoa ? this.backend.interacoesConnect(this.pessoa, this.codigo) : 0;
  }

  get nivel(): NivelSelo | undefined {
    return seloPara(this.total);
  }

  get proximo() {
    return proximoSelo(this.total);
  }

  /** 0–100 do caminho até o próximo selo. */
  get progresso(): number {
    const p = this.proximo;
    if (!p) return 100;
    const base = this.nivel?.min || 0;
    return Math.max(4, Math.round(((this.total - base) / (p.nivel.min - base)) * 100));
  }

  alcancou(n: NivelSelo): boolean {
    return this.total >= n.min;
  }
}
