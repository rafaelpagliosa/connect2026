import { Injectable, NgZone } from '@angular/core';
import { RealtimeChannel } from '@supabase/supabase-js';
import { BehaviorSubject, Observable } from 'rxjs';

import { SupabaseService } from './supabase.service';

interface Sala {
  canal: RealtimeChannel;
  online$: BehaviorSubject<number>;
  /** quem está online (id de cada pessoa) */
  ids$: BehaviorSubject<Set<string>>;
  /** quantas telas do público estão "presentes" (o Ionic mantém várias vivas) */
  presentes: number;
  /** quantos estão olhando o contador (painel, telão, home) */
  olhando: number;
  rastreando: boolean;
  nome: string;
}

/**
 * Pessoas ONLINE agora em cada evento (Presence do Supabase Realtime):
 * conta quem está com o evento aberto neste momento — não quem entrou um dia.
 *
 *  - telas do público chamam `entrar(codigo, nome)` / `sair(codigo)` → contam como online
 *  - painel/telão/home chamam `online$(codigo)` → só olham o número
 */
@Injectable({ providedIn: 'root' })
export class PresencaService {

  private salas = new Map<string, Sala>();

  constructor(private supabase: SupabaseService, private zone: NgZone) { }

  private sala(codigo: string): Sala | undefined {
    if (!this.supabase.conectado || !codigo) return undefined;
    let s = this.salas.get(codigo);
    if (s) return s;
    const chave = this.supabase.usuarioId || 'anon-' + Math.random().toString(36).slice(2);
    const canal = this.supabase.cliente.channel('online-' + codigo, { config: { presence: { key: chave } } });
    s = { canal, online$: new BehaviorSubject<number>(0), ids$: new BehaviorSubject<Set<string>>(new Set()), presentes: 0, olhando: 0, rastreando: false, nome: '' };
    const sala = s;
    canal.on('presence', { event: 'sync' }, () => {
      // cada chave = uma pessoa (mesmo com o app aberto em 2 abas)
      const ids = Object.keys(canal.presenceState());
      this.zone.run(() => {
        sala.online$.next(ids.length);
        sala.ids$.next(new Set(ids));
      });
    }).subscribe(status => {
      if (status === 'SUBSCRIBED' && sala.presentes > 0 && !sala.rastreando) this.rastrear(sala);
    });
    this.salas.set(codigo, s);
    return s;
  }

  private rastrear(s: Sala): void {
    s.rastreando = true;
    s.canal.track({ nome: s.nome, desde: new Date().toISOString() }).catch(() => s.rastreando = false);
  }

  /** Esta tela do público está aberta no evento (conta como online). */
  entrar(codigo: string, nome = ''): void {
    const s = this.sala(codigo);
    if (!s) return;
    s.presentes++;
    s.nome = nome || s.nome;
    if (!s.rastreando && (s.canal as any).state === 'joined') this.rastrear(s);
  }

  /** A tela do público saiu (quando a última sai, deixa de contar). */
  sair(codigo: string): void {
    const s = this.salas.get(codigo);
    if (!s) return;
    s.presentes = Math.max(0, s.presentes - 1);
    if (s.presentes === 0 && s.rastreando) {
      s.rastreando = false;
      s.canal.untrack().catch(() => { });
    }
    this.limpar(codigo, s);
  }

  /** Número de pessoas online agora (atualiza sozinho). */
  online$(codigo: string): Observable<number> {
    const s = this.sala(codigo);
    if (!s) return new BehaviorSubject(0);
    return new Observable<number>(obs => {
      s.olhando++;
      const sub = s.online$.subscribe(obs);
      return () => {
        sub.unsubscribe();
        s.olhando = Math.max(0, s.olhando - 1);
        this.limpar(codigo, s);
      };
    });
  }

  /** Essa pessoa está com o evento aberto agora? (bolinha verde no avatar) */
  estaOnline$(codigo: string, pessoaId: string): Observable<boolean> {
    const s = this.sala(codigo);
    if (!s || !pessoaId) return new BehaviorSubject(false);
    return new Observable<boolean>(obs => {
      s.olhando++;
      const sub = s.ids$.subscribe(ids => obs.next(ids.has(pessoaId)));
      return () => {
        sub.unsubscribe();
        s.olhando = Math.max(0, s.olhando - 1);
        this.limpar(codigo, s);
      };
    });
  }

  /** Ninguém usando mais a sala: fecha o canal. */
  private limpar(codigo: string, s: Sala): void {
    if (s.presentes === 0 && s.olhando === 0) {
      this.supabase.cliente.removeChannel(s.canal);
      this.salas.delete(codigo);
    }
  }
}
