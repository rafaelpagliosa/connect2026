import { Injectable } from '@angular/core';

import { BackendService } from './backend.service';
import { SessaoService } from './sessao.service';
import { SupabaseService } from './supabase.service';
import { Conta, Evento, situacaoEvento } from './modelos';

export type TipoAvisoSeguindo = 'aovivo' | 'hoje' | 'amanha' | 'novo';

export interface AvisoSeguindo {
  /** muda quando o evento muda de situação (novo → amanhã → hoje → ao vivo): vira aviso novo */
  id: string;
  tipo: TipoAvisoSeguindo;
  evento: Evento;
  conta: Conta;
  /** pra ordenar (mais recente/importante primeiro) */
  peso: number;
}

/** "Novo" = evento criado nos últimos 14 dias. */
const JANELA_NOVO = 14 * 24 * 60 * 60 * 1000;

function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Avisos dos shows de quem a pessoa segue (conta do público):
 * ao vivo agora, é hoje, é amanhã e evento novo marcado.
 * Calculado na hora a partir dos eventos (sem tabela nova). O que já foi
 * visto fica guardado no aparelho, por conta.
 */
@Injectable({ providedIn: 'root' })
export class AvisosSeguindoService {

  constructor(private backend: BackendService, private supabase: SupabaseService, private sessao: SessaoService) { }

  /** Conta do PÚBLICO logada (e-mail e senha), sem ser organizador. */
  get contaPublica(): boolean {
    return this.supabase.temConta && !this.sessao.conta;
  }

  avisos(): AvisoSeguindo[] {
    if (!this.contaPublica) return [];
    const sigo = new Set(this.backend.contasQueSigo());
    if (!sigo.size) return [];
    const agora = new Date();
    const hoje = iso(agora);
    const amanha = iso(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + 1));

    const lista: AvisoSeguindo[] = [];
    for (const e of this.backend.eventosTodos()) {
      if (e.encerradoEm) continue;
      const quem = sigo.has(e.donoId) ? e.donoId : e.parceiros.find(p => sigo.has(p));
      const conta = this.backend.conta(quem);
      if (!conta) continue;
      const s = situacaoEvento(e);
      if (s !== 'aberto' && s !== 'antes') continue;

      let tipo: TipoAvisoSeguindo | null = null;
      if (e.aoVivo && s === 'aberto') tipo = 'aovivo';
      else if (e.data === hoje) tipo = 'hoje';
      else if (e.data === amanha) tipo = 'amanha';
      else if (Date.now() - e.criadoEm < JANELA_NOVO) tipo = 'novo';
      if (!tipo) continue;

      const base = { aovivo: 4e13, hoje: 3e13, amanha: 2e13, novo: 0 }[tipo];
      lista.push({ id: `${tipo}:${e.codigo}`, tipo, evento: e, conta, peso: base + e.criadoEm });
    }
    return lista.sort((a, b) => b.peso - a.peso);
  }

  // ------------------------------------------------------------ vistos
  private get chave(): string {
    return 'cf-avisos-seguindo:' + (this.supabase.usuarioId || '');
  }

  private vistos(): Set<string> {
    try { return new Set(JSON.parse(localStorage.getItem(this.chave) || '[]')); } catch { return new Set(); }
  }

  visto(a: AvisoSeguindo): boolean {
    return this.vistos().has(a.id);
  }

  naoVistos(): number {
    const v = this.vistos();
    return this.avisos().filter(a => !v.has(a.id)).length;
  }

  marcarTodosVistos(): void {
    // guarda só os que ainda existem (não cresce pra sempre)
    const ids = this.avisos().map(a => a.id);
    try { localStorage.setItem(this.chave, JSON.stringify(ids)); } catch { /* cheio */ }
  }
}
