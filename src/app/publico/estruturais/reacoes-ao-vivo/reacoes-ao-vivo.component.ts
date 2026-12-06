import { Component, Input, OnChanges, OnDestroy } from '@angular/core';
import { Subscription } from 'rxjs';

import { BackendService } from '../../../core/backend.service';
import { PerfilService } from '../../services/perfil.service';

interface Voo { id: number; emoji: string; x: number; dur: number; giro: number }

/**
 * Reações estilo live do YouTube: um coração que abre a fileira de emojis;
 * o emoji escolhido sobe pela tela (pra você na hora e pra galera ao vivo),
 * e também aparece no painel do artista / telão.
 */
@Component({
    selector: 'app-reacoes-ao-vivo',
    template: `
    <div *ngIf="aberta" class="rv-barra" role="toolbar" aria-label="Reagir">
      <button type="button" *ngFor="let e of emojis" class="rv-emoji" (click)="reagir(e)" [attr.aria-label]="'Reagir com ' + e">{{ e }}</button>
    </div>
    <button type="button" class="rv-btn" [class.on]="aberta" (click)="aberta = !aberta"
      [attr.aria-expanded]="aberta" aria-label="Reações">
      <ion-icon [name]="aberta ? 'close' : 'heart-outline'"></ion-icon>
    </button>
    <div class="rv-voando" aria-hidden="true">
      <span *ngFor="let v of voando; trackBy: trackVoo" class="rv-voo" [style.left.%]="v.x"
        [style.animation-duration.ms]="v.dur" [style.--giro.deg]="v.giro">{{ v.emoji }}</span>
    </div>
  `,
    styles: [`
    :host { position: relative; display: inline-flex; flex-shrink: 0; }
    .rv-btn { appearance: none; width: 44px; height: 44px; display: grid; place-items: center;
      border: 1px solid var(--cf-border); border-radius: 50%; background: var(--cf-surface); color: var(--cf-text);
      font-size: 22px; cursor: pointer; transition: transform .15s, background .2s; }
    .rv-btn:active { transform: scale(.9); }
    .rv-btn.on { background: var(--cf-surface-2); }
    .rv-barra { position: absolute; right: -4px; bottom: calc(100% + 12px); z-index: 20; display: flex; gap: 2px; padding: 6px;
      border: 1px solid var(--cf-border-strong); border-radius: 999px; background: var(--cf-surface); box-shadow: var(--cf-shadow-lg);
      transform-origin: bottom right; animation: rvAbre .2s cubic-bezier(.2,.9,.25,1.2) both; }
    @keyframes rvAbre { from { opacity: 0; transform: scale(.7) translateY(8px); } }
    .rv-emoji { appearance: none; width: 42px; height: 42px; display: grid; place-items: center; border: 0; border-radius: 50%;
      background: none; font-size: 26px; cursor: pointer; transition: transform .12s; }
    .rv-emoji:hover { transform: scale(1.18); }
    .rv-emoji:active { transform: scale(1.35); }
    .rv-voando { position: fixed; left: 0; right: 0; bottom: 150px; height: 0; max-width: var(--cf-app-w); margin: 0 auto;
      z-index: 50; pointer-events: none; }
    .rv-voo { position: absolute; bottom: 0; font-size: 30px; animation: rvVoa 2.8s ease-out both;
      filter: drop-shadow(0 4px 8px rgba(0,0,0,.3)); }
    @keyframes rvVoa {
      0% { opacity: 0; transform: translate(0, 0) scale(.5); }
      12% { opacity: 1; transform: translate(-6px, -40px) scale(1.15) rotate(var(--giro, 0deg)); }
      50% { transform: translate(8px, -190px) scale(1) rotate(calc(var(--giro, 0deg) * -1)); }
      100% { opacity: 0; transform: translate(-6px, -360px) scale(.9) rotate(var(--giro, 0deg)); }
    }
  `],
    standalone: false
})
export class ReacoesAoVivoComponent implements OnChanges, OnDestroy {
  @Input() codigo = '';

  readonly emojis = ['❤️', '🔥', '👏', '😂', '😮', '🙌', '🎉'];
  aberta = false;
  voando: Voo[] = [];

  private sub?: Subscription;
  private vistas = new Set<string>();
  private primeiraLeva = true;
  private seq = 0;

  constructor(private backend: BackendService, private perfilService: PerfilService) { }

  ngOnChanges(): void {
    this.sub?.unsubscribe();
    this.vistas.clear();
    this.primeiraLeva = true;
    if (!this.codigo) return;
    const eu = this.perfilService.pessoaId;
    // reações da galera sobem aqui também (as minhas já subiram no toque)
    this.sub = this.backend.aoVivo(() => this.backend.reacoesRecentes(this.codigo, 20)).subscribe(lista => {
      for (const r of lista) {
        if (this.vistas.has(r.id)) continue;
        this.vistas.add(r.id);
        if (this.primeiraLeva || r.participanteId === eu) continue;
        this.soltar(r.emoji);
      }
      this.primeiraLeva = false;
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  /** Fecha a fileira (ex.: quando a pessoa começa a digitar). */
  fechar(): void {
    this.aberta = false;
  }

  reagir(emoji: string): void {
    if (!this.backend.exigirConta()) return;
    const p = this.perfilService.participante(this.codigo);
    if (!p) return;
    this.backend.reagir(this.codigo, p.id, emoji);
    this.soltar(emoji, true);
    try { navigator.vibrate?.(12); } catch { /* sem vibração */ }
  }

  private soltar(emoji: string, meu = false): void {
    if (this.voando.length > 40 || document.body.classList.contains('cf-leve')) return;
    const v: Voo = { id: ++this.seq, emoji, x: meu ? 82 + Math.random() * 10 : 55 + Math.random() * 38, dur: 2200 + Math.random() * 1200, giro: Math.random() * 30 - 15 };
    this.voando.push(v);
    setTimeout(() => this.voando = this.voando.filter(x => x.id !== v.id), v.dur + 50);
  }

  trackVoo(_: number, v: Voo) {
    return v.id;
  }
}
