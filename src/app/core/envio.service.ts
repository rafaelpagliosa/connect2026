import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

/**
 * Cartão de aviso do app (no lugar do snackbar), sempre embaixo da tela:
 *  - envio: ícone/miniatura, barra andando ("Enviando…") e depois o check ("Enviado!");
 *  - aviso: os avisos comuns (sucesso / erro / atenção) no mesmo cartão.
 *
 *   envio.enviado('Tema enviado!', { sub: 'Agora é torcer', icone: 'bulb' });
 *   const e = envio.enviando('Publicando…', { img }); …; e.ok('Publicado!');
 *   envio.aviso('Link copiado!');                      // (o ToastController do app cai aqui)
 */
export type TipoAviso = 'sucesso' | 'erro' | 'aviso';

export interface EstadoEnvio {
  id: number;
  titulo: string;
  sub?: string;
  icone?: string;
  img?: string;
  fase: 'enviando' | 'ok' | 'erro' | 'aviso';
  /** Aviso simples (sem o check do lado: o ícone já diz). */
  simples?: boolean;
  /** Botão de ação (ex.: "Desfazer"). */
  acao?: { texto: string; fazer: () => void };
}

export interface OpcoesEnvio {
  sub?: string;
  icone?: string;
  img?: string;
}

const ICONE_AVISO: Record<TipoAviso, string> = {
  sucesso: 'checkmark-circle',
  erro: 'alert-circle',
  aviso: 'information-circle',
};

@Injectable({ providedIn: 'root' })
export class EnvioService {
  readonly estado$ = new BehaviorSubject<EstadoEnvio | undefined>(undefined);
  private seq = 0;
  private timer?: any;

  private fecharEm(id: number, ms: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { if (this.estado$.value?.id === id) this.estado$.next(undefined); }, ms);
  }

  /** Começa um envio: barra andando até chamar ok() ou erro(). */
  enviando(titulo: string, o: OpcoesEnvio = {}) {
    const id = ++this.seq;
    const inicio = Date.now();
    clearTimeout(this.timer);
    this.estado$.next({ id, titulo, ...o, fase: 'enviando' });
    return {
      ok: (t?: string, sub?: string) => {
        // a barra anda pelo menos um pouquinho (senão parece que nada aconteceu)
        setTimeout(() => {
          if (this.estado$.value?.id !== id) return;
          this.estado$.next({ ...this.estado$.value!, titulo: t || this.estado$.value!.titulo, sub: sub ?? this.estado$.value!.sub, fase: 'ok' });
          this.fecharEm(id, 2200);
        }, Math.max(0, 650 - (Date.now() - inicio)));
      },
      erro: (t: string) => {
        if (this.estado$.value?.id !== id) return;
        this.estado$.next({ ...this.estado$.value!, titulo: t, sub: undefined, fase: 'erro' });
        this.fecharEm(id, 3200);
      },
    };
  }

  /** Envio que já terminou na hora (otimista): mostra a barra rapidinho e o check. */
  enviado(titulo: string, o: OpcoesEnvio = {}): void {
    this.enviando('Enviando…', o).ok(titulo, o.sub);
  }

  /** Aviso comum (sucesso, erro ou atenção) no mesmo cartão. */
  aviso(titulo: string, tipo: TipoAviso = 'sucesso', o: { duracao?: number; acao?: EstadoEnvio['acao'] } = {}): void {
    const id = ++this.seq;
    this.estado$.next({
      id, titulo, icone: ICONE_AVISO[tipo], simples: true, acao: o.acao,
      fase: tipo === 'erro' ? 'erro' : tipo === 'aviso' ? 'aviso' : 'ok',
    });
    this.fecharEm(id, o.duracao ?? (tipo === 'erro' ? 3800 : 2600));
  }

  fechar(): void {
    clearTimeout(this.timer);
    this.estado$.next(undefined);
  }
}
