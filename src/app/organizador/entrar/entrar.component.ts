import { Component } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';

import { BackendService } from '../../core/backend.service';
import { Papel } from '../../core/modelos';
import { SessaoService } from '../../core/sessao.service';
import { SupabaseService } from '../../core/supabase.service';

type Campo = 'nome' | 'handle' | 'email' | 'senha' | 'aceite';

/** Login e cadastro de quem organiza (artista, palestrante, comediante) ou apoia (parceiro). */
@Component({
    selector: 'app-entrar',
    templateUrl: './entrar.component.html',
    styleUrls: ['./entrar.component.scss'],
    standalone: false
})
export class EntrarComponent {

  constructor(
    private backend: BackendService,
    private sessao: SessaoService,
    private router: Router,
    private route: ActivatedRoute,
    private supabase: SupabaseService
  ) {
    const modo = this.route.snapshot.queryParamMap.get('modo');
    if (modo === 'cadastro' || modo === 'esqueci') this.modo = modo;
  }

  readonly papeis: { id: Papel; icone: string; nome: string; desc: string; rotuloNome: string; exemploNome: string }[] = [
    { id: 'artista', icone: 'musical-notes-outline', nome: 'Artista', desc: 'Shows: pedidos de música, recados e presentes',
      rotuloNome: 'Nome artístico', exemploNome: 'Ex.: DJ Marina' },
    { id: 'palestrante', icone: 'mic-outline', nome: 'Palestrante', desc: 'Palestras: chat ao vivo, enquetes e sorteios',
      rotuloNome: 'Seu nome', exemploNome: 'Ex.: Ana Souza' },
    { id: 'comediante', icone: 'happy-outline', nome: 'Comediante', desc: 'Stand-up: reações e temas da plateia',
      rotuloNome: 'Nome artístico', exemploNome: 'Ex.: Léo Risada' },
    { id: 'parceiro', icone: 'storefront-outline', nome: 'Parceiro', desc: 'Bar ou patrocinador: publica promoções nos eventos',
      rotuloNome: 'Nome do estabelecimento', exemploNome: 'Ex.: Bar do Zé' },
  ];

  modo: 'entrar' | 'cadastro' | 'esqueci' = 'entrar';
  /** E-mail de recuperação já enviado (mostra a confirmação). */
  enviado = false;
  nome = '';
  handle = '';
  email = '';
  senha = '';
  papel: Papel = 'artista';
  aceite = false;
  verSenha = false;

  /** O @ acompanha o nome até a pessoa editar ele na mão. */
  private handleEditado = false;

  erro = '';
  erros: Partial<Record<Campo, string>> = {};
  carregando = false;

  get papelAtual() {
    return this.papeis.find(p => p.id === this.papel)!;
  }

  trocarModo(m: 'entrar' | 'cadastro' | 'esqueci'): void {
    if (m === this.modo) return;
    // entre Entrar e Criar conta os campos começam limpos
    // (pro "Esqueci a senha" e de volta, o e-mail digitado continua)
    const manterEmail = m === 'esqueci' || this.modo === 'esqueci';
    if (!manterEmail) this.email = '';
    this.senha = '';
    this.nome = '';
    this.handle = '';
    this.handleEditado = false;
    this.aceite = false;
    this.modo = m;
    this.enviado = false;
    this.erro = '';
    this.erros = {};
    this.verSenha = false;
  }

  // ------------------------------------------------------------- @ handle
  private paraHandle(txt: string): string {
    return txt.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9._]/g, '').slice(0, 30);
  }

  mudouNome(): void {
    if (!this.handleEditado) this.handle = this.paraHandle(this.nome);
    delete this.erros.nome;
  }

  mudouHandle(): void {
    this.handleEditado = true;
    this.handle = this.paraHandle(this.handle);
    delete this.erros.handle;
  }

  // ---------------------------------------------------------------- senha
  /** 0 = vazia, 1 = curta demais, 2 = ok, 3 = boa, 4 = forte */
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

  // ---------------------------------------------------------------- ações
  private emailValido(e: string): boolean {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.trim());
  }

  async entrar(): Promise<void> {
    if (this.carregando) return;
    this.erro = '';
    this.erros = {};
    if (!this.emailValido(this.email)) this.erros.email = 'Digite um e-mail válido.';
    if (!this.senha) this.erros.senha = 'Digite sua senha.';
    if (Object.keys(this.erros).length) return;

    this.carregando = true;
    try {
      const conta = await this.backend.entrarConta(this.email, this.senha);
      this.sessao.entrar(conta);
      this.router.navigateByUrl('/conta/dashboard', { replaceUrl: true }); // o login não fica no histórico
    } catch (e: any) {
      this.erro = e.message;
    } finally {
      this.carregando = false;
    }
  }

  /** "Esqueci minha senha": manda o link pro e-mail. */
  async enviarRecuperacao(): Promise<void> {
    if (this.carregando) return;
    this.erro = '';
    this.erros = {};
    if (!this.emailValido(this.email)) {
      this.erros.email = 'Digite o e-mail da sua conta.';
      return;
    }
    this.carregando = true;
    try {
      await this.supabase.enviarRecuperacao(this.email);
      this.enviado = true;
    } catch (e: any) {
      this.erro = e.message;
    } finally {
      this.carregando = false;
    }
  }

  async cadastrar(): Promise<void> {
    if (this.carregando) return;
    this.erro = '';
    this.erros = {};
    if (this.nome.trim().length < 2) this.erros.nome = 'Digite o nome que vai aparecer no seu perfil.';
    if (this.handle.length < 3) this.erros.handle = 'O @ precisa de pelo menos 3 letras ou números.';
    if (!this.emailValido(this.email)) this.erros.email = 'Digite um e-mail válido.';
    if (this.senha.length < 8) this.erros.senha = 'A senha precisa de pelo menos 8 caracteres.';
    if (!this.aceite) this.erros.aceite = 'Para criar a conta, aceite os termos.';
    if (Object.keys(this.erros).length) return;

    this.carregando = true;
    try {
      const conta = await this.backend.cadastrarConta({
        nome: this.nome, email: this.email, senha: this.senha, papel: this.papel, handle: this.handle,
      });
      this.sessao.entrar(conta);
      this.router.navigateByUrl('/conta/dashboard', { replaceUrl: true }); // o login não fica no histórico
    } catch (e: any) {
      this.erro = e.message;
    } finally {
      this.carregando = false;
    }
  }
}
