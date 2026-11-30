import { Injectable } from '@angular/core';
import { SupabaseClient, User, createClient } from '@supabase/supabase-js';

import { environment } from '../../environments/environment';

/** Chave onde o Supabase guarda a sessão (token) desta aba/aparelho. */
export const CHAVE_SESSAO_SUPABASE = 'cf-supabase-auth';

/**
 * Conexão com o Supabase.
 * - Faz login ANÔNIMO do público ao abrir o app (cada aparelho vira um usuário
 *   invisível, com token JWT renovado sozinho pela biblioteca).
 * - O id desse usuário vira o "pessoaId" do app, então tudo bate com as regras
 *   do banco (auth.uid()).
 * - Sem internet / Supabase fora: `conectado = false` e o app segue no simulado.
 */
@Injectable({ providedIn: 'root' })
export class SupabaseService {

  readonly cliente: SupabaseClient = createClient(environment.supabase.url, environment.supabase.chavePublica, {
    auth: {
      storageKey: CHAVE_SESSAO_SUPABASE,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  });

  /** Conseguiu logar (anônimo) no Supabase? */
  conectado = false;
  /** Id do usuário no Supabase (auth.uid()). */
  usuarioId: string | null = null;
  /** Usuário atual (anônimo = público; com e-mail = artista/parceiro). */
  usuario: User | null = null;
  erro = '';

  constructor() {
    // login/saída feitos em OUTRA aba do mesmo aparelho também valem aqui
    this.cliente.auth.onAuthStateChange((_evento, sessao) => {
      if (sessao?.user) this.definir(sessao.user);
    });
  }

  /** Liga um módulo no Supabase só se estiver configurado E conectado. */
  usar(modulo: 'pedidos' | 'contas' | 'recados' | 'palestra' | 'social' | 'fotos' | 'humor' | 'participantes'): boolean {
    return this.conectado && !!environment.supabase[modulo];
  }

  /** Id da CONTA logada (artista/parceiro). Anônimo não tem conta. */
  get contaId(): string | null {
    return this.usuario && !this.usuario.is_anonymous ? this.usuario.id : null;
  }

  private definir(u: User | null): void {
    this.usuario = u;
    this.usuarioId = u?.id ?? null;
    this.conectado = !!u;
  }

  /** Login de artista/parceiro. */
  async entrarEmail(email: string, senha: string): Promise<void> {
    const { data, error } = await this.cliente.auth.signInWithPassword({ email: email.trim().toLowerCase(), password: senha });
    if (error) throw new Error(traduzirErro(error.message));
    this.definir(data.user);
  }

  /** Cadastro de artista/parceiro (o perfil é criado pelo banco, via trigger). */
  async cadastrarEmail(email: string, senha: string, dados: { nome: string; papel: string; handle?: string }): Promise<void> {
    const { data, error } = await this.cliente.auth.signUp({
      email: email.trim().toLowerCase(), password: senha, options: { data: dados },
    });
    if (error) throw new Error(traduzirErro(error.message));
    if (!data.session) {
      throw new Error('Conta criada! Confirme pelo link que enviamos pro seu e-mail e depois entre.');
    }
    this.definir(data.user);
  }

  // ------------------------------------------------------ esqueci a senha
  /** Veio pelo link "redefinir senha" do e-mail (a sessão já é da conta). */
  recuperandoSenha = false;
  /** O link do e-mail veio vencido/inválido (mensagem pra tela). */
  erroLinkSenha = '';

  /** Manda o e-mail com o link pra criar uma senha nova. */
  async enviarRecuperacao(email: string): Promise<void> {
    const { error } = await this.cliente.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: location.origin + '/conta/nova-senha',
    });
    if (error) throw new Error(traduzirErro(error.message));
  }

  /** Grava a senha nova da conta logada (depois de abrir o link do e-mail). */
  async trocarSenha(senha: string): Promise<void> {
    const { error } = await this.cliente.auth.updateUser({ password: senha });
    if (error) throw new Error(traduzirErro(error.message));
    this.recuperandoSenha = false;
  }

  /**
   * O link do e-mail volta pro app com os tokens depois do "#":
   *   /conta/nova-senha#access_token=…&refresh_token=…&type=recovery
   * (ou #error=…&error_code=otp_expired se venceu). Lê, entra e limpa o endereço.
   */
  private async lerLinkDoEmail(): Promise<void> {
    const hash = location.hash.startsWith('#') ? location.hash.slice(1) : '';
    if (!hash || !/access_token=|error=/.test(hash)) return;
    const p = new URLSearchParams(hash);
    history.replaceState(history.state, '', location.pathname + location.search); // tira os tokens da barra
    if (p.get('error')) {
      this.erroLinkSenha = p.get('error_code') === 'otp_expired'
        ? 'Esse link venceu ou já foi usado. Peça um novo.'
        : 'Não deu pra abrir esse link. Peça um novo.';
      return;
    }
    const access_token = p.get('access_token'), refresh_token = p.get('refresh_token');
    if (!access_token || !refresh_token) return;
    const { error } = await this.cliente.auth.setSession({ access_token, refresh_token });
    if (error) {
      this.erroLinkSenha = 'Esse link venceu ou já foi usado. Peça um novo.';
      return;
    }
    if (p.get('type') === 'recovery') this.recuperandoSenha = true;
  }

  /** Sai da conta e volta a ser "público" (anônimo). */
  async sairConta(): Promise<void> {
    await this.cliente.auth.signOut();
    const { data } = await this.cliente.auth.signInAnonymously();
    this.definir(data.user);
  }

  /**
   * Sobe uma imagem (data URL vinda do reduzirImagem) pro Storage, na pasta
   * do usuário logado, e devolve o LINK público.
   */
  async subirImagem(dataUrl: string): Promise<string> {
    if (!this.usuarioId) throw new Error('Sem usuário pra subir a imagem.');
    const blob = await (await fetch(dataUrl)).blob();
    const ext = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg';
    const nome = Date.now().toString(36) + Math.random().toString(36).slice(2, 10); // (randomUUID não existe em http pelo IP da rede)
    const caminho = `${this.usuarioId}/${nome}.${ext}`;
    const { error } = await this.cliente.storage.from('imagens').upload(caminho, blob, {
      contentType: blob.type || 'image/jpeg', cacheControl: '31536000', upsert: false,
    });
    if (error) throw error;
    return this.cliente.storage.from('imagens').getPublicUrl(caminho).data.publicUrl;
  }

  /** Apaga uma imagem do nosso Storage (links de fora ou de exemplo são ignorados). */
  async apagarImagem(link: string | null | undefined): Promise<void> {
    const i = link ? link.indexOf(PASTA_PUBLICA) : -1;
    if (!link || i < 0) return;
    const { error } = await this.cliente.storage.from('imagens').remove([link.slice(i + PASTA_PUBLICA.length)]);
    if (error) console.warn('[Supabase] imagem antiga não apagada:', error.message);
  }

  /**
   * Garante uma sessão (reaproveita a guardada ou cria uma anônima).
   * Não trava o app: se demorar mais que `limiteMs`, segue no modo simulado.
   */
  async iniciar(limiteMs = 6000, criarAnonimo = true): Promise<void> {
    const tentar = async () => {
      await this.lerLinkDoEmail();
      const { data } = await this.cliente.auth.getSession();
      let usuario = data.session?.user ?? null;
      if (!usuario && criarAnonimo) {
        const { data: novo, error } = await this.cliente.auth.signInAnonymously();
        if (error) throw error;
        usuario = novo.user;
      }
      this.definir(usuario);
      if (!usuario && !criarAnonimo) this.conectado = true;
    };

    try {
      await Promise.race([
        tentar(),
        new Promise((_, rej) => setTimeout(() => rej(new Error('Supabase demorou pra responder')), limiteMs)),
      ]);
    } catch (e: any) {
      this.conectado = false;
      this.erro = e?.message || String(e);
      console.warn('[Supabase] seguindo no modo simulado:', this.erro);
    }
  }
}

