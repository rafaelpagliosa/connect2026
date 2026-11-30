import { Injectable } from '@angular/core';
import { Location } from '@angular/common';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';
import { filter } from 'rxjs/operators';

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

  constructor(private router: Router, private location: Location) {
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
  aba(destino: string, principal: string): void {
    const atual = this.semQuery(this.router.url);
    if (atual === this.semQuery(destino)) return;
    if (this.semQuery(destino) === this.semQuery(principal)) {
      this.voltar(principal); // ir pra principal = voltar
    } else if (atual === this.semQuery(principal)) {
      this.router.navigateByUrl(destino); // da principal pra uma aba: empilha 1
    } else {
      this.router.navigateByUrl(destino, { replaceUrl: true }); // aba → aba: troca no lugar
    }
  }

  /** Vai pra uma tela "de passagem" sem deixar a atual no histórico (ex.: depois do login). */
  trocar(destino: string, queryParams?: Record<string, any>): void {
    if (queryParams) this.router.navigate([destino], { queryParams, replaceUrl: true });
    else this.router.navigateByUrl(destino, { replaceUrl: true });
  }
}
