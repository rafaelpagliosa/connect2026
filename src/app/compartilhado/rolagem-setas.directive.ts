import { AfterViewInit, Directive, ElementRef, HostListener, NgZone, OnDestroy, Renderer2 } from '@angular/core';

/**
 * Setinhas ◀ ▶ pra fileiras que rolam de lado (abas, stories, capas…).
 *
 * No celular a pessoa arrasta com o dedo; no PC o mouse não arrasta, então:
 *  - aparecem setas nas pontas (só no PC e só quando tem mais coisa daquele lado)
 *  - a rodinha do mouse também rola a fileira
 *
 * Uso: <nav class="org-tabs" appSetas> … </nav>
 * (o estilo das setas fica em theme/variables.scss → .cf-seta)
 */
@Directive({
    selector: '[appSetas]',
    standalone: false
})
export class RolagemSetasDirective implements AfterViewInit, OnDestroy {

  private esq!: HTMLButtonElement;
  private dir!: HTMLButtonElement;
  private observador?: ResizeObserver;
  private mutacoes?: MutationObserver;

  constructor(private el: ElementRef<HTMLElement>, private r: Renderer2, private zone: NgZone) { }

  ngAfterViewInit(): void {
    const trilho = this.el.nativeElement;
    this.r.addClass(trilho, 'cf-com-setas');
    this.esq = this.criarSeta('esq', 'chevron-back', 'Rolar para a esquerda');
    this.dir = this.criarSeta('dir', 'chevron-forward', 'Rolar para a direita');
    // a da esquerda fica no começo e a da direita no fim (ficam "grudadas" nas pontas via CSS sticky)
    trilho.insertBefore(this.esq, trilho.firstChild);
    trilho.appendChild(this.dir);

    this.zone.runOutsideAngular(() => {
      trilho.addEventListener('scroll', this.atualizar, { passive: true });
      this.observador = new ResizeObserver(this.atualizar);
      this.observador.observe(trilho);
      // itens entrando/saindo (ngFor) mudam o tamanho
      this.mutacoes = new MutationObserver(() => {
        // garante as setas nas pontas mesmo com itens novos
        if (trilho.firstChild !== this.esq) trilho.insertBefore(this.esq, trilho.firstChild);
        if (trilho.lastChild !== this.dir) trilho.appendChild(this.dir);
        this.atualizar();
      });
      this.mutacoes.observe(trilho, { childList: true });
    });
    setTimeout(this.atualizar, 300);
  }

  ngOnDestroy(): void {
    this.el.nativeElement.removeEventListener('scroll', this.atualizar);
    this.observador?.disconnect();
    this.mutacoes?.disconnect();
  }

  /** Rodinha do mouse (vertical) rola a fileira de lado. */
  @HostListener('wheel', ['$event'])
  rodinha(ev: WheelEvent): void {
    const t = this.el.nativeElement;
    if (ev.shiftKey || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) return; // já é rolagem lateral
    const max = t.scrollWidth - t.clientWidth;
    if (max <= 0) return;
    const podeIr = ev.deltaY > 0 ? t.scrollLeft < max - 1 : t.scrollLeft > 0;
    if (!podeIr) return; // no fim da fileira, deixa a página rolar normal
    ev.preventDefault();
    t.scrollLeft += ev.deltaY;
  }

  private criarSeta(lado: 'esq' | 'dir', icone: string, rotulo: string): HTMLButtonElement {
    const b = this.r.createElement('button') as HTMLButtonElement;
    b.type = 'button';
    b.className = `cf-seta cf-seta--${lado}`;
    b.setAttribute('aria-label', rotulo);
    b.tabIndex = -1; // pelo teclado já dá pra andar pelos itens
    b.innerHTML = `<ion-icon name="${icone}"></ion-icon>`;
    b.addEventListener('click', ev => {
      ev.stopPropagation();
      const t = this.el.nativeElement;
      t.scrollBy({ left: (lado === 'esq' ? -1 : 1) * t.clientWidth * 0.7, behavior: 'smooth' });
    });
    return b;
  }

  private atualizar = (): void => {
    const t = this.el.nativeElement;
    const max = t.scrollWidth - t.clientWidth;
    this.esq?.classList.toggle('visivel', t.scrollLeft > 2);
    this.dir?.classList.toggle('visivel', max > 2 && t.scrollLeft < max - 2);
  };
}
