import { Directive, EventEmitter, NgZone, OnDestroy, OnInit, Output } from '@angular/core';

let contador = 0;

/**
 * O "voltar" do celular fecha o popup aberto (em vez de sair da tela).
 *
 * Coloque no elemento do popup (o que aparece/some com *ngIf):
 *   <div class="sheet" *ngIf="aberto" appFechaNoVoltar (voltar)="aberto = false">
 *
 * Como funciona: ao abrir, cria uma "entrada" no histórico com a mesma URL.
 * O voltar do celular consome essa entrada → avisa (voltar). Se o popup fechar
 * pelo X/fundo, a entrada extra é removida sozinha.
 */
@Directive({
    selector: '[appFechaNoVoltar]',
    standalone: false
})
export class FechaNoVoltarDirective implements OnInit, OnDestroy {

  @Output() voltar = new EventEmitter<void>();

  private readonly marca = 'cf-popup-' + (++contador) + '-' + Date.now();
  private aberto = false;

  constructor(private zone: NgZone) { }

  private aoVoltar = (): void => {
    if (!this.aberto) return;
    // ainda está na nossa entrada? então não foi o voltar que fechou este popup
    if (history.state?.cfPopup === this.marca) return;
    this.aberto = false;
    window.removeEventListener('popstate', this.aoVoltar);
    this.zone.run(() => this.voltar.emit());
  };

  ngOnInit(): void {
    try {
      history.pushState({ ...(history.state || {}), cfPopup: this.marca }, '');
      this.aberto = true;
      window.addEventListener('popstate', this.aoVoltar);
    } catch { /* sem histórico (raro): o popup só não fecha no voltar */ }
  }

  ngOnDestroy(): void {
    window.removeEventListener('popstate', this.aoVoltar);
    // fechou pelo X/fundo: tira a entrada extra (só se ainda estamos nela)
    if (this.aberto && history.state?.cfPopup === this.marca) history.back();
    this.aberto = false;
  }
}
