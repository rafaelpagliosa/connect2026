import { Component, EventEmitter, Input, Output } from '@angular/core';

import { BackendService } from '../../core/backend.service';
import { SEMAFORO, Semaforo } from '../../core/modelos';

/**
 * Semaforozinho (🟢 solteiro · 🔴 comprometido) ao lado do nome ou no avatar.
 * É um semáforo de verdade em miniatura (a luz da pessoa acesa), pra não confundir com "online".
 * Só aparece se o artista ligou o recurso no evento e a pessoa escolheu.
 *
 *   <app-semaforo [codigo]="idEvento" [pessoa]="p.id"></app-semaforo>            → bolinha
 *   <app-semaforo [codigo]="idEvento" [pessoa]="p.id" [texto]="true"></app-semaforo> → bolinha + rótulo
 *   <app-semaforo class="no-avatar" …>  (dentro do .cf-avatar: fica no canto)
 */
@Component({
    selector: 'app-semaforo',
    template: `<span *ngIf="status as s" class="sem" [class.sem--texto]="texto" [style.--sem-cor]="cor(s)"
    role="img" [attr.aria-label]="rotulo(s)" [attr.title]="rotulo(s)"><span class="poste">
      <i [class.acesa]="s === 'comprometido'"></i><i [class.acesa]="s === 'solteiro'"></i></span><b *ngIf="texto">{{ rotulo(s) }}</b></span>`,
    styles: [`
    :host { display: inline-flex; vertical-align: middle; }
    .sem { display: inline-flex; align-items: center; gap: 5px; }
    /* o poste: caixinha escura com duas luzes (vermelha em cima, verde embaixo) */
    .poste { display: inline-flex; flex-direction: column; align-items: center; justify-content: space-between; gap: 1.5px;
      width: 9px; height: 15px; padding: 2px 0; box-sizing: border-box; border-radius: 3px;
      background: #18181B; box-shadow: 0 0 0 1.5px var(--cf-bg); flex-shrink: 0; }
    .poste i { width: 4.5px; height: 4.5px; border-radius: 50%; background: #3F3F46; }
    .poste i.acesa { background: var(--sem-cor); box-shadow: 0 0 4px var(--sem-cor); }
    .sem--texto { padding: 3px 9px 3px 7px; border-radius: 999px; border: 1px solid var(--cf-border);
      background: var(--cf-surface-2); }
    .sem--texto .poste { box-shadow: none; }
    .sem b { font: 600 12px var(--cf-font-body); color: var(--cf-text); }
    :host(.no-avatar) { position: absolute; right: -3px; top: -3px; z-index: 2; }
    :host(.no-avatar) .poste { width: 11px; height: 19px; padding: 2.5px 0; border-radius: 4px; box-shadow: 0 0 0 2px var(--cf-bg); }
    :host(.no-avatar) .poste i { width: 5.5px; height: 5.5px; }
  `],
    standalone: false
})
export class SemaforoComponent {
  @Input() codigo: any = '';
  @Input() pessoa = '';
  /** Valor direto (quando a tela já tem); senão busca pelo evento + pessoa. */
  @Input() valor?: Semaforo | null;
  @Input() texto = false;

  constructor(private backend: BackendService) { }

  get status(): Semaforo | null {
    if (this.valor !== undefined) return this.valor;
    return this.pessoa ? this.backend.semaforoDe(String(this.codigo), this.pessoa) : null;
  }

  cor(s: Semaforo): string {
    return SEMAFORO[s].cor;
  }

  rotulo(s: Semaforo): string {
    return SEMAFORO[s].rotulo;
  }
}

/** Escolha do semáforo (entrada no evento e editar perfil). */
@Component({
    selector: 'app-semaforo-escolha',
    template: `
    <div class="esc" role="radiogroup" aria-label="Semáforo">
      <button type="button" *ngFor="let o of opcoes" class="esc-op" [class.on]="valor === o.id"
        role="radio" [attr.aria-checked]="valor === o.id" (click)="escolher(o.id)">
        <i *ngIf="o.cor" [style.background]="o.cor"></i>{{ o.rotulo }}
      </button>
    </div>`,
    styles: [`
    .esc { display: flex; flex-wrap: wrap; gap: 8px; }
    .esc-op { appearance: none; display: inline-flex; align-items: center; gap: 7px; height: 38px; padding: 0 14px;
      border-radius: 999px; border: 1px solid var(--cf-border-strong); background: var(--cf-surface);
      color: var(--cf-text); font: 500 13.5px var(--cf-font-body); cursor: pointer; transition: border-color .15s, background .15s; }
    .esc-op i { width: 10px; height: 10px; border-radius: 50%; }
    .esc-op.on { border-color: var(--cf-primary); background: var(--cf-surface-2); box-shadow: var(--cf-ring); font-weight: 600; }
  `],
    standalone: false
})
export class SemaforoEscolhaComponent {
  @Input() valor: Semaforo | null | undefined = null;
  @Output() valorChange = new EventEmitter<Semaforo | null>();

  readonly opcoes: { id: Semaforo | null; rotulo: string; cor?: string }[] = [
    { id: 'solteiro', rotulo: SEMAFORO.solteiro.rotulo, cor: SEMAFORO.solteiro.cor },
    { id: 'comprometido', rotulo: SEMAFORO.comprometido.rotulo, cor: SEMAFORO.comprometido.cor },
    { id: null, rotulo: 'Não mostrar' },
  ];

  escolher(v: Semaforo | null): void {
    this.valor = v;
    this.valorChange.emit(v);
  }
}
