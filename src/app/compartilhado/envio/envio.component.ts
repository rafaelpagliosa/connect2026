import { Component } from '@angular/core';
import { EnvioService } from '../../core/envio.service';

/** Cartão global de envio (fica no app.component). */
@Component({
  selector: 'app-envio',
  template: `
    <div *ngIf="envio.estado$ | async as e" class="envio" [class.ok]="e.fase === 'ok'" [class.erro]="e.fase === 'erro'"
      role="status" aria-live="polite" (click)="envio.fechar()">
      <img *ngIf="e.img" [src]="e.img" alt="" class="envio-img">
      <span *ngIf="!e.img" class="envio-ic"><ion-icon [name]="e.icone || 'paper-plane'"></ion-icon></span>
      <span class="envio-txt">
        <b>{{ e.titulo }}</b>
        <small *ngIf="e.sub">{{ e.sub }}</small>
      </span>
      <ion-icon *ngIf="e.fase === 'ok'" name="checkmark-circle" class="envio-ok"></ion-icon>
      <ion-icon *ngIf="e.fase === 'erro'" name="alert-circle" class="envio-erro"></ion-icon>
      <span class="envio-barra"><i></i></span>
    </div>
  `,
  styles: [`
    :host { position: fixed; z-index: 40000; top: calc(10px + env(safe-area-inset-top)); left: 50%; transform: translateX(-50%);
      width: min(420px, calc(100vw - 24px)); pointer-events: none; }
    .envio { position: relative; display: flex; align-items: center; gap: 12px; padding: 10px 12px 14px; overflow: hidden;
      border: 1px solid var(--cf-border-strong); border-radius: 16px; background: var(--cf-surface); color: var(--cf-text);
      box-shadow: var(--cf-shadow-lg); pointer-events: auto; cursor: pointer; animation: envioEntra .3s cubic-bezier(.2,.9,.25,1.1) both; }
    .envio-img { flex-shrink: 0; width: 44px; height: 44px; object-fit: cover; border-radius: 10px; }
    .envio-ic { flex-shrink: 0; width: 44px; height: 44px; display: grid; place-items: center; border-radius: 12px;
      background: var(--cf-surface-2); color: var(--cf-accent-text); font-size: 22px; }
    .envio-txt { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .envio-txt b { font-size: 14px; }
    .envio-txt small { color: var(--cf-muted); font-size: 12px; }
    .envio-ok { font-size: 26px; color: #22C55E; animation: envioPop .35s cubic-bezier(.2,.9,.25,1.4) both; }
    .envio-erro { font-size: 26px; color: var(--cf-hot); animation: envioPop .35s cubic-bezier(.2,.9,.25,1.4) both; }
    .envio-barra { position: absolute; left: 0; right: 0; bottom: 0; height: 3px; background: var(--cf-surface-2); }
    .envio-barra i { display: block; width: 35%; height: 100%; background: var(--cf-grad); animation: envioAnda 1.1s ease-in-out infinite; }
    .ok .envio-barra i { width: 100%; animation: none; }
    .erro .envio-barra i { width: 100%; animation: none; background: var(--cf-hot); }
    @keyframes envioEntra { from { opacity: 0; transform: translateY(-14px) scale(.97); } }
    @keyframes envioPop { from { transform: scale(0); } }
    @keyframes envioAnda { 0% { transform: translateX(-100%); } 100% { transform: translateX(290%); } }
  `],
})
export class EnvioComponent {
  constructor(public envio: EnvioService) { }
}
