import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

/**
 * Aviso de envio (no lugar do snackbar): um cartão no topo com ícone/miniatura,
 * barra andando ("Enviando…") e depois o check ("Enviado!").
 *
 *   envio.enviado('Tema enviado!', { sub: 'Agora é torcer', icone: 'bulb' });
 *   const e = envio.enviando('Publicando…', { img }); …; e.ok('Publicado!');
 */
export interface EstadoEnvio {
  id: number;
  titulo: string;
  sub?: string;
  icone?: string;
  img?: string;
  fase: 'enviando' | 'ok' | 'erro';
}

export interface OpcoesEnvio {
  sub?: string;
  icone?: string;
  img?: string;
}

@Injectable({ providedIn: 'root' })
export class EnvioService {
  readonly estado$ = new BehaviorSubject<EstadoEnvio | undefined>(undefined);
  private seq = 0;
  private timer?: any;

  /** Começa um envio: barra andando até chamar ok() ou erro(). */
  enviando(titulo: string, o: OpcoesEnvio = {}) {
    const id = ++this.seq;
    const inicio = Date.now();
    clearTimeout(this.timer);
    this.estado$.next({ id, titulo, ...o, fase: 'enviando' });
    const fechar = (ms: number) => this.timer = setTimeout(() => { if (this.estado$.value?.id === id) this.estado$.next(undefined); }, ms);
    return {
      ok: (t?: string, sub?: string) => {
        // a barra anda pelo menos um pouquinho (senão parece que nada aconteceu)
        setTimeout(() => {
          if (this.estado$.value?.id !== id) return;
          this.estado$.next({ ...this.estado$.value!, titulo: t || this.estado$.value!.titulo, sub: sub ?? this.estado$.value!.sub, fase: 'ok' });
          fechar(2200);
        }, Math.max(0, 650 - (Date.now() - inicio)));
      },
      erro: (t: string) => {
        if (this.estado$.value?.id !== id) return;
        this.estado$.next({ ...this.estado$.value!, titulo: t, sub: undefined, fase: 'erro' });
        fechar(3200);
      },
    };
  }

  /** Envio que já terminou na hora (otimista): mostra a barra rapidinho e o check. */
  enviado(titulo: string, o: OpcoesEnvio = {}): void {
    const tit = o.sub ? titulo : titulo;
    this.enviando('Enviando…', o).ok(tit, o.sub);
  }

  fechar(): void {
    this.estado$.next(undefined);
  }
}
