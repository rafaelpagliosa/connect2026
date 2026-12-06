import { Directive, ElementRef, HostListener, Input } from '@angular/core';

/**
 * Faz o quadro da imagem seguir o FORMATO REAL da foto, sem cortar:
 *  - em pé: ocupa 100% da largura e cabe na tela (se for mais alta que a tela,
 *    o quadro para na altura da tela e a foto aparece inteira, com fundo)
 *  - deitada: no formato dela, como em rede social (panorâmica muito larga
 *    para em 3:1, também sem cortar)
 *
 * Uso: <div class="post-media"><img appProporcao [src]="..."></div>
 * (o "quadro" é o elemento pai da imagem)
 */
@Directive({
    selector: 'img[appProporcao]',
    standalone: false
})
export class ProporcaoDirective {
  /** Limites (largura ÷ altura). */
  @Input() minProporcao = 4 / 5;
  @Input() maxProporcao = 1.91;

  constructor(private el: ElementRef<HTMLImageElement>) { }

  @HostListener('load')
  carregou(): void {
    const img = this.el.nativeElement;
    const quadro = img.parentElement;
    if (!quadro || !img.naturalWidth || !img.naturalHeight) return;
    const real = img.naturalWidth / img.naturalHeight;
    const largura = quadro.clientWidth || 400;
    const alturaMax = Math.max(320, window.innerHeight - 190);   // cabe na tela (tira cabeçalho e barra)
    const r = real < 1 ? Math.max(real, largura / alturaMax) : Math.min(real, 3);
    quadro.style.aspectRatio = String(r);
    img.style.objectFit = Math.abs(r - real) > 0.01 ? 'contain' : 'cover';   // nunca corta
  }
}
