import { Component, HostBinding, OnDestroy } from '@angular/core';
import { Subscription } from 'rxjs';
import { EnvioService } from '../../core/envio.service';

/**
 * Cartão global de aviso/envio (fica no app.component).
 * Celular: embaixo, logo acima da barra de navegação. PC: canto inferior direito.
 */
@Component({
    selector: 'app-envio',
    template: `
    <div *ngIf="envio.estado$ | async as e" class="envio" [class.ok]="e.fase === 'ok'" [class.erro]="e.fase === 'erro'"
      [class.aviso]="e.fase === 'aviso'" [class.simples]="e.simples"
      [attr.role]="e.fase === 'erro' ? 'alert' : 'status'" aria-live="polite" (click)="envio.fechar()">
      <img *ngIf="e.img" [src]="e.img" alt="" class="envio-img">
      <span *ngIf="!e.img" class="envio-ic"><ion-icon [name]="e.icone || 'paper-plane'"></ion-icon></span>
      <span class="envio-txt">
        <b>{{ e.titulo }}</b>
        <small *ngIf="e.sub">{{ e.sub }}</small>
      </span>
      <button *ngIf="e.acao as a" type="button" class="envio-acao" (click)="$event.stopPropagation(); a.fazer(); envio.fechar()">{{ a.texto }}</button>
      <ion-icon *ngIf="e.fase === 'ok' && !e.simples" name="checkmark-circle" class="envio-ok"></ion-icon>
      <ion-icon *ngIf="e.fase === 'erro' && !e.simples" name="alert-circle" class="envio-erro"></ion-icon>
      <span class="envio-barra"><i></i></span>
    </div>
  `,
    styles: [`
    :host { position: fixed; z-index: 40000; left: 50%; transform: translateX(-50%);
      bottom: var(--envio-baixo, calc(16px + env(safe-area-inset-bottom)));
      width: min(420px, calc(100vw - 24px)); pointer-events: none; }
    @media (min-width: 1024px) {
      :host { left: auto; right: 24px; transform: none; width: 380px; bottom: 24px; }
    }
    .envio { position: relative; display: flex; align-items: center; gap: 12px; padding: 10px 12px 14px; overflow: hidden;
      border: 1px solid var(--cf-border-strong); border-radius: 16px; background: var(--cf-surface); color: var(--cf-text);
      box-shadow: var(--cf-shadow-lg); pointer-events: auto; cursor: pointer; animation: envioEntra .3s cubic-bezier(.2,.9,.25,1.1) both; }
    .envio-img { flex-shrink: 0; width: 44px; height: 44px; object-fit: cover; border-radius: 10px; }
    .envio-ic { flex-shrink: 0; width: 44px; height: 44px; display: grid; place-items: center; border-radius: 12px;
      background: var(--cf-surface-2); color: var(--cf-accent-text); font-size: 22px; }
    .simples .envio-ic { width: 38px; height: 38px; font-size: 22px; }
    .simples.erro .envio-ic { color: var(--cf-hot); }
    .simples.aviso .envio-ic { color: #F5A524; }
    .envio-txt { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .envio-txt b { font-size: 14px; line-height: 1.35; }
    .envio-txt small { color: var(--cf-muted); font-size: 12px; }
    .envio-acao { appearance: none; flex-shrink: 0; height: 32px; padding: 0 12px; border: 0; border-radius: 999px;
      background: var(--cf-surface-2); color: var(--cf-accent-text); font: 800 13px var(--cf-font-body); cursor: pointer; }
    .envio-ok { font-size: 26px; color: #22C55E; animation: envioPop .35s cubic-bezier(.2,.9,.25,1.4) both; }
    .envio-erro { font-size: 26px; color: var(--cf-hot); animation: envioPop .35s cubic-bezier(.2,.9,.25,1.4) both; }
    .envio-barra { position: absolute; left: 0; right: 0; bottom: 0; height: 3px; background: var(--cf-surface-2); }
    .envio-barra i { display: block; width: 35%; height: 100%; background: var(--cf-grad); animation: envioAnda 1.1s ease-in-out infinite; }
    .ok .envio-barra i { width: 100%; animation: none; }
    .erro .envio-barra i { width: 100%; animation: none; background: var(--cf-hot); }
    .aviso .envio-barra i { width: 100%; animation: none; background: #F5A524; }
    @keyframes envioEntra { from { opacity: 0; transform: translateY(14px) scale(.97); } }
    @keyframes envioPop { from { transform: scale(0); } }
    @keyframes envioAnda { 0% { transform: translateX(-100%); } 100% { transform: translateX(290%); } }
  `],
    standalone: false
})
export class EnvioComponent implements OnDestroy {
  /** Distância do rodapé: logo acima da barra de navegação de baixo (se a tela tiver). */
  @HostBinding('style.--envio-baixo') baixo?: string;
  private sub: Subscription;

  constructor(public envio: EnvioService) {
    this.sub = envio.estado$.subscribe(e => { if (e) this.baixo = alturaDaBarra(); });
  }

  ngOnDestroy(): void {
    this.sub.unsubscribe();
  }
}

/** Acima da barra de baixo visível (celular); sem barra, fica a 16 px do rodapé. */
function alturaDaBarra(): string | undefined {
  const barra = Array.from(document.querySelectorAll<HTMLElement>('nav.tabbar')).find(b => {
    if (b.closest('.ion-page-hidden')) return false;
    const r = b.getBoundingClientRect();
    return r.height > 0 && r.bottom > window.innerHeight - 4;
  });
  if (!barra) return undefined;
  return `${Math.round(window.innerHeight - barra.getBoundingClientRect().top + 10)}px`;
}
