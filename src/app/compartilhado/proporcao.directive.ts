import { Directive, ElementRef, HostListener, Input } from '@angular/core';

/**
 * Faz o quadro da imagem seguir o FORMATO REAL da foto (como no Instagram),
 * em vez de cortar tudo num formato fixo.
 *
 * O formato fica entre os limites do feed do Instagram:
 *  - em pé: no máximo 4:5 (mais alta que isso, corta um pouco em cima/embaixo)
 *  - deitada: no máximo 1,91:1 (mais larga que isso, corta um pouco dos lados)
 *
 * Uso: <div class="post-media"><img appProporcao [src]="..."></div>
 * (o "quadro" é o elemento pai da imagem)
 */
@Directive({ selector: 'img[appProporcao]' })
export class ProporcaoDirective {
  /** Limites (largura ÷ altura). */
  @Input() minProporcao = 4 / 5;
  @Input() maxProporcao = 1.91;

  constructor(private el: ElementRef<HTMLImageElement>) { }

  @HostListener('load')
  carregou(): void {
    const img = this.el.nativeElement;
    if (!img.naturalWidth || !img.naturalHeight) return;
    const real = img.naturalWidth / img.naturalHeight;
    const r = Math.min(this.maxProporcao, Math.max(this.minProporcao, real));
    const quadro = img.parentElement;
    if (quadro) quadro.style.aspectRatio = String(r);
  }
}
