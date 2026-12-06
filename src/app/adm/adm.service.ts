import { Injectable } from '@angular/core';

import { SupabaseService } from '../core/supabase.service';

/** Tipos de conteúdo que a moderação lista. */
export type TipoConteudo = 'fotos_evento' | 'publicacoes' | 'stories' | 'recados' | 'mensagens' | 'temas' | 'pedidos' | 'presentes';

/** Um item de conteúdo, já no mesmo formato pra qualquer tabela. */
export interface ItemConteudo {
  id: string;
  tabela: TipoConteudo;
  codigo: string | null;
  autorId: string | null;
  nome: string;
  texto: string;
  imagem: string | null;
  criadoEm: string;
}

/** Como ler cada tabela da moderação. */
const TABELAS: Record<TipoConteudo, { autor: string; colunas: string; texto: (r: any) => string; busca: string[] }> = {
  fotos_evento: { autor: 'participante_id', colunas: 'id, codigo, participante_id, nome, imagem, criado_em', texto: () => '', busca: ['nome'] },
  publicacoes: { autor: 'autor_id', colunas: 'id, codigo, autor_id, texto, imagem, criado_em', texto: r => r.texto, busca: ['texto'] },
  stories: { autor: 'autor_id', colunas: 'id, autor_id, texto, imagem, criado_em', texto: r => r.texto || '', busca: ['texto'] },
  recados: { autor: 'participante_id', colunas: 'id, codigo, participante_id, nome, mesa, texto, criado_em', texto: r => r.texto + (r.mesa && r.mesa !== '–' ? ` · mesa ${r.mesa}` : ''), busca: ['nome', 'texto'] },
  mensagens: { autor: 'autor_id', colunas: 'id, codigo, autor_id, nome, texto, criado_em', texto: r => r.texto, busca: ['nome', 'texto'] },
  temas: { autor: 'participante_id', colunas: 'id, codigo, participante_id, nome, texto, criado_em', texto: r => r.texto, busca: ['nome', 'texto'] },
  pedidos: { autor: 'participante_id', colunas: 'id, codigo, participante_id, nome, musica, artista, status, criado_em', texto: r => `${r.musica} — ${r.artista || 'artista desconhecido'} (${r.status})`, busca: ['nome', 'musica', 'artista'] },
  presentes: { autor: 'participante_id', colunas: 'id, codigo, participante_id, nome, emoji, tipo_nome, criado_em', texto: r => `${r.emoji} ${r.tipo_nome}`, busca: ['nome'] },
};

/** Tudo que o painel /adm conversa com o banco (funções adm_* do script 017). */
@Injectable({ providedIn: 'root' })
export class AdmService {

  constructor(private supabase: SupabaseService) { }

  get cliente() {
    return this.supabase.cliente;
  }

  /** Conta de e-mail logada agora (ou null se for o público anônimo). */
  get conta() {
    const u = this.supabase.usuario;
    return u && !u.is_anonymous ? u : null;
  }

  /** Chama uma função do banco e devolve o resultado (ou lança o erro em português). */
  async rpc<T = any>(nome: string, args: Record<string, any> = {}): Promise<T> {
    const { data, error } = await this.cliente.rpc(nome, args);
    if (error) {
      if (/function .* does not exist|schema cache/i.test(error.message)) {
        throw new Error(/connect/.test(nome) ? 'Rode o script 037 (perfil do CONNECT) no Supabase.' : /alerta/.test(nome) ? 'Rode o script 036 (alertas) no Supabase.' : /denuncia/.test(nome) ? 'Rode o script 033 (denúncias) no Supabase.' : 'Rode o script 017 (administração) no Supabase.');
      }
      throw new Error(error.message);
    }
    return data as T;
  }

  /** Sobe uma imagem (data:) pro Storage e devolve o link público. */
  subirImagem(dataUrl: string): Promise<string> {
    return this.supabase.subirImagem(dataUrl);
  }

  // ------------------------------------------------------------- acesso
  async souAdmin(): Promise<boolean> {
    if (!this.conta) return false;
    try { return await this.rpc<boolean>('eh_admin'); } catch { return false; }
  }

  entrar(email: string, senha: string): Promise<void> {
    return this.supabase.entrarEmail(email, senha);
  }

  sair(): Promise<void> {
    return this.supabase.sairConta();
  }

  /** Conta já logada vira admin com o código secreto. */
  async liberar(codigo: string): Promise<void> {
    const ok = await this.rpc<boolean>('tornar_admin', { p_codigo: codigo.trim() });
    if (!ok) throw new Error('Código secreto incorreto.');
  }

  /** Primeiro acesso: confere o código, cria a conta e já vira admin. */
  async criarAdmin(nome: string, email: string, senha: string, codigo: string): Promise<void> {
    const confere = await this.rpc<boolean>('codigo_admin_confere', { p_codigo: codigo.trim() });
    if (!confere) throw new Error('Código secreto incorreto.');
    const { data, error } = await this.cliente.auth.signUp({
      email: email.trim().toLowerCase(), password: senha, options: { data: { nome: nome.trim(), admin: '1' } },
    });
    if (error) {
      if (/already/i.test(error.message)) throw new Error('Esse e-mail já tem conta. Use "Entrar" e depois digite o código secreto.');
      if (/password/i.test(error.message)) throw new Error('A senha precisa de pelo menos 8 caracteres.');
      throw new Error(error.message);
    }
    if (!data.session) throw new Error('Conta criada! Confirme pelo link do e-mail, entre e digite o código secreto.');
    await this.supabase.iniciar(); // atualiza a sessão guardada no app
    await this.liberar(codigo);
  }

  // ---------------------------------------------------------- conteúdo
  async conteudo(tabela: TipoConteudo, filtro: { codigo?: string; busca?: string }, limite = 60): Promise<ItemConteudo[]> {
    const cfg = TABELAS[tabela];
    let q = this.cliente.from(tabela).select(cfg.colunas);
    if (filtro.codigo && tabela !== 'stories') q = q.eq('codigo', filtro.codigo.trim());
    const b = (filtro.busca || '').trim().replace(/[,()%]/g, ' ');
    if (b) q = q.or(cfg.busca.map(c => `${c}.ilike.%${b}%`).join(','));
    const { data, error } = await q.order('criado_em', { ascending: false }).limit(limite);
    if (error) throw new Error(error.message);
    const linhas = (data || []) as any[];

    // nome do autor de publicações/stories vem do perfil
    let nomes = new Map<string, string>();
    if (tabela === 'publicacoes' || tabela === 'stories') {
      const ids = [...new Set(linhas.map(r => r.autor_id))];
      if (ids.length) {
        const { data: perfis } = await this.cliente.from('perfis').select('id, nome, handle').in('id', ids);
        nomes = new Map((perfis || []).map((p: any) => [p.id, `${p.nome} (@${p.handle})`]));
      }
    }
    return linhas.map(r => ({
      id: r.id, tabela, codigo: r.codigo ?? null, autorId: r[cfg.autor] ?? null,
      nome: r.nome || nomes.get(r[cfg.autor]) || '—', texto: cfg.texto(r) || '', imagem: r.imagem ?? null, criadoEm: r.criado_em,
    }));
  }

  /** Apaga (e tira a imagem do Storage, se tiver). */
  async apagar(tabela: string, id: string, imagem?: string | null): Promise<void> {
    await this.rpc('adm_apagar', { p_tabela: tabela, p_id: id });
    if (imagem) await this.supabase.apagarImagem(imagem);
  }
}