/** Pedaço do link público das imagens do nosso bucket. */
const PASTA_PUBLICA = '/storage/v1/object/public/imagens/';

/** Mensagens do Supabase em português. */
function traduzirErro(msg: string): string {
  const m = msg.toLowerCase();
  if (m.includes('invalid login credentials')) return 'E-mail ou senha não conferem.';
  if (m.includes('already registered') || m.includes('already been registered')) return 'Esse e-mail já tem conta. Entra com ele!';
  if (m.includes('password should be at least')) return 'A senha precisa de pelo menos 8 caracteres.';
  if (m.includes('should be different from the old')) return 'A senha nova precisa ser diferente da antiga.';
  if (m.includes('weak') || m.includes('pwned') || m.includes('leaked')) return 'Essa senha é muito fácil ou já vazou na internet. Escolha outra.';
  if (m.includes('session') && m.includes('missing')) return 'O link venceu. Peça um novo e-mail de recuperação.';
  if (m.includes('email not confirmed')) return 'Confirme seu e-mail pelo link que enviamos antes de entrar.';
  if (m.includes('unable to validate email') || m.includes('invalid format')) return 'Esse e-mail não parece válido.';
  if (m.includes('rate limit') || m.includes('too many')) return 'Muitas tentativas seguidas. Espera um pouquinho e tenta de novo.';
  return msg;
}
