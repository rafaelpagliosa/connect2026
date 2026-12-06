import { Component, OnDestroy, OnInit } from '@angular/core';
import { ToastController } from '@ionic/angular';
import { Subscription } from 'rxjs';

import { BackendService } from '../backend.service';
import { SupabaseService } from '../supabase.service';
import { paraHandle } from '../modelos';

/**
 * Gaveta "Crie sua conta para participar" (fica no app inteiro).
 * Abre quando alguém que entrou só com nome e idade tenta interagir.
 *  - Criar conta: e-mail + senha, em cima da sessão atual (nada se perde)
 *  - Entrar: conta que já existe (as participações deste aparelho vão junto)
 * A sessão fica salva no aparelho: a pessoa continua logada em todos os eventos.
 */
@Component({
    selector: 'app-conta-publico',
    templateUrl: './conta-publico.component.html',
    styleUrls: ['./conta-publico.component.scss'],
    standalone: false
})
export class ContaPublicoComponent implements OnInit, OnDestroy {

  constructor(
    private backend: BackendService,
    private supabase: SupabaseService,
    private toast: ToastController
  ) { }

  aberto = false;
  modo: 'criar' | 'entrar' = 'criar';
  email = '';
  handle = '';
  /** Aceite dos Termos e da Política (obrigatório pra criar a conta). */
  aceite = false;
  senha = '';
  verSenha = false;
  erro = '';
  enviando = false;

  private sub?: Subscription;

  ngOnInit(): void {
    this.sub = this.backend.pedirConta$.subscribe(modo => {
      if (this.aberto) return;
      this.modo = modo || 'criar';
      // sugere um @ a partir do nome usado no evento
      if (!this.handle) {
        const p = this.backend.ultimaParticipacao(this.supabase.usuarioId || '');
        this.handle = paraHandle(p?.nome || '');
      }
      this.erro = '';
      this.senha = '';
      this.aberto = true;
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  fechar(): void {
    this.aberto = false;
  }

  trocar(m: 'criar' | 'entrar'): void {
    this.modo = m;
    this.erro = '';
  }

  async enviar(): Promise<void> {
    if (this.enviando) return;
    this.erro = '';
    const email = this.email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { this.erro = 'Digite um e-mail válido.'; return; }
    if (this.senha.length < 8) { this.erro = 'A senha precisa de pelo menos 8 caracteres.'; return; }
    if (this.modo === 'criar') {
      this.handle = paraHandle(this.handle);
      if (this.handle.length < 3) { this.erro = 'Escolha um @ com pelo menos 3 letras ou números.'; return; }
      if (!this.aceite) { this.erro = 'Para criar a conta, aceite os Termos de uso e a Política de privacidade.'; return; }
    }

    this.enviando = true;
    try {
      if (this.modo === 'criar') {
        if (!await this.backend.handleDisponivel(this.handle)) {
          this.erro = `O @${this.handle} já está em uso. Escolha outro.`;
          return;
        }
        await this.supabase.criarContaPublico(email, this.senha);
        // a conta já nasce com o que a pessoa preencheu no evento
        const p = this.backend.ultimaParticipacao(this.supabase.usuarioId || '');
        if (p) {
          await this.backend.salvarPerfilSalvo({
            nome: p.nome, foto: p.foto, emoji: p.emoji, redes: p.redes, nascimento: p.nascimento, bio: p.bio,
            handle: this.handle, aceite: 'S', ...(p.semaforo ? { semaforo: p.semaforo } : {}),
          }).catch(() => { });
          // o @ vai pro participante do evento também
          this.backend.salvarParticipante({ ...p, handle: this.handle });
        } else {
          await this.backend.salvarPerfilSalvo({ handle: this.handle, aceite: 'S' }).catch(() => { });
        }
      } else {
        const antigo = await this.supabase.entrarPublico(email, this.senha);
        if (antigo && this.supabase.usuarioId) {
          this.backend.migrarParticipacoes(antigo, this.supabase.usuarioId);
          try { localStorage.setItem('cf-pessoa', this.supabase.usuarioId); } catch { }
        }
      }
      this.aberto = false;
      this.senha = '';
      (await this.toast.create({
        message: this.modo === 'criar' ? 'Conta criada! Agora é só participar.' : 'Pronto, você entrou na sua conta.',
        duration: 2400,
      })).present();
    } catch (e: any) {
      this.erro = e?.message || 'Não deu certo. Tenta de novo?';
    } finally {
      this.enviando = false;
    }
  }
}
