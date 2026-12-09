import { Directive, ElementRef, EventEmitter, NgZone, OnDestroy, OnInit, Output } from '@angular/core';

/**
 * Avisa (visto) UMA vez quando o elemento fica pelo menos 60% na tela por 1 segundo.
 * Uso: <article appVistoNaTela (visto)="marcar(pub)">
 * (pra contar visualização de publicação sem contar quem só passou rolando)
 */
@Directive({
    selector: '[appVistoNaTela]',
    standalone: false
})
export class VistoNaTelaDirective implements OnInit, OnDestroy {
  @Output() visto = new EventEmitter<void>();

  private obs?: IntersectionObserver;
  private timer: any;

  constructor(private el: ElementRef<HTMLElement>, private zone: NgZone) { }

  ngOnInit(): void {
    if (typeof IntersectionObserver === 'undefined') return;
    this.zone.runOutsideAngular(() => {
      this.obs = new IntersectionObserver(([e]) => {
        clearTimeout(this.timer);
        if (e.isIntersecting && e.intersectionRatio >= 0.6) {
          this.timer = setTimeout(() => {
            this.obs?.disconnect();
            this.zone.run(() => this.visto.emit());
          }, 1000);
        }
      }, { threshold: [0, 0.6] });
      this.obs.observe(this.el.nativeElement);
    });
  }

  ngOnDestroy(): void {
    clearTimeout(this.timer);
    this.obs?.disconnect();
  }
}
