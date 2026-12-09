import { Component } from '@angular/core';
import { Router } from '@angular/router';

import { BackendService } from '../../core/backend.service';
import { SessaoService } from '../../core/sessao.service';
import { SupabaseService } from '../../core/supabase.service';

/** Tela que abre pelo link "redefinir senha" do e-mail. */
@Component({
    selector: 'app-nova-senha',
    templateUrl: './nova-senha.component.html',
    styleUrls: ['../entrar/entrar.component.scss'],
    standalone: false
})
export class NovaSenhaComponent {

  constructor(
    private supabase: SupabaseService,
    private backend: BackendService,
    private sessao: SessaoService,
    private router: Router
  ) { }

  senha = '';
  confirmar = '';
  verSenha = false;
  erro = '';
  erros: { senha?: string; confirmar?: string } = {};
  carregando = false;

  /** Chegou aqui pelo link do e-mail (sessão de recuperação válida)? */
  get linkValido(): boolean {
    return this.supabase.recuperandoSenha && !!this.supabase.contaId;
  }

  /** Mensagem quando o link veio vencido/inválido (ou a pessoa abriu a tela direto). */
  get erroLink(): string {
    return this.supabase.erroLinkSenha || 'Para criar uma senha nova, abra o link que enviamos para o seu e-mail.';
  }

  get forcaSenha(): number {
    const s = this.senha;
    if (!s) return 0;
    if (s.length < 8) return 1;
    let pontos = 2;
    if (s.length >= 8 && /[a-zA-Z]/.test(s) && /\d/.test(s)) pontos = 3;
    if (s.length >= 10 && /[a-z]/.test(s) && /[A-Z]/.test(s) && /\d/.test(s) && /[^a-zA-Z0-9]/.test(s)) pontos = 4;
    return pontos;
  }

  get textoForca(): string {
    return ['', 'Curta demais (mínimo 8)', 'Aceitável', 'Boa', 'Forte'][this.forcaSenha];
  }

  async salvar(): Promise<void> {
    if (this.carregando) return;
    this.erro = '';
    this.erros = {};
    if (this.senha.length < 8) this.erros.senha = 'A senha precisa de pelo menos 8 caracteres.';
    else if (this.confirmar !== this.senha) this.erros.confirmar = 'As senhas não são iguais.';
    if (Object.keys(this.erros).length) return;

    this.carregando = true;
    try {
      await this.supabase.trocarSenha(this.senha);
      await this.backend.carregarContasEventos();
      const conta = this.backend.conta(this.supabase.contaId);
      if (conta) this.sessao.entrar(conta);
      this.router.navigateByUrl('/conta/dashboard', { replaceUrl: true });
    } catch (e: any) {
      this.erro = e.message;
    } finally {
      this.carregando = false;
    }
  }
}
