import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';

import { BackendService } from './backend.service';
import { Conta, novoId } from './modelos';
import { SupabaseService } from './supabase.service';

/**
 * Quem está usando ESTA aba:
 *  - pessoaId: o participante (público), um por aparelho.
 *  - conta: a conta logada de artista/palestrante/comediante/parceiro
 *    (sessionStorage, então cada aba pode estar logada numa conta).
 */
@Injectable({ providedIn: 'root' })
export class SessaoService {

  readonly contaMudou = new Subject<void>();

  constructor(private backend: BackendService, private supabase: SupabaseService) { }

  // ---------------------------------------------------------------- pessoa
  get pessoaId(): string {
    // no Supabase a pessoa é o usuário logado (bate com auth.uid() nas regras do banco)
    if (this.supabase.conectado && this.supabase.usuarioId) return this.supabase.usuarioId;
    try {
      let id = localStorage.getItem('cf-pessoa');
      if (!id) {
        id = 'p-' + novoId();
        localStorage.setItem('cf-pessoa', id);
      }
      return id;
    } catch {
      return 'p-anonimo';
    }
  }

  // ----------------------------------------------------------------- conta
  get contaId(): string | null {
    if (this.backend.contasNoSupabase) return this.supabase.contaId;
    try { return sessionStorage.getItem('cf-conta'); } catch { return null; }
  }

  get conta(): Conta | undefined {
    return this.backend.conta(this.contaId);
  }

  entrar(conta: Conta): void {
    this.backend.limparCacheCadastro();
    try { sessionStorage.setItem('cf-conta', conta.id); } catch { }
    this.contaMudou.next();
  }

  async sair(): Promise<void> {
    this.backend.limparCacheCadastro();
    try { sessionStorage.removeItem('cf-conta'); } catch { }
    if (this.backend.contasNoSupabase) await this.supabase.sairConta();
    this.contaMudou.next();
  }
}
