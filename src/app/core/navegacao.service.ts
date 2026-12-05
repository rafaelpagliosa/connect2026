import { Injectable } from '@angular/core';
import { Location } from '@angular/common';
import { NavigationCancel, NavigationEnd, NavigationError, NavigationStart, Router } from '@angular/router';
import { filter, take } from 'rxjs/operators';
import { NavController } from '@ionic/angular';

/**
 * Navegação com cara de app (o "voltar" do celular não fica andando no histórico):
 *
 *  - abas (barra de baixo): trocar de aba NÃO empilha; o voltar de qualquer aba
 *    leva pra aba principal (Home do evento / Meus eventos).
 *  - setas de voltar do app: se a tela anterior é o destino, volta DE VERDADE
 *    (history.back); senão troca a tela atual pelo destino (sem empilhar).
 *
 * Pra isso guarda uma cópia da pilha de telas do app.
 */
@Injectable({ providedIn: 'root' })
export class NavegacaoService {

  private pilha: string[] = [];
  private gatilho: 'imperative' | 'popstate' | 'hashchange' = 'imperative';
  private substituindo = false;

  constructor(private router: Router, private location: Location, private navCtrl: NavController) {
    this.router.events.pipe(filter(e => e instanceof NavigationStart)).subscribe(e => {
      const n = e as NavigationStart;
      this.gatilho = n.navigationTrigger || 'imperative';
      this.substituindo = !!this.router.getCurrentNavigation()?.extras.replaceUrl;
    });
    this.router.events.pipe(filter(e => e instanceof NavigationEnd)).subscribe(e => {
      const url = (e as NavigationEnd).urlAfterRedirects;
      if (this.gatilho === 'popstate') {
        // voltou (ou avançou) pelo navegador: tira da pilha até achar a tela
        const i = this.pilha.lastIndexOf(url);
        if (i >= 0) this.pilha = this.pilha.slice(0, i + 1);
        else this.pilha.push(url);
      } else if (this.substituindo && this.pilha.length) {
        this.pilha[this.pilha.length - 1] = url;
      } else if (this.pilha[this.pilha.length - 1] !== url) {
        this.pilha.push(url);
      }
    });
  }

  private semQuery(url: string): string {
    return url.split('?')[0].split('#')[0];
  }

  /** Tela anterior do app (se houver). */
  private get anterior(): string | undefined {
    return this.pilha[this.pilha.length - 2];
  }

  /** Seta de voltar: volta de verdade se a anterior é o destino; senão troca sem empilhar. */
  voltar(destino: string): void {
    const ant = this.anterior;
    if (ant && this.semQuery(ant) === this.semQuery(destino)) this.location.back();
    else this.router.navigateByUrl(destino, { replaceUrl: true });
  }

  /**
   * Toque numa aba da barra de baixo.
   * `principal` = a aba "raiz" (Home do evento / Meus eventos).
   */
  aba(destino: string, principal: string, deslize?: 1 | -1): void {
    const atual = this.semQuery(this.router.url);
    if (atual === this.semQuery(destino)) return;
    const ir = () => {
      if (this.semQuery(destino) === this.semQuery(principal)) {
        this.voltar(principal); // ir pra principal = voltar
      } else if (atual === this.semQuery(principal)) {
        this.router.navigateByUrl(destino); // da principal pra uma aba: empilha 1
      } else {
        this.router.navigateByUrl(destino, { replaceUrl: true }); // aba → aba: troca no lugar
      }
    };
    // veio do arrasto do dedo: a tela atual apaga indo pro lado e a próxima aparece
    if (deslize) this.trocarEsmaecendo(deslize, ir);
    else ir();
  }

  private trocando = false;

  /** Conteúdo (o meio que rola) da tela que está aberta. */
  mainVisivel(): HTMLElement | null {
    const paginas = document.querySelectorAll('ion-router-outlet > .ion-page:not(.ion-page-hidden)');
    for (let i = paginas.length - 1; i >= 0; i--) {
      const m = paginas[i].querySelector<HTMLElement>('.cf-page > main');
      if (m && m.getBoundingClientRect().height > 0) return m;
    }
    return null;
  }

  /**
   * Troca esmaecendo: sai (já do ponto onde o dedo deixou), troca sem a animação do Ionic
   * e a nova entra do lado do gesto. Cabeçalho e barra de baixo ficam parados.
   */
  private async trocarEsmaecendo(lado: 1 | -1, ir: () => void): Promise<void> {
    if (this.trocando) return;
    const semEfeito = document.body.classList.contains('cf-sem-animacao');
    this.navCtrl.setDirection(lado === 1 ? 'forward' : 'back', false);
    const velho = semEfeito ? null : this.mainVisivel();
    if (!velho) { ir(); return; }
    this.trocando = true;
    try {
      const cs = getComputedStyle(velho);
      const sai = velho.animate(
        [{ transform: cs.transform === 'none' ? 'translateX(0)' : cs.transform, opacity: cs.opacity },
         { transform: `translateX(${-lado * 70}px)`, opacity: 0 }],
        { duration: 120, easing: 'ease-in', fill: 'forwards' });
      await sai.finished.catch(() => undefined);
      document.body.classList.add('cf-trocando');
      velho.style.transform = '';
      velho.style.opacity = '';
      velho.style.transition = '';
      const fim = new Promise<void>(res => {
        const s = this.router.events.pipe(
          filter(e => e instanceof NavigationEnd || e instanceof NavigationCancel || e instanceof NavigationError), take(1)).subscribe(() => res());
        setTimeout(() => { s.unsubscribe(); res(); }, 1500);
      });
      ir();
      await fim;
      // espera o Ionic mostrar a nova tela (pode levar uns quadros se ela é criada agora)
      let novo: HTMLElement | null = null;
      for (let i = 0; i < 40; i++) {
        await new Promise(r => requestAnimationFrame(r));
        novo = this.mainVisivel();
        if (novo && novo !== velho) break;
      }
      sai.cancel();
      document.body.classList.remove('cf-trocando');
      if (novo && novo !== velho) {
        novo.animate(
          [{ transform: `translateX(${lado * 50}px)`, opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }],
          { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' });
      }
    } finally {
      document.body.classList.remove('cf-trocando');
      this.trocando = false;
    }
  }

  /** Vai pra uma tela "de passagem" sem deixar a atual no histórico (ex.: depois do login). */
  trocar(destino: string, queryParams?: Record<string, any>): void {
    if (queryParams) this.router.navigate([destino], { queryParams, replaceUrl: true });
    else this.router.navigateByUrl(destino, { replaceUrl: true });
  }
}
