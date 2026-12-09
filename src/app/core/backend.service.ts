import { Injectable, NgZone } from '@angular/core';
import { RealtimeChannel } from '@supabase/supabase-js';
import { Observable, Subject, merge, of } from 'rxjs';
import { map } from 'rxjs/operators';

import {
  CadastroCompleto, Conta, Db, Enquete, Evento, Mensagem, Papel, Participante, Pedido, Presente, Publicacao, Reacao, Recado, DURACAO_STORY_MS, FotoEvento, PerguntaRapida, Sorteio, Story, StatusPedido, Tema, TipoEvento, novoId, MensagemPrivada, ChamadoGarcom, StatusChamado, AlvoReacao, EstiloStory, Recurso, Semaforo, recursoLigado, PerfilSalvo,
  MensagemArtista, MensagemEquipe, AcaoModeracao, TipoModeravel, ConfigTelao } from './modelos';
import { VERSAO_DB, criarSeed } from './seed';
import { Capacitor } from '@capacitor/core';
import { EnvioService } from './envio.service';
import { salvarOuCompartilhar } from '../compartilhado/story-instagram';
import { SupabaseService } from './supabase.service';

/**
 * BACKEND SIMULADO — roda inteiro no navegador.
 *
 * - Os dados ficam no localStorage ("cf-db").
 * - Tempo real entre abas: toda escrita avisa as outras abas (BroadcastChannel
 *   + evento "storage"). Ex.: uma aba como artista e outra como participante.
 * - Cada método aqui corresponde a um endpoint da futura API. Pra ligar no
 *   backend de verdade, troque o corpo dos métodos por chamadas HTTP e o
 *   `aoVivo()` por WebSocket/SSE — as telas não precisam mudar.
 */
@Injectable({ providedIn: 'root' })
export class BackendService {

  private readonly CHAVE = 'cf-db';
  private db: Db;
  private canal?: BroadcastChannel;

  /** Dispara a cada mudança nos dados (desta aba ou de outra). */
  readonly mudou$ = new Subject<void>();

  /** Alguém do público (sem conta) tentou interagir: o app abre "Crie sua conta". */
  readonly pedirConta$ = new Subject<'criar' | 'entrar'>();

  /** Abre a gaveta de conta do público (ex.: "Já tem conta? Entrar" na home). */
  abrirConta(modo: 'criar' | 'entrar' = 'criar'): void {
    this.pedirConta$.next(modo);
  }

  /**
   * Interagir exige conta (e-mail e senha). Quem entrou só com nome e idade
   * (sessão anônima) vê tudo; ao tentar interagir, abre o pedido de conta.
   * Devolve true quando pode seguir.
   */
  exigirConta(): boolean {
    const u = this.supabase.usuario;
    if (!this.supabase.conectado || !u || !u.is_anonymous) return true;
    this.zone.run(() => this.pedirConta$.next('criar'));
    return false;
  }

  /**
   * Entrou numa conta que já existia (o id muda): leva as participações deste
   * aparelho pra conta nova, pra pessoa não precisar entrar de novo nos eventos.
   */
  migrarParticipacoes(antigo: string, novo: string): void {
    if (!antigo || !novo || antigo === novo) return;
    const minhas = this.db.participantes.filter(x => x.id === antigo);
    for (const p of minhas) {
      if (this.db.participantes.some(x => x.id === novo && x.codigo === p.codigo)) continue;
      this.salvarParticipante({ ...p, id: novo, sincronizado: false });
    }
  }

  /** O banco recusou algo por uma regra nossa (anti-spam, evento encerrado…): a tela mostra o aviso. */
  readonly recusa$ = new Subject<string>();

  /** Só repassa as recusas "nossas" (raise exception com errcode P0001) — o resto fica no console. */
  private avisarRecusa(error: any): void {
    if (error?.code === 'P0001' && error.message) this.zone.run(() => this.recusa$.next(error.message));
  }

  constructor(private zone: NgZone, private supabase: SupabaseService, private envio: EnvioService) {
    this.db = this.ler() || criarSeed();
    this.iniciarFila();
    this.gravar();

    // Tempo real entre abas
    try {
      this.canal = new BroadcastChannel('cf-db');
      this.canal.onmessage = () => this.recarregar();
    } catch { /* navegador sem BroadcastChannel: fica só o evento storage */ }
    window.addEventListener('storage', e => {
      if (e.key === this.CHAVE) this.recarregar();
    });
    // a contagem de interações (selos) é refeita quando os dados mudam
    this.mudou$.subscribe(() => this.cacheInteracoes.clear());
  }

  // ------------------------------------------------------------ selos
  private cacheInteracoes = new Map<string, Map<string, number>>();

  /**
   * Quantas interações cada pessoa fez no evento (pra os selos Bronze → Diamante).
   * Conta: pedidos, hypes, recados, curtidas (recados e publicações), presentes,
   * mensagens no chat, votos em enquete, respostas rápidas, temas e votos em temas.
   * Só lê os módulos do tipo do evento (não abre conexões à toa).
   */
  interacoesDoEvento(codigo: string): Map<string, number> {
    const c = String(codigo || '');
    if (c) this.codigosVistos.add(c);
    const pronto = this.cacheInteracoes.get(c);
    if (pronto) return pronto;
    const n = new Map<string, number>();
    const soma = (id: string | undefined, q = 1) => { if (id) n.set(id, (n.get(id) || 0) + q); };
    const tipo = this.evento(c)?.tipo;
    if (tipo === 'show') {
      for (const p of this.pedidos(c)) { soma(p.participanteId); p.hypes.forEach(h => soma(h)); }
      for (const r of this.recados(c)) { soma(r.participanteId); r.curtidas.forEach(x => soma(x)); }
      for (const g of this.presentes(c)) soma(g.participanteId);
      for (const pub of this.publicacoes(c)) pub.curtidas.forEach(x => soma(x));
    }
    if (tipo === 'palestra') {
      for (const m of this.mensagens(c)) if (!m.organizador) soma(m.autorId);
      for (const e of this.enquetes(c)) Object.keys(e.votos || {}).forEach(x => soma(x));
    }
    if (tipo === 'humor') {
      for (const t of this.temas(c)) { soma(t.participanteId); t.votos.forEach(x => soma(x)); }
    }
    if (tipo === 'palestra' || tipo === 'humor') {
      for (const q of this.perguntasRapidas(c)) { q.sim.forEach(x => soma(x)); q.nao.forEach(x => soma(x)); }
    }
    this.cacheInteracoes.set(c, n);
    return n;
  }

  interacoesDe(codigo: string, pessoaId: string): number {
    return this.interacoesDoEvento(codigo).get(pessoaId) || 0;
  }

  // ------------------------------------------- selos: interações no CONNECT inteiro
  /** pessoa -> { total, quando buscou } (vem do banco: função interacoes_connect, script 030). */
  private totaisConnect = new Map<string, { total: number; em: number }>();
  private pedirTotais = new Set<string>();
  private buscaTotais: any;
  /** false = função não existe no banco (script 030 não rodou): soma o que estiver carregado. */
  private totaisNoBanco = true;
  /** Eventos que já apareceram nesta sessão (pro cálculo sem o banco). */
  private codigosVistos = new Set<string>();

  /** Total de interações da pessoa em TODOS os eventos do CONNECT (é o que define o selo). */
  interacoesConnect(pessoaId: string, codigoAtual = ''): number {
    if (!pessoaId) return 0;
    if (codigoAtual) this.codigosVistos.add(String(codigoAtual));
    const local = [...this.codigosVistos].reduce((a, c) => a + this.interacoesDe(c, pessoaId), 0);
    if (!this.contasNoSupabase || !this.totaisNoBanco) return local;
    const t = this.totaisConnect.get(pessoaId);
    if (!t || Date.now() - t.em > 45000) {
      this.pedirTotais.add(pessoaId);
      if (!this.buscaTotais) this.buscaTotais = setTimeout(() => this.buscarTotais(), 250);
    }
    // o banco é a fonte; o que acabou de acontecer aqui pode ainda não ter entrado na contagem
    return Math.max(t?.total || 0, local);
  }

  private async buscarTotais(): Promise<void> {
    const ids = [...this.pedirTotais].filter(id => /^[0-9a-f-]{36}$/i.test(id));
    this.pedirTotais.clear();
    this.buscaTotais = null;
    if (!ids.length) return;
    const agora = Date.now();
    ids.forEach(id => this.totaisConnect.set(id, { total: this.totaisConnect.get(id)?.total || 0, em: agora }));
    const { data, error } = await this.supabase.cliente.rpc('interacoes_connect', { p_pessoas: ids });
    if (error) {
      if (/interacoes_connect|function|schema cache/i.test(error.message)) this.totaisNoBanco = false;
      console.warn('[Supabase] selos (interacoes_connect):', error.message, '— rode supabase/030.');
      return;
    }
    for (const l of (data || []) as { pessoa: string; total: number }[]) {
      this.totaisConnect.set(l.pessoa, { total: Number(l.total) || 0, em: agora });
    }
    this.zone.run(() => this.mudou$.next());
  }

  // ===================================================================
  // Infra
  // ===================================================================

  // ------------------------------------------- carregando? (pros skeletons)
  private carregados = new Set<string>();

  /** Marca que os dados de um módulo/evento já chegaram do banco. */
  private marcarCarregado(modulo: string, codigo = ''): void {
    this.carregados.add(modulo + ':' + codigo);
  }

  /**
   * Os dados já chegaram? Fora do Supabase (simulado) é sempre "sim".
   * Módulos: pedidos · show (recados/presentes) · palestra · social · fotos · humor
   */
  pronto(modulo: 'pedidos' | 'show' | 'palestra' | 'social' | 'fotos' | 'humor' | 'participantes', codigo = ''): boolean {
    const remoto = { pedidos: this.pedidosNoSupabase, show: this.recadosNoSupabase, palestra: this.palestraNoSupabase,
      social: this.socialNoSupabase, fotos: this.fotosNoSupabase, humor: this.humorNoSupabase,
      participantes: this.participantesNoSupabase }[modulo];
    return !remoto || this.carregados.has(modulo + ':' + codigo);
  }

  /** Observable que emite `consulta()` agora e de novo a cada mudança. */
  aoVivo<T>(consulta: () => T): Observable<T> {
    return merge(of(null), this.mudou$).pipe(map(() => consulta()));
  }

  private ler(): Db | null {
    try {
      const raw = localStorage.getItem(this.CHAVE);
      const db = raw ? JSON.parse(raw) as Db : null;
      return db && db.versao === VERSAO_DB ? db : null;
    } catch {
      return null;
    }
  }

  private gravar(): void {
    try {
      localStorage.setItem(this.CHAVE, JSON.stringify(this.db));
    } catch {
      // cheio (fotos grandes) ou bloqueado: segue em memória
    }
  }

  private salvar(): void {
    this.gravar();
    this.canal?.postMessage('mudou');
    this.mudou$.next();
  }

  private recarregar(): void {
    this.zone.run(() => {
      this.db = this.ler() || this.db;
      this.mudou$.next();
    });
  }

  private erro(msg: string): never {
    throw new Error(msg);
  }

  // ===================================================================
  // Contas e eventos
  //
  // Supabase ligado (environment.supabase.contas): login real (Auth), perfis,
  // eventos, parceiros e código do telão vêm do banco. Ficam num cache local
  // (lido de forma síncrona pelas telas) que o tempo real mantém atualizado.
  // Desligado/offline: tudo no simulado (navegador), como antes.
  // ===================================================================

  private perfisRemotos = new Map<string, Conta>();
  private eventosRemotos = new Map<string, Evento>();
  private pinsRemotos = new Map<string, string>();
  private canalContas?: RealtimeChannel;
  private buscaContasAgendada: any;

  /** Contas/eventos estão no Supabase? (configurado + conectado) */
  get contasNoSupabase(): boolean {
    return this.supabase.usar('contas') && this.tabelasDeContasExistem;
  }

  /** Fica false se o script 003 ainda não rodou (aí contas/eventos seguem no simulado). */
  private tabelasDeContasExistem = true;

  /** Carrega perfis + eventos do banco e passa a ouvir mudanças. Chamado ao abrir o app e após login. */
  async carregarContasEventos(): Promise<void> {
    if (!this.contasNoSupabase) return;
    if (!this.canalContas) {
      const agendar = () => {
        clearTimeout(this.buscaContasAgendada);
        this.buscaContasAgendada = setTimeout(() => this.buscarContasEventos(), 200);
      };
      this.canalContas = this.supabase.cliente.channel('contas-eventos')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'perfis' }, agendar)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'eventos' }, agendar)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'evento_parceiros' }, agendar)
        .subscribe();
    }
    await Promise.all([this.buscarContasEventos(), this.conferirTabelasDeRecados()]);
  }

  /** Confere logo na abertura se o script 004 já rodou (sem baixar nada). */
  private async conferirTabelasDeRecados(): Promise<void> {
    const faltando = async (tabela: string) => {
      const { error } = await this.supabase.cliente.from(tabela).select('*').limit(1);
      return !!error && (error.code === '42P01' || error.code === 'PGRST205' || /does not exist|schema cache/i.test(error.message));
    };
    const [semRecados, semPalestra, semSocial, semFotos, semHumor] = await Promise.all([
      this.supabase.usar('recados') ? faltando('recados') : Promise.resolve(false),
      this.supabase.usar('palestra') ? faltando('perguntas_rapidas') : Promise.resolve(false),
      this.supabase.usar('social') ? faltando('stories') : Promise.resolve(false),
      this.supabase.usar('fotos') ? faltando('fotos_evento') : Promise.resolve(false),
      this.supabase.usar('humor') ? faltando('sorteios') : Promise.resolve(false),
    ]);
    if (this.supabase.usar('participantes') && await faltando('participantes')) this.tabelasDeParticipantesExistem = false;
    if (semRecados) this.tabelasDeRecadosExistem = false;
    if (semPalestra) this.tabelasDePalestraExistem = false;
    if (semSocial) this.tabelasSociaisExistem = false;
    if (semFotos) this.tabelasDeFotosExistem = false;
    if (semHumor) this.tabelasDeHumorExistem = false;
  }

  private async buscarContasEventos(): Promise<void> {
    const sb = this.supabase.cliente;
    const [p, e, ep] = await Promise.all([
      sb.from('perfis').select('*'),
      sb.from('eventos').select('*'),
      sb.from('evento_parceiros').select('*'),
    ]);
    const erro = p.error || e.error || ep.error;
    if (erro) {
      const faltaTabela = erro.code === '42P01' || erro.code === 'PGRST205' || /does not exist|schema cache/i.test(erro.message);
      if (faltaTabela) {
        this.tabelasDeContasExistem = false;
        console.warn('[Supabase] tabelas de contas/eventos não existem (rode supabase/003_contas_e_eventos.sql). Seguindo no simulado.');
        this.zone.run(() => this.mudou$.next());
      } else {
        console.warn('[Supabase] erro ao carregar contas/eventos:', erro.message);
      }
      return;
    }
    this.tabelasDeContasExistem = true;
    const meuEmail = this.supabase.usuario?.email || '';
    const perfis = new Map<string, Conta>();
    for (const r of p.data || []) {
      perfis.set(r.id, {
        id: r.id, nome: r.nome, papel: r.papel, handle: r.handle, bio: r.bio || '',
        foto: r.foto || undefined, emoji: r.emoji || undefined, redes: r.redes || {},
        videoTelao: r.video_telao || undefined,
        aceitaMensagens: r.aceita_mensagens !== false,
        email: r.id === this.supabase.contaId ? meuEmail : '', senha: '',
        criadoEm: Date.parse(r.criado_em),
      });
    }
    const parceiros = new Map<string, string[]>();
    for (const r of ep.data || []) parceiros.set(r.codigo, [...(parceiros.get(r.codigo) || []), r.parceiro_id]);
    const eventos = new Map<string, Evento>();
    for (const r of e.data || []) {
      eventos.set(r.codigo, {
        codigo: r.codigo, tipo: r.tipo, titulo: r.titulo, local: r.local || '',
        capa: r.capa || undefined, data: r.data || undefined, hora: r.hora || undefined, descricao: r.descricao || undefined,
        lat: r.lat ?? undefined, lng: r.lng ?? undefined,
        donoId: r.dono_id, parceiros: parceiros.get(r.codigo) || [], aoVivo: r.ao_vivo, criadoEm: Date.parse(r.criado_em),
        encerradoEm: r.encerrado_em ? Date.parse(r.encerrado_em) : undefined,
        recursos: r.recursos && Object.keys(r.recursos).length ? r.recursos : undefined,
        telao: r.telao && Object.keys(r.telao).length ? r.telao : undefined,
      });
    }
    this.zone.run(() => {
      this.perfisRemotos = perfis;
      this.eventosRemotos = eventos;
      this.mudou$.next();
    });
  }

  private envios = new Map<string, Promise<string>>();

  /**
   * Imagem "colada" (data:...) vira arquivo no Storage e volta como LINK.
   * Se o Storage ainda não existir (script 006), continua como antes.
   */
  private async paraLink(imagem: string | undefined): Promise<string | undefined> {
    if (!imagem || !imagem.startsWith('data:') || !this.contasNoSupabase) return imagem;
    try {
      // a mesma imagem (ex.: publicada em vários eventos de uma vez) sobe uma vez só
      let envio = this.envios.get(imagem);
      if (!envio) {
        envio = this.supabase.subirImagem(imagem);
        this.envios.set(imagem, envio);
        envio.catch(() => this.envios.delete(imagem));
        if (this.envios.size > 20) this.envios.delete(this.envios.keys().next().value!);
      }
      const link = await envio;
      await preCarregar(link);
      return link;
    } catch (e: any) {
      console.warn('[Supabase] imagem não subiu pro Storage (rodou o script 006?):', e?.message || e);
      return imagem;
    }
  }

  // ------------------------------------------------------------- contas

  /** Login (assíncrono: no Supabase espera o banco). */
  async entrarConta(email: string, senha: string): Promise<Conta> {
    if (!this.contasNoSupabase) return this.login(email, senha);
    await this.supabase.entrarEmail(email, senha);
    await this.buscarContasEventos();
    return this.conta(this.supabase.contaId) || this.erro('Perfil não encontrado. Rodou o script 003 no Supabase?');
  }

  /** Cadastro (assíncrono: no Supabase o perfil é criado pelo banco). */
  async cadastrarConta(dados: { nome: string; email: string; senha: string; papel: Papel; handle?: string }): Promise<Conta> {
    if (!this.contasNoSupabase) return this.cadastrar(dados);
    await this.supabase.cadastrarEmail(dados.email, dados.senha, { nome: dados.nome.trim(), papel: dados.papel, handle: dados.handle });
    await this.buscarContasEventos();
    return this.conta(this.supabase.contaId) || this.erro('Perfil não encontrado. Rodou o script 003 no Supabase?');
  }

  cadastrar(dados: { nome: string; email: string; senha: string; papel: Papel }): Conta {
    const email = dados.email.trim().toLowerCase();
    if (this.db.contas.some(c => c.email === email)) this.erro('Esse e-mail já tem conta. Entra com ele!');
    const conta: Conta = {
      id: novoId(), nome: dados.nome.trim(), email, senha: dados.senha, papel: dados.papel,
      handle: dados.nome.trim().toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, ''),
      bio: '', criadoEm: Date.now(),
    };
    this.db.contas.push(conta);
    this.salvar();
    return conta;
  }

  login(email: string, senha: string): Conta {
    const conta = this.db.contas.find(c => c.email === email.trim().toLowerCase());
    if (!conta || conta.senha !== senha) this.erro('E-mail ou senha não conferem.');
    return conta;
  }

  /** Perfil oficial do CONNECT (script 037), se existir. */
  contaConnect(): Conta | undefined {
    const lista = this.contasNoSupabase ? [...this.perfisRemotos.values()] : this.db.contas;
    return lista.find(c => c.papel === 'connect');
  }

  /** O que o CONNECT publicou vale pra esse tipo de evento? (sem tipos = todos) */
  connectValePara(item: { tipos?: string[] }, tipo?: string): boolean {
    return !item.tipos?.length || (!!tipo && item.tipos.includes(tipo));
  }

  conta(id: string | null | undefined): Conta | undefined {
    if (!id) return undefined;
    if (this.contasNoSupabase) return this.perfisRemotos.get(id);
    return this.db.contas.find(c => c.id === id);
  }

  /** Só no simulado (no Supabase os e-mails não ficam expostos). */
  contaPorEmail(email: string): Conta | undefined {
    if (this.contasNoSupabase) {
      const eu = this.conta(this.supabase.contaId);
      return eu && eu.email === email.trim().toLowerCase() ? eu : undefined;
    }
    return this.db.contas.find(c => c.email === email.trim().toLowerCase());
  }

  atualizarConta(id: string, patch: Partial<Conta>): void {
    const conta = this.conta(id);
    if (!conta) return;
    const fotoAntiga = conta.foto;
    Object.assign(conta, patch, { id: conta.id, email: conta.email });
    if (!this.contasNoSupabase) {
      this.salvar();
      return;
    }
    this.mudou$.next(); // a tela já mostra a foto nova enquanto ela sobe
    (async () => {
      const foto = await this.paraLink(conta.foto);
      const { error } = await this.supabase.cliente.from('perfis').update({
        nome: conta.nome, handle: conta.handle, bio: conta.bio, foto: foto ?? null,
        emoji: conta.emoji ?? null, redes: conta.redes || {},
      }).eq('id', id);
      if (error) console.warn('[Supabase] perfil não salvo:', error.message);
      else if (fotoAntiga !== foto) await this.supabase.apagarImagem(fotoAntiga);
      await this.buscarContasEventos();
    })();
  }

  /** Parceiro liga/desliga as mensagens do público no privado. */
  async definirAceitaMensagens(contaId: string, aceita: boolean): Promise<void> {
    const conta = this.conta(contaId);
    if (!conta) return;
    const antes = conta.aceitaMensagens;
    conta.aceitaMensagens = aceita;
    this.mudou$.next();
    if (!this.contasNoSupabase) { this.salvar(); return; }
    const { error } = await this.supabase.cliente.from('perfis').update({ aceita_mensagens: aceita }).eq('id', contaId);
    if (error) {
      conta.aceitaMensagens = antes;
      this.mudou$.next();
      throw new Error(/aceita_mensagens|column|schema cache/i.test(error.message) ? 'Falta rodar o script supabase/040 no banco.' : error.message);
    }
  }

  // ------------------------------------------------------------ vídeo do telão
  /** Sobe o vídeo do telão do artista (troca o anterior). */
  async salvarVideoTelao(contaId: string, arquivo: File, progresso?: (pct: number) => void): Promise<void> {
    const conta = this.conta(contaId);
    if (!conta) throw new Error('Conta não encontrada.');
    if (!this.contasNoSupabase) {
      // simulado: só no navegador (some ao recarregar)
      conta.videoTelao = URL.createObjectURL(arquivo);
      progresso?.(100);
      this.mudou$.next();
      return;
    }
    const antigo = conta.videoTelao;
    const link = await this.supabase.subirVideo(arquivo, progresso);
    const { error } = await this.supabase.cliente.from('perfis').update({ video_telao: link }).eq('id', contaId);
    if (error) {
      await this.supabase.apagarVideo(link);
      throw new Error(/video_telao|column|schema cache/i.test(error.message) ? 'Falta rodar o script supabase/032 no banco.' : error.message);
    }
    conta.videoTelao = link;
    this.mudou$.next();
    if (antigo && antigo !== link) await this.supabase.apagarVideo(antigo);
  }

  async removerVideoTelao(contaId: string): Promise<void> {
    const conta = this.conta(contaId);
    if (!conta?.videoTelao) return;
    const antigo = conta.videoTelao;
    conta.videoTelao = undefined;
    this.mudou$.next();
    if (!this.contasNoSupabase) return;
    const { error } = await this.supabase.cliente.from('perfis').update({ video_telao: null }).eq('id', contaId);
    if (error) console.warn('[Supabase] remover vídeo:', error.message);
    await this.supabase.apagarVideo(antigo);
  }

  // ------------------------------------------------------------ eventos

  /** Cria evento (assíncrono: no Supabase o NÚMERO é gerado pelo banco). */
  async criarEventoAsync(donoId: string, dados: {
    tipo: TipoEvento; titulo: string; local: string; capa?: string; data?: string; hora?: string; descricao?: string; lat?: number; lng?: number;
    recursos?: Partial<Record<Recurso, boolean>>;
  }): Promise<Evento> {
    if (!this.contasNoSupabase) return this.criarEvento(donoId, dados);
    const capa = await this.paraLink(dados.capa);
    const { data, error } = await this.supabase.cliente.from('eventos').insert({
      tipo: dados.tipo, titulo: dados.titulo.trim(), local: dados.local.trim(),
      capa: capa ?? null, data: dados.data || null, hora: dados.hora || null, descricao: dados.descricao?.trim() || null,
      // localização só vai se foi marcada (assim funciona mesmo antes do script 010)
      ...(dados.lat != null && dados.lng != null ? { lat: dados.lat, lng: dados.lng } : {}),
      // recursos só vão quando o artista mudou algo (assim funciona antes do script 019)
      ...(dados.recursos && Object.keys(dados.recursos).length ? { recursos: dados.recursos } : {}),
    }).select().single();
    if (error) this.erro(error.message.includes('row-level security') ? 'Só artista, palestrante ou comediante pode criar evento.' : error.message);
    await this.buscarContasEventos();
    return this.evento(data!.codigo) || this.erro('Evento criado, mas não carregou. Atualize a página.');
  }

  criarEvento(donoId: string, dados: {
    tipo: TipoEvento; titulo: string; local: string; capa?: string; data?: string; hora?: string; descricao?: string; lat?: number; lng?: number;
    recursos?: Partial<Record<Recurso, boolean>>;
  }): Evento {
    let codigo = '';
    do {
      codigo = String(1000 + Math.floor(Math.random() * 9000));
    } while (this.evento(codigo));

    const evento: Evento = {
      codigo, tipo: dados.tipo, titulo: dados.titulo.trim(), local: dados.local.trim(),
      capa: dados.capa, data: dados.data, hora: dados.hora, descricao: dados.descricao?.trim(), lat: dados.lat, lng: dados.lng,
      pinTelao: this.novoPin(),
      donoId, parceiros: [], aoVivo: true, criadoEm: Date.now(), recursos: dados.recursos,
    };
    this.db.eventos.push(evento);
    this.salvar();
    return evento;
  }

  evento(codigo: string | null | undefined): Evento | undefined {
    const c = String(codigo ?? '').trim();
    if (this.contasNoSupabase) return this.eventosRemotos.get(c);
    return this.db.eventos.find(e => e.codigo === c);
  }

  /** Todos os eventos carregados. */
  eventosTodos(): Evento[] {
    const lista = this.contasNoSupabase ? [...this.eventosRemotos.values()] : [...this.db.eventos];
    return lista.sort((a, b) => a.criadoEm - b.criadoEm);
  }

  /** Eventos em que a conta é dona ou parceira. */
  eventosDaConta(contaId: string): Evento[] {
    return this.eventosTodos()
      .filter(e => e.donoId === contaId || e.parceiros.includes(contaId))
      .sort((a, b) => b.criadoEm - a.criadoEm);
  }

  atualizarEvento(codigo: string, patch: Partial<Evento>): void {
    const ev = this.evento(codigo);
    if (!ev) return;
    const capaAntiga = ev.capa;
    Object.assign(ev, patch, { codigo: ev.codigo, donoId: ev.donoId });
    if (!this.contasNoSupabase) {
      this.salvar();
      return;
    }
    this.mudou$.next(); // a tela já mostra a capa nova enquanto ela sobe
    (async () => {
      const capa = await this.paraLink(ev.capa);
      const { error } = await this.supabase.cliente.from('eventos').update({
        titulo: ev.titulo, local: ev.local, capa: capa ?? null, data: ev.data || null, hora: ev.hora || null,
        descricao: ev.descricao || null, ao_vivo: ev.aoVivo,
        // localização só vai quando a tela mexeu nela
        ...('lat' in patch ? { lat: ev.lat ?? null, lng: ev.lng ?? null } : {}),
      }).eq('codigo', codigo);
      if (error) console.warn('[Supabase] evento não salvo:', error.message);
      else if (capaAntiga !== capa) await this.supabase.apagarImagem(capaAntiga);
      await this.buscarContasEventos();
    })();
  }

  /** Dono liga/desliga os recursos do evento (pedidos, recados, sorteio, privado…). */
  async salvarRecursos(codigo: string, recursos: Partial<Record<Recurso, boolean>>): Promise<void> {
    const ev = this.evento(codigo) || this.erro('Evento não encontrado.');
    const antes = ev.recursos;
    ev.recursos = { ...recursos };
    if (!this.contasNoSupabase) {
      this.salvar();
      return;
    }
    this.mudou$.next();
    const { error } = await this.supabase.cliente.from('eventos').update({ recursos }).eq('codigo', codigo);
    if (error) {
      ev.recursos = antes;
      this.mudou$.next();
      this.erro(/recursos|schema cache|column/i.test(error.message)
        ? 'Rode o script 019 no Supabase pra poder escolher os recursos do evento.' : error.message);
    }
    await this.buscarContasEventos();
  }

  /** Dono personaliza o telão do evento (o telão aberto muda na hora). */
  async salvarTelao(codigo: string, telao: ConfigTelao): Promise<void> {
    const ev = this.evento(codigo) || this.erro('Evento não encontrado.');
    const antes = ev.telao;
    ev.telao = { ...telao };
    this.mudou$.next();
    if (!this.contasNoSupabase) { this.salvar(); return; }
    const { error } = await this.supabase.cliente.from('eventos').update({ telao }).eq('codigo', codigo);
    if (error) {
      ev.telao = antes;
      this.mudou$.next();
      this.erro(/telao|schema cache|column/i.test(error.message) ? 'Falta rodar o script supabase/041 no banco.' : error.message);
    }
  }

  /** Adiciona parceiro pelo e-mail (assíncrono no Supabase). */
  async adicionarParceiroAsync(codigo: string, email: string): Promise<Conta> {
    if (!this.contasNoSupabase) return this.adicionarParceiro(codigo, email);
    const ev = this.evento(codigo) || this.erro('Evento não encontrado.');
    const { data, error } = await this.supabase.cliente.rpc('buscar_parceiro', { p_email: email });
    if (error) this.erro(error.message);
    const achado = (data as any[] || [])[0];
    if (!achado) this.erro('Não achamos uma conta com esse e-mail. O parceiro precisa se cadastrar primeiro.');
    if (achado.id === ev.donoId) this.erro('Você já é o dono do evento.');
    if (!ev.parceiros.includes(achado.id)) {
      const { error: e2 } = await this.supabase.cliente.from('evento_parceiros').insert({ codigo, parceiro_id: achado.id });
      if (e2) this.erro(e2.message);
    }
    await this.buscarContasEventos();
    return this.conta(achado.id) || this.erro('Parceiro adicionado, mas o perfil não carregou.');
  }

  adicionarParceiro(codigo: string, email: string): Conta {
    const ev = this.evento(codigo) || this.erro('Evento não encontrado.');
    const conta = this.contaPorEmail(email) || this.erro('Não achamos uma conta com esse e-mail. O parceiro precisa se cadastrar primeiro.');
    if (conta.id === ev.donoId) this.erro('Você já é o dono do evento.');
    if (!ev.parceiros.includes(conta.id)) ev.parceiros.push(conta.id);
    this.salvar();
    return conta;
  }

  removerParceiro(codigo: string, contaId: string): void {
    const ev = this.evento(codigo);
    if (!ev) return;
    ev.parceiros = ev.parceiros.filter(id => id !== contaId);
    if (!this.contasNoSupabase) {
      this.salvar();
      return;
    }
    this.mudou$.next();
    this.supabase.cliente.from('evento_parceiros').delete().eq('codigo', codigo).eq('parceiro_id', contaId)
      .then(({ error }) => {
        if (error) console.warn('[Supabase] parceiro não removido:', error.message);
        this.buscarContasEventos();
      });
  }

  // ------------------------------------------------------- finalizar evento
  /**
   * Finaliza o evento: sai do ar, fecha enquetes/perguntas abertas e o banco
   * passa a recusar interações novas. O que já aconteceu continua visível.
   */
  async finalizarEvento(codigo: string): Promise<void> {
    const ev = this.evento(codigo) || this.erro('Evento não encontrado.');
    if (this.contasNoSupabase) {
      const { error } = await this.supabase.cliente.rpc('finalizar_evento', { p_codigo: codigo });
      if (error) this.erro(/function|schema cache/i.test(error.message) ? 'Rode o script 011 no Supabase pra poder finalizar eventos.' : error.message);
      await this.buscarContasEventos();
      return;
    }
    ev.encerradoEm = Date.now();
    ev.aoVivo = false;
    this.db.enquetes.filter(e => e.codigo === codigo).forEach(e => e.aberta = false);
    this.db.perguntasRapidas.filter(p => p.codigo === codigo).forEach(p => p.aberta = false);
    this.salvar();
  }

  /** Reabre um evento finalizado (volta ao vivo). */
  async reabrirEvento(codigo: string): Promise<void> {
    const ev = this.evento(codigo) || this.erro('Evento não encontrado.');
    if (this.contasNoSupabase) {
      const { error } = await this.supabase.cliente.rpc('reabrir_evento', { p_codigo: codigo });
      if (error) this.erro(error.message);
      await this.buscarContasEventos();
      return;
    }
    ev.encerradoEm = undefined;
    ev.aoVivo = true;
    this.salvar();
  }

  /** Números do evento (resumo pro dono). */
  resumoEvento(codigo: string): { icone: string; rotulo: string; valor: number }[] {
    const ev = this.evento(codigo);
    if (!ev) return [];
    const r: { icone: string; rotulo: string; valor: number }[] = [];
    const add = (icone: string, rotulo: string, valor: number) => r.push({ icone, rotulo, valor });
    if (ev.tipo === 'show') {
      const pedidos = this.pedidos(codigo);
      add('musical-notes-outline', 'pedidos de música', pedidos.length);
      add('checkmark-done-outline', 'músicas tocadas', pedidos.filter(p => p.status === 'tocada').length);
      add('chatbubbles-outline', 'recados', this.recados(codigo).length);
      add('gift-outline', 'presentes', this.presentes(codigo).length);
    }
    if (ev.tipo === 'palestra') {
      add('chatbox-ellipses-outline', 'mensagens no chat', this.mensagens(codigo).length);
      add('bar-chart-outline', 'votos em enquetes', this.enquetes(codigo).reduce((a, e) => a + Object.keys(e.votos).length, 0));
    }
    if (ev.tipo === 'humor') {
      add('happy-outline', 'reações', Object.values(this.totalReacoes(codigo)).reduce((a, b) => a + b, 0));
      add('bulb-outline', 'temas sugeridos', this.temas(codigo).length);
    }
    if (ev.tipo !== 'show') {
      add('flash-outline', 'respostas rápidas', this.perguntasRapidas(codigo).reduce((a, p) => a + p.sim.length + p.nao.length, 0));
      add('ticket-outline', 'participações em sorteio', this.sorteios(codigo).reduce((a, s) => a + s.participantes.length, 0));
    }
    add('camera-outline', 'fotos da galera', this.fotos(codigo).length);
    add('heart-outline', 'curtidas nas publicações', this.publicacoes(codigo).reduce((a, p) => a + p.curtidas.length, 0));
    return r;
  }

  // -------------------------------------------------------------- telão
  private novoPin(): string {
    return String(Math.floor(1000 + Math.random() * 9000));
  }

  /** Código do telão (no Supabase só o DONO consegue ler; carrega em segundo plano). */
  pinTelao(codigo: string): string {
    if (this.contasNoSupabase) {
      const pin = this.pinsRemotos.get(codigo);
      if (pin === undefined) {
        this.pinsRemotos.set(codigo, '····');
        this.supabase.cliente.from('evento_telao').select('pin').eq('codigo', codigo).maybeSingle()
          .then(({ data }) => this.zone.run(() => {
            this.pinsRemotos.set(codigo, data?.pin || '····');
            this.mudou$.next();
          }));
      }
      return this.pinsRemotos.get(codigo) || '····';
    }
    const ev = this.evento(codigo) || this.erro('Evento não encontrado.');
    if (!ev.pinTelao) {
      ev.pinTelao = this.novoPin();
      this.salvar();
    }
    return ev.pinTelao;
  }

  /** Gera outro código (o anterior para de funcionar). */
  async gerarNovoPinTelao(codigo: string): Promise<string> {
    const pin = this.novoPin();
    if (this.contasNoSupabase) {
      const { error } = await this.supabase.cliente.from('evento_telao').update({ pin }).eq('codigo', codigo);
      if (error) this.erro(error.message);
      this.pinsRemotos.set(codigo, pin);
      this.mudou$.next();
      return pin;
    }
    const ev = this.evento(codigo) || this.erro('Evento não encontrado.');
    ev.pinTelao = pin;
    this.salvar();
    return pin;
  }

  /** Confere o código do telão (no Supabase o servidor confere, sem revelar o código). */
  async validarPinTelao(codigo: string, pin: string): Promise<boolean> {
    if (this.contasNoSupabase) {
      const { data, error } = await this.supabase.cliente.rpc('validar_pin_telao', { p_codigo: codigo, p_pin: String(pin).trim() });
      if (error) this.avisarRecusa(error); // (ex.: muitas tentativas erradas)
      return !error && data === true;
    }
    const ev = this.evento(codigo);
    return !!ev && !!ev.pinTelao && ev.pinTelao === String(pin).trim();
  }

  // ===================================================================
  // Participantes (público)
  // ===================================================================

  // No Supabase: a lista do evento vem do banco; a MINHA participação também
  // fica guardada no aparelho (cache) pras telas não "piscarem" pra entrada
  // enquanto o banco responde.

  participante(id: string, codigo: string): Participante | undefined {
    if (this.participantesNoSupabase) {
      this.garantirParticipantes(codigo);
      const remoto = this.participantesRemotos.get(codigo)?.find(p => p.id === id);
      if (remoto) return remoto;
    }
    return this.db.participantes.find(p => p.id === id && p.codigo === codigo);
  }

  salvarParticipante(p: Participante): void {
    const i = this.db.participantes.findIndex(x => x.id === p.id && x.codigo === p.codigo);
    if (i >= 0) this.db.participantes[i] = { ...this.db.participantes[i], ...p };
    else this.db.participantes.push(p);
    this.salvar();
    if (!this.participantesNoSupabase) return;
    // mostra já (foto, nome, bio…) em todas as telas, sem esperar a foto subir
    const chave = p.codigo + '|' + p.id;
    this.meusPendentes.set(chave, p);
    const lista = this.participantesRemotos.get(p.codigo);
    if (lista) this.participantesRemotos.set(p.codigo, this.comPendente(p.codigo, lista));
    this.mudou$.next();
    this.enviarParticipante(p).finally(() => {
      if (this.meusPendentes.get(chave) === p) this.meusPendentes.delete(chave);
    });
  }

  /** Alterações minhas que ainda estão subindo (a busca do banco não pode desfazer elas). */
  private meusPendentes = new Map<string, Participante>();

  private comPendente(codigo: string, lista: Participante[]): Participante[] {
    const meus = [...this.meusPendentes.values()].filter(x => x.codigo === codigo);
    if (!meus.length) return lista;
    const out = lista.map(x => {
      const m = meus.find(y => y.id === x.id);
      return m ? { ...x, ...m } : x;
    });
    for (const m of meus) if (!out.some(x => x.id === m.id)) out.push(m);
    return out;
  }

  participantes(codigo: string): Participante[] {
    if (this.participantesNoSupabase) {
      this.garantirParticipantes(codigo);
      if (this.carregados.has('participantes:' + codigo)) return [...(this.participantesRemotos.get(codigo) || [])];
    }
    return this.db.participantes.filter(p => p.codigo === codigo);
  }

  /** Dono do evento: restringe (não interage) ou libera um participante. */
  async restringirParticipante(codigo: string, participanteId: string, restringir: boolean): Promise<void> {
    if (!this.participantesNoSupabase) {
      const p = this.db.participantes.find(x => x.codigo === codigo && x.id === participanteId);
      if (p) { p.status = restringir ? 'bloqueado' : 'ativo'; this.salvar(); }
      return;
    }
    const p = this.participantesRemotos.get(codigo)?.find(x => x.id === participanteId);
    if (p) { p.status = restringir ? 'bloqueado' : 'ativo'; this.mudou$.next(); }
    const { error } = await this.supabase.cliente.from('participantes')
      .update({ status: restringir ? 'bloqueado' : 'ativo' }).eq('codigo', codigo).eq('participante_id', participanteId);
    this.agendarBuscaParticipantes(codigo, 0);
    if (error) this.erro(error.message);
  }

  /** Dono do evento: tira a pessoa do evento (ela precisa entrar de novo). */
  async excluirParticipante(codigo: string, participanteId: string): Promise<void> {
    if (!this.participantesNoSupabase) {
      this.db.participantes = this.db.participantes.filter(x => !(x.codigo === codigo && x.id === participanteId));
      this.salvar();
      return;
    }
    this.participantesRemotos.set(codigo, (this.participantesRemotos.get(codigo) || []).filter(x => x.id !== participanteId));
    this.mudou$.next();
    const { error } = await this.supabase.cliente.from('participantes').delete().eq('codigo', codigo).eq('participante_id', participanteId);
    this.agendarBuscaParticipantes(codigo, 0);
    if (error) this.erro(error.message);
  }

  // ===================================================================
  // Moderadores do evento (script 038)
  // ===================================================================

  private moderadoresPorEvento = new Map<string, string[]>();
  /** Avisa quando EU viro (ou deixo de ser) moderador de um evento. */
  readonly virouModerador$ = new Subject<{ codigo: string; agora: boolean }>();

  private atualizarModeradores(codigo: string, ids: string[]): void {
    const antes = this.moderadoresPorEvento.get(codigo);
    this.moderadoresPorEvento.set(codigo, ids);
    const eu = this.supabase.usuarioId;
    if (antes && eu && antes.includes(eu) !== ids.includes(eu)) this.virouModerador$.next({ codigo, agora: ids.includes(eu) });
  }

  /** Ids dos moderadores do evento. */
  moderadores(codigo: string): string[] {
    if (this.participantesNoSupabase) this.garantirParticipantes(codigo);
    return this.moderadoresPorEvento.get(codigo) || [];
  }

  ehModerador(codigo: string, pessoaId: string | undefined): boolean {
    return !!pessoaId && this.moderadores(codigo).includes(pessoaId);
  }

  /** Eu modero esse evento? (moderador escolhido ou o próprio dono) */
  souModerador(codigo: string): boolean {
    const eu = this.supabase.usuarioId;
    const ev = this.evento(codigo);
    // dono, moderador nomeado ou parceiro do evento (o parceiro também modera)
    return this.ehModerador(codigo, eu || undefined) || (!!eu && (ev?.donoId === eu || !!ev?.parceiros.includes(eu)));
  }

  /** Dono, parceiro ou moderador: o moderador não mexe neles. */
  ehEquipe(codigo: string, pessoaId: string | undefined): boolean {
    const ev = this.evento(codigo);
    return !!pessoaId && (ev?.donoId === pessoaId || !!ev?.parceiros.includes(pessoaId) || this.ehModerador(codigo, pessoaId));
  }

  /** Silenciado agora? (devolve até quando) */
  silenciadoAte(codigo: string, pessoaId: string): number {
    const ate = this.participante(pessoaId, codigo)?.silenciadoAte || 0;
    return ate > Date.now() ? ate : 0;
  }

  private async rpcModeracao<T = any>(nome: string, args: Record<string, any>): Promise<T> {
    const { data, error } = await this.supabase.cliente.rpc(nome, args);
    if (error) {
      if (/function .* does not exist|schema cache|silenciado_ate/i.test(error.message)) this.erro('Rode o script 038 (moderadores) no Supabase.');
      this.erro(error.message);
    }
    return data as T;
  }

  /** Dono: nomeia ou tira um moderador. (O próprio moderador também pode sair do cargo.) */
  async definirModerador(codigo: string, pessoaId: string, ligar: boolean): Promise<void> {
    await this.rpcModeracao('mod_definir', { p_codigo: codigo, p_usuario: pessoaId, p_ligar: ligar });
    this.agendarBuscaParticipantes(codigo, 0);
  }

  /** Apaga o conteúdo de alguém (moderador ou dono). Some na hora pra mim; o banco confirma. */
  async moderarApagar(codigo: string, tipo: TipoModeravel, id: string): Promise<void> {
    await this.rpcModeracao('mod_apagar', { p_codigo: codigo, p_tipo: tipo, p_id: id });
    if (tipo === 'recado') {
      this.recadosRemotos.set(codigo, (this.recadosRemotos.get(codigo) || []).filter(r => r.id !== id));
      this.agendarBuscaShow(codigo, 0);
    } else if (tipo === 'mensagem') this.agendarBuscaPalestra(codigo, 0);
    else if (tipo === 'foto') {
      this.fotosRemotas.set(codigo, (this.fotosRemotas.get(codigo) || []).filter(f => f.id !== id));
      this.agendarBuscaFotos(codigo, 0);
    } else this.agendarBuscaHumor(codigo, 0);
    this.mudou$.next();
  }

  async moderarRecusarPedido(codigo: string, id: string): Promise<void> {
    await this.rpcModeracao('mod_recusar_pedido', { p_codigo: codigo, p_id: id });
    this.agendarBuscaPedidos(codigo, 0);
  }

  /** minutos: 10, 30, 60… · -1 = até o fim do evento · 0 = tira o silêncio. Devolve até quando. */
  async silenciar(codigo: string, pessoaId: string, minutos: number, motivo?: string): Promise<number> {
    const ate = await this.rpcModeracao<string | null>('mod_silenciar', { p_codigo: codigo, p_usuario: pessoaId, p_minutos: minutos, p_motivo: motivo || null });
    const p = this.participantesRemotos.get(codigo)?.find(x => x.id === pessoaId);
    if (p) { p.silenciadoAte = ate ? Date.parse(ate) : undefined; this.mudou$.next(); }
    this.agendarBuscaParticipantes(codigo, 0);
    return ate ? Date.parse(ate) : 0;
  }

  /** Registro da moderação do evento (dono e moderadores). */
  async registroModeracao(codigo: string, limite = 100): Promise<AcaoModeracao[]> {
    const { data, error } = await this.supabase.cliente.from('moderacao_log').select('*')
      .eq('codigo', codigo).order('criado_em', { ascending: false }).limit(limite);
    if (error) {
      if (/does not exist|schema cache/i.test(error.message)) this.erro('Rode o script 038 (moderadores) no Supabase.');
      this.erro(error.message);
    }
    return (data || []).map((x: any) => ({
      id: x.id, quem: x.quem, quemNome: x.quem_nome, acao: x.acao, tipo: x.tipo || undefined, alvoId: x.alvo_id || undefined,
      alvoNome: x.alvo_nome || undefined, detalhe: x.detalhe || undefined, criadoEm: Date.parse(x.criado_em),
    }));
  }

  // ------------------------------------------------ cadastro completo (artista)
  private cadastroCache?: CadastroCompleto | null;

  /**
   * Dados privados da conta logada (CPF, endereço…).
   * null = ainda não preencheu · undefined = não deu pra saber agora (erro/offline)
   */
  async meuCadastro(forcar = false): Promise<CadastroCompleto | null | undefined> {
    if (!this.cadastroNoSupabase || !this.supabase.contaId) return undefined;
    if (this.cadastroCache !== undefined && !forcar) return this.cadastroCache;
    const { data, error } = await this.supabase.cliente.from('perfis_privados').select('*').eq('id', this.supabase.contaId).maybeSingle();
    if (error) {
      if (/does not exist|schema cache/i.test(error.message)) this.tabelasDeParticipantesExistem = false;
      return undefined;
    }
    if (data) this.colunaCnpjExiste = 'cnpj' in data;
    this.cadastroCache = data ? {
      nomeCompleto: data.nome_completo, cpf: data.cpf || undefined, nascimento: data.nascimento || undefined,
      cnpj: data.cnpj || undefined, nomeFantasia: data.nome_fantasia || undefined, telefone: data.telefone, cep: data.cep,
      logradouro: data.logradouro, numero: data.numero, complemento: data.complemento || undefined, bairro: data.bairro,
      cidade: data.cidade, uf: data.uf,
    } : null;
    return this.cadastroCache;
  }

  /** O banco já tem a coluna de CNPJ (script 028)? */
  colunaCnpjExiste = false;

  /** O cadastro completo é exigido? (só com o banco ligado e o script 012 rodado) */
  get cadastroNoSupabase(): boolean {
    return this.participantesNoSupabase;
  }

  async salvarCadastro(c: CadastroCompleto): Promise<void> {
    const linha: Record<string, any> = {
      id: this.supabase.contaId,
      nome_completo: c.nomeCompleto.trim(), cpf: c.cpf || null, nascimento: c.nascimento || null, telefone: c.telefone, cep: c.cep,
      logradouro: c.logradouro.trim(), numero: c.numero.trim(), complemento: c.complemento?.trim() || null,
      bairro: c.bairro.trim(), cidade: c.cidade.trim(), uf: c.uf.toUpperCase(), atualizado_em: new Date().toISOString(),
    };
    if (c.cnpj) {
      linha['cnpj'] = c.cnpj;
      linha['nome_fantasia'] = c.nomeFantasia?.trim() || null;
    }
    const { error } = await this.supabase.cliente.from('perfis_privados').upsert(linha);
    if (error) {
      const m = error.message;
      if (c.cnpj && /cnpj|nome_fantasia/i.test(m) && /column|schema cache/i.test(m)) this.erro('O cadastro com CNPJ ainda não está ligado no servidor (rode o script 028).');
      if (/perfis_privados_cnpj_key/i.test(m)) this.erro('Esse CNPJ já está cadastrado em outra conta.');
      if (/cnpj_valido/i.test(m)) this.erro('CNPJ inválido. Confere os números?');
      if (/perfis_privados_cpf_key|duplicate key/i.test(m)) this.erro('Esse CPF já está cadastrado em outra conta.');
      if (/cpf_check|cpf_valido/i.test(m)) this.erro('CPF inválido. Confere os números?');
      if (/nascimento/i.test(m)) this.erro('Data de nascimento inválida (é preciso ter pelo menos 16 anos).');
      this.erro(m);
    }
    this.cadastroCache = { ...c };
  }

  /** Esquece o cadastro em memória (ex.: trocou de conta). */
  limparCacheCadastro(): void {
    this.cadastroCache = undefined;
  }

  // ===================================================================
  // Publicações (dono e parceiros)
  // ===================================================================

  publicacoes(codigo: string): Publicacao[] {
    if (this.socialNoSupabase) {
      this.garantirSocial(codigo);
      return [...(this.pubsRemotas.get(codigo) || [])];
    }
    return this.db.publicacoes.filter(p => p.codigo === codigo).sort((a, b) => b.criadoEm - a.criadoEm);
  }

  publicar(codigo: string, autorId: string, texto: string, imagem?: string): Publicacao {
    const ev = this.evento(codigo) || this.erro('Evento não encontrado.');
    const ehDono = ev.donoId === autorId;
    if (!ehDono && !ev.parceiros.includes(autorId)) this.erro('Você não é dono nem parceiro desse evento.');
    const pub: Publicacao = {
      id: novoId(), codigo, autorId, texto: texto.trim(), imagem, promo: !ehDono, curtidas: [], criadoEm: Date.now(),
    };
    if (this.socialNoSupabase) return this.publicarRemoto(pub);
    this.db.publicacoes.push(pub);
    this.salvar();
    return pub;
  }

  /** Publicações prontas do perfil (biblioteca da conta). */
  publicacoesDoPerfil(contaId: string): Publicacao[] {
    if (this.socialNoSupabase) {
      this.garantirSocial();
      return this.prontasRemotas.filter(p => p.autorId === contaId);
    }
    return this.db.publicacoes.filter(p => p.codigo === '' && p.autorId === contaId).sort((a, b) => b.criadoEm - a.criadoEm);
  }

  salvarNoPerfil(contaId: string, texto: string, imagem?: string): Publicacao {
    const conta = this.conta(contaId) || this.erro('Conta não encontrada.');
    const pub: Publicacao = {
      id: novoId(), codigo: '', autorId: contaId, texto: texto.trim(), imagem,
      promo: conta.papel === 'parceiro', curtidas: [], criadoEm: Date.now(),
    };
    if (this.socialNoSupabase) return this.publicarRemoto(pub);
    this.db.publicacoes.push(pub);
    this.salvar();
    return pub;
  }

  /** Publica no evento uma cópia de uma publicação pronta do perfil. */
  publicarPronta(codigo: string, contaId: string, prontaId: string): Publicacao {
    const pronta = (this.socialNoSupabase ? this.prontasRemotas : this.db.publicacoes).find(p => p.id === prontaId && p.codigo === '')
      || this.erro('Publicação pronta não encontrada.');
    return this.publicar(codigo, contaId, pronta.texto, pronta.imagem);
  }

  /**
   * Publicação do perfil: mostrar ou ocultar nos eventos (sem apagar).
   * (no banco precisa do script 015)
   */
  async alternarVisibilidade(id: string, visivel: boolean): Promise<void> {
    if (!this.socialNoSupabase) {
      const p = this.db.publicacoes.find(x => x.id === id);
      if (p) { p.visivel = visivel; this.salvar(); }
      return;
    }
    const p = this.acharPublicacao(id);
    const antes = p?.visivel;
    if (p) { p.visivel = visivel; this.mudou$.next(); }
    const { error } = await this.supabase.cliente.from('publicacoes').update({ visivel }).eq('id', id);
    if (error) {
      if (p) { p.visivel = antes; this.mudou$.next(); }
      this.erro(/visivel|schema cache|column/i.test(error.message)
        ? 'Rode o script 015 no Supabase pra poder ocultar publicações.' : error.message);
    }
    this.agendarBuscaSocial(0);
  }

  apagarPublicacao(id: string): void {
    if (this.socialNoSupabase) return this.apagarPublicacaoRemota(id);
    this.db.publicacoes = this.db.publicacoes.filter(p => p.id !== id);
    this.salvar();
  }

  curtirPublicacao(id: string, participanteId: string): void {
    if (!this.exigirConta()) return undefined as any; // anônimo só vê
    if (this.socialNoSupabase) return this.curtirPublicacaoRemota(id);
    const pub = this.db.publicacoes.find(p => p.id === id);
    if (!pub) return;
    pub.curtidas = this.alternar(pub.curtidas, participanteId);
    this.salvar();
  }

  // ===================================================================
  // Show: pedidos, recados, presentes
  // ===================================================================

  pedidos(codigo: string): Pedido[] {
    if (this.pedidosNoSupabase) {
      this.garantirPedidosRemotos(codigo);
      return [...(this.pedidosRemotos.get(codigo) || [])].sort((a, b) => b.criadoEm - a.criadoEm);
    }
    return this.db.pedidos.filter(p => p.codigo === codigo).sort((a, b) => b.criadoEm - a.criadoEm);
  }

  /** Mais hypados primeiro (o que ainda não foi tocado nem recusado). */
  topPedidos(codigo: string, n = 3): Pedido[] {
    return this.pedidos(codigo)
      .filter(p => p.status === 'fila')
      .sort((a, b) => b.hypes.length - a.hypes.length || b.criadoEm - a.criadoEm)
      .slice(0, n);
  }

  pedir(codigo: string, p: Participante, musica: string, artista: string): Pedido {
    if (!this.exigirConta()) return undefined as any; // anônimo só vê
    if (this.pedidosNoSupabase) return this.pedirRemoto(codigo, p, musica, artista);
    const pedido: Pedido = {
      id: novoId(), codigo, participanteId: p.id, nome: p.nome, musica: musica.trim(),
      artista: artista.trim() || 'Artista desconhecido', status: 'fila', hypes: [], criadoEm: Date.now(),
    };
    this.db.pedidos.push(pedido);
    this.salvar();
    return pedido;
  }

  hypePedido(id: string, participanteId: string): void {
    if (!this.exigirConta()) return undefined as any; // anônimo só vê
    if (this.pedidosNoSupabase) return this.hypeRemoto(id);
    const ped = this.db.pedidos.find(p => p.id === id);
    if (!ped) return;
    ped.hypes = this.alternar(ped.hypes, participanteId);
    this.salvar();
  }

  statusPedido(id: string, status: StatusPedido, motivo?: string): void {
    if (this.pedidosNoSupabase) return this.statusRemoto(id, status, motivo);
    const ped = this.db.pedidos.find(p => p.id === id);
    if (!ped) return;
    ped.motivo = status === 'recusada' ? (motivo || 'Sem motivo') : undefined;
    // só um "tocando" por vez
    if (status === 'tocando') {
      this.db.pedidos.filter(p => p.codigo === ped.codigo && p.status === 'tocando').forEach(p => p.status = 'tocada');
    }
    ped.status = status;
    this.salvar();
  }

  recados(codigo: string): Recado[] {
    if (this.recadosNoSupabase) {
      this.garantirShowRemoto(codigo);
      return ordenarRecados(this.semBloqueados(this.recadosRemotos.get(codigo) || [], r => r.participanteId));
    }
    return ordenarRecados(this.semBloqueados(this.db.recados.filter(r => r.codigo === codigo), r => r.participanteId));
  }

  /** Dono do evento: fixa (ou desafixa) um recado no topo do mural. Um por vez. */
  async fixarRecado(codigo: string, id: string, fixar: boolean): Promise<void> {
    const lista = this.recadosNoSupabase ? (this.recadosRemotos.get(codigo) || []) : this.db.recados.filter(r => r.codigo === codigo);
    for (const r of lista) {
      if (r.id === id) r.fixadoEm = fixar ? Date.now() : undefined;
      else if (fixar) r.fixadoEm = undefined;
    }
    if (!this.recadosNoSupabase) { this.salvar(); return; }
    this.mudou$.next();
    const { error } = await this.supabase.cliente.rpc('fixar_recado', { p_id: id, p_fixar: fixar });
    if (error) {
      console.warn('[Supabase] fixar recado:', error.message);
      this.avisarRecusa(/fixar_recado|function|schema cache/i.test(error.message)
        ? { code: 'P0001', message: 'Pra fixar recados, rode o script supabase/030 no banco.' } : error);
    }
    this.agendarBuscaShow(codigo, 0);
  }

  /** Dono do evento (ou o autor) apaga um recado. */
  async apagarRecado(codigo: string, id: string): Promise<void> {
    if (!this.recadosNoSupabase) {
      this.db.recados = this.db.recados.filter(r => r.id !== id);
      this.salvar();
      return;
    }
    this.recadosRemotos.set(codigo, (this.recadosRemotos.get(codigo) || []).filter(r => r.id !== id));
    this.mudou$.next();
    const { error } = await this.supabase.cliente.from('recados').delete().eq('id', id);
    if (error) { this.avisarRecusa(error); console.warn('[Supabase] apagar recado:', error.message); }
    this.agendarBuscaShow(codigo, 0);
  }

  recadar(codigo: string, p: Participante, texto: string, mesa: string): Recado {
    if (!this.exigirConta()) return undefined as any; // anônimo só vê
    if (this.recadosNoSupabase) return this.recadarRemoto(codigo, p, texto, mesa);
    const r: Recado = {
      id: novoId(), codigo, participanteId: p.id, nome: p.nome, mesa: mesa || (p.mesa ? String(p.mesa) : '–'),
      texto: texto.trim(), curtidas: [], criadoEm: Date.now(),
    };
    this.db.recados.push(r);
    this.salvar();
    return r;
  }

  curtirRecado(id: string, participanteId: string): void {
    if (!this.exigirConta()) return undefined as any; // anônimo só vê
    if (this.recadosNoSupabase) return this.curtirRecadoRemoto(id);
    const r = this.db.recados.find(x => x.id === id);
    if (!r) return;
    r.curtidas = this.alternar(r.curtidas, participanteId);
    this.salvar();
  }

  presentes(codigo: string): Presente[] {
    if (this.recadosNoSupabase) {
      this.garantirShowRemoto(codigo);
      return [...(this.presentesRemotos.get(codigo) || [])];
    }
    return this.db.presentes.filter(p => p.codigo === codigo).sort((a, b) => b.criadoEm - a.criadoEm);
  }

  presentear(codigo: string, p: Participante, emoji: string, tipoNome: string): Presente {
    if (!this.exigirConta()) return undefined as any; // anônimo só vê
    if (this.recadosNoSupabase) return this.presentearRemoto(codigo, p, emoji, tipoNome);
    const g: Presente = { id: novoId(), codigo, participanteId: p.id, nome: p.nome, emoji, tipoNome, criadoEm: Date.now() };
    this.db.presentes.push(g);
    this.salvar();
    return g;
  }

  // ===================================================================
  // Palestra: chat e enquetes
  // ===================================================================

  mensagens(codigo: string): Mensagem[] {
    if (this.palestraNoSupabase) {
      this.garantirPalestraRemota(codigo);
      return this.semBloqueados(this.mensagensRemotas.get(codigo) || [], m => m.autorId);
    }
    return this.semBloqueados(this.db.mensagens.filter(m => m.codigo === codigo), m => m.autorId).sort((a, b) => a.criadoEm - b.criadoEm);
  }

  enviarMensagem(codigo: string, autorId: string, nome: string, texto: string, organizador = false): Mensagem {
    if (!this.exigirConta()) return undefined as any; // anônimo só vê
    if (this.palestraNoSupabase) return this.enviarMensagemRemota(codigo, nome, texto, organizador);
    const m: Mensagem = { id: novoId(), codigo, autorId, nome, texto: texto.trim(), organizador, criadoEm: Date.now() };
    this.db.mensagens.push(m);
    // guarda só as últimas 300 do evento
    const doEvento = this.db.mensagens.filter(x => x.codigo === codigo);
    if (doEvento.length > 300) {
      const corte = doEvento[doEvento.length - 300].criadoEm;
      this.db.mensagens = this.db.mensagens.filter(x => x.codigo !== codigo || x.criadoEm >= corte);
    }
    this.salvar();
    return m;
  }

  enquetes(codigo: string): Enquete[] {
    if (this.palestraNoSupabase) {
      this.garantirPalestraRemota(codigo);
      return [...(this.enquetesRemotas.get(codigo) || [])];
    }
    return this.db.enquetes.filter(e => e.codigo === codigo).sort((a, b) => b.criadoEm - a.criadoEm);
  }

  criarEnquete(codigo: string, pergunta: string, opcoes: string[]): Enquete {
    const e: Enquete = {
      id: novoId(), codigo, pergunta: pergunta.trim(), aberta: true, votos: {}, criadoEm: Date.now(),
      opcoes: opcoes.map(t => t.trim()).filter(Boolean).map(texto => ({ id: novoId(), texto })),
    };
    if (e.opcoes.length < 2) this.erro('A enquete precisa de pelo menos 2 opções.');
    if (this.palestraNoSupabase) return this.criarEnqueteRemota(e);
    this.db.enquetes.push(e);
    this.salvar();
    return e;
  }

  votar(enqueteId: string, participanteId: string, opcaoId: string): void {
    if (!this.exigirConta()) return undefined as any; // anônimo só vê
    if (this.palestraNoSupabase) return this.votarRemoto(enqueteId, opcaoId);
    const e = this.db.enquetes.find(x => x.id === enqueteId);
    if (!e || !e.aberta) return;
    e.votos[participanteId] = opcaoId;
    this.salvar();
  }

  abrirFecharEnquete(enqueteId: string, aberta: boolean): void {
    if (this.palestraNoSupabase) return this.abrirFecharEnqueteRemota(enqueteId, aberta);
    const e = this.db.enquetes.find(x => x.id === enqueteId);
    if (!e) return;
    e.aberta = aberta;
    this.salvar();
  }

  apagarEnquete(enqueteId: string): void {
    if (this.palestraNoSupabase) return this.apagarEnqueteRemota(enqueteId);
    this.db.enquetes = this.db.enquetes.filter(e => e.id !== enqueteId);
    this.salvar();
  }

  // ===================================================================
  // Fotos da festa (stories do público)
  // ===================================================================

  /** Fotos do evento, mais novas primeiro. */
  fotos(codigo: string): FotoEvento[] {
    if (this.fotosNoSupabase) {
      this.garantirFotos(codigo);
      return this.semBloqueados(this.fotosRemotas.get(codigo) || [], f => f.participanteId);
    }
    return this.semBloqueados(this.db.fotos.filter(f => f.codigo === codigo), f => f.participanteId).sort((a, b) => b.criadoEm - a.criadoEm);
  }

  enviarFoto(codigo: string, p: Participante, imagem: string): FotoEvento {
    if (!this.exigirConta()) return undefined as any; // anônimo só vê
    if (this.fotosNoSupabase) return this.enviarFotoRemota(codigo, p, imagem);
    const f: FotoEvento = { id: novoId(), codigo, participanteId: p.id, nome: p.nome, imagem, vistos: [], criadoEm: Date.now() };
    this.db.fotos.push(f);
    // guarda só as 40 mais novas por evento (fotos pesam no navegador)
    const doEvento = this.fotos(codigo);
    if (doEvento.length > 40) {
      const sobra = new Set(doEvento.slice(40).map(x => x.id));
      this.db.fotos = this.db.fotos.filter(x => !sobra.has(x.id));
    }
    this.salvar();
    return f;
  }

  verFoto(id: string, pessoaId: string): void {
    if (this.fotosNoSupabase) return this.verFotoRemota(id);
    const f = this.db.fotos.find(x => x.id === id);
    if (!f || f.vistos.includes(pessoaId)) return;
    f.vistos.push(pessoaId);
    this.salvar();
  }

  apagarFoto(id: string): void {
    if (this.fotosNoSupabase) return this.apagarFotoRemota(id);
    this.db.fotos = this.db.fotos.filter(f => f.id !== id);
    this.salvar();
  }

  // ===================================================================
  // Resposta rápida (Sim/Não) — palestra e humor
  // ===================================================================

  perguntasRapidas(codigo: string): PerguntaRapida[] {
    if (this.palestraNoSupabase) {
      this.garantirPalestraRemota(codigo);
      return [...(this.rapidasRemotas.get(codigo) || [])];
    }
    return this.db.perguntasRapidas.filter(p => p.codigo === codigo).sort((a, b) => b.criadoEm - a.criadoEm);
  }

  /** A que está no ar agora (só uma por vez). */
  perguntaRapidaAberta(codigo: string): PerguntaRapida | undefined {
    if (this.palestraNoSupabase) return this.perguntasRapidas(codigo).find(p => p.aberta);
    return this.db.perguntasRapidas.find(p => p.codigo === codigo && p.aberta);
  }

  lancarPerguntaRapida(codigo: string, texto: string): PerguntaRapida {
    if (!texto.trim()) this.erro('Escreve a pergunta.');
    if (this.palestraNoSupabase) return this.lancarRapidaRemota(codigo, texto.trim());
    // só uma no ar: encerra a anterior
    this.db.perguntasRapidas.filter(p => p.codigo === codigo && p.aberta).forEach(p => p.aberta = false);
    const p: PerguntaRapida = { id: novoId(), codigo, texto: texto.trim(), sim: [], nao: [], aberta: true, criadoEm: Date.now() };
    this.db.perguntasRapidas.push(p);
    this.salvar();
    return p;
  }

  responderRapida(id: string, participanteId: string, resposta: 'sim' | 'nao'): void {
    if (!this.exigirConta()) return undefined as any; // anônimo só vê
    if (this.palestraNoSupabase) return this.responderRapidaRemota(id, resposta);
    const p = this.db.perguntasRapidas.find(x => x.id === id);
    if (!p || !p.aberta) return;
    p.sim = p.sim.filter(x => x !== participanteId);
    p.nao = p.nao.filter(x => x !== participanteId);
    (resposta === 'sim' ? p.sim : p.nao).push(participanteId);
    this.salvar();
  }

  encerrarPerguntaRapida(id: string): void {
    if (this.palestraNoSupabase) return this.encerrarRapidaRemota(id);
    const p = this.db.perguntasRapidas.find(x => x.id === id);
    if (!p) return;
    p.aberta = false;
    this.salvar();
  }

  // ===================================================================
  // Stories (24h) das contas
  // ===================================================================

  /** Stories ainda no ar (menos de 24h) de uma conta, do mais antigo pro mais novo. */
  stories(contaId: string): Story[] {
    const limite = Date.now() - DURACAO_STORY_MS;
    if (this.socialNoSupabase) {
      this.garantirSocial();
      return this.storiesRemotos.filter(s => s.autorId === contaId && s.criadoEm > limite);
    }
    return this.db.stories.filter(s => s.autorId === contaId && s.criadoEm > limite).sort((a, b) => a.criadoEm - b.criadoEm);
  }

  criarStory(contaId: string, imagem: string, texto?: string, estilo?: EstiloStory): Story {
    if (!imagem && !(estilo?.fundo && texto?.trim())) this.erro('Escolhe uma imagem ou escreve um texto no fundo colorido.');
    if (imagem && estilo) delete estilo.fundo;
    const s: Story = {
      id: novoId(), autorId: contaId, imagem: imagem || '', texto: texto?.trim() || undefined,
      estilo: estilo && Object.keys(estilo).length ? estilo : undefined, vistos: [], criadoEm: Date.now(),
    };
    if (this.socialNoSupabase) return this.criarStoryRemoto(s);
    this.db.stories.push(s);
    // limpa stories vencidos
    const limite = Date.now() - DURACAO_STORY_MS;
    this.db.stories = this.db.stories.filter(x => x.criadoEm > limite);
    this.salvar();
    return s;
  }

  /** A publicação ficou na tela do feed: conta 1 visualização dessa pessoa (uma vez só; o autor não conta). */
  verPublicacao(pub: Publicacao, codigo: string, pessoaId: string): void {
    if (!pessoaId || pub.autorId === pessoaId || pub.id.startsWith('tmp-')) return;
    if ((pub.vistos || []).includes(pessoaId) || this.pubsVistasAgora.has(pub.id)) return;
    this.pubsVistasAgora.add(pub.id);
    if (!this.socialNoSupabase) {
      const p = this.db.publicacoes.find(x => x.id === pub.id);
      if (p) {
        p.vistos = [...(p.vistos || []), pessoaId];
        if (codigo) p.vistosEvento = { ...(p.vistosEvento || {}), [codigo]: (p.vistosEvento?.[codigo] || 0) + 1 };
        this.salvar();
      }
      return;
    }
    const eu = this.supabase.usuarioId;
    if (!eu) return;
    this.supabase.cliente.from('publicacao_vistos')
      .upsert({ publicacao_id: pub.id, pessoa_id: eu, codigo: codigo || null }, { ignoreDuplicates: true })
      .then(({ error }) => { if (error && !/does not exist|schema cache/i.test(error.message)) console.warn('[Supabase] visualização não marcada:', error.message); });
  }

  /** Publicações que já marquei nesta sessão (não manda de novo). */
  private pubsVistasAgora = new Set<string>();

  verStory(id: string, pessoaId: string): void {
    if (this.socialNoSupabase) return this.verStoryRemoto(id);
    const s = this.db.stories.find(x => x.id === id);
    if (!s || s.vistos.includes(pessoaId)) return;
    s.vistos.push(pessoaId);
    this.salvar();
  }

  apagarStory(id: string): void {
    if (this.socialNoSupabase) return this.apagarStoryRemoto(id);
    this.db.stories = this.db.stories.filter(s => s.id !== id);
    this.salvar();
  }

  // ===================================================================
  // Sorteio de brindes (palestra e humor)
  // ===================================================================

  sorteios(codigo: string): Sorteio[] {
    if (this.humorNoSupabase) {
      this.garantirHumor(codigo);
      return [...(this.sorteiosRemotos.get(codigo) || [])];
    }
    return this.db.sorteios.filter(s => s.codigo === codigo).sort((a, b) => b.criadoEm - a.criadoEm);
  }

  criarSorteio(codigo: string, premio: string): Sorteio {
    if (!premio.trim()) this.erro('Diz qual é o brinde.');
    const s: Sorteio = { id: novoId(), codigo, premio: premio.trim(), participantes: [], nomes: {}, status: 'aberto', criadoEm: Date.now() };
    if (this.humorNoSupabase) return this.criarSorteioRemoto(s);
    this.db.sorteios.push(s);
    this.salvar();
    return s;
  }

  participarSorteio(id: string, p: Participante): void {
    if (!this.exigirConta()) return undefined as any; // anônimo só vê
    if (this.humorNoSupabase) return this.participarSorteioRemoto(id, p);
    const s = this.db.sorteios.find(x => x.id === id);
    if (!s || s.status !== 'aberto' || s.participantes.includes(p.id)) return;
    s.participantes.push(p.id);
    s.nomes[p.id] = p.nome;
    this.salvar();
  }

  sortear(id: string): Sorteio {
    if (this.humorNoSupabase) return this.sortearRemoto(id);
    const s = this.db.sorteios.find(x => x.id === id) || this.erro('Sorteio não encontrado.');
    if (!s.participantes.length) this.erro('Ninguém entrou no sorteio ainda.');
    s.vencedorId = s.participantes[Math.floor(Math.random() * s.participantes.length)];
    s.status = 'sorteado';
    s.sorteadoEm = Date.now();
    this.salvar();
    return s;
  }

  apagarSorteio(id: string): void {
    if (this.humorNoSupabase) return this.apagarSorteioRemoto(id);
    this.db.sorteios = this.db.sorteios.filter(s => s.id !== id);
    this.salvar();
  }

  // ===================================================================
  // Humor: reações e temas
  // ===================================================================

  reagir(codigo: string, participanteId: string, emoji: string): void {
    if (!this.exigirConta()) return undefined as any; // anônimo só vê
    if (this.humorNoSupabase) return this.reagirRemoto(codigo, emoji);
    this.db.reacoes.push({ id: novoId(), codigo, participanteId, emoji, criadoEm: Date.now() });
    // guarda só as últimas 400
    if (this.db.reacoes.length > 400) this.db.reacoes = this.db.reacoes.slice(-400);
    this.salvar();
  }

  /** Reações dos últimos `segundos` do evento. */
  reacoesRecentes(codigo: string, segundos = 60): Reacao[] {
    const desde = Date.now() - segundos * 1000;
    if (this.humorNoSupabase) {
      this.garantirHumor(codigo);
      return (this.reacoesRemotas.get(codigo)?.recentes || []).filter(r => r.criadoEm >= desde);
    }
    return this.db.reacoes.filter(r => r.codigo === codigo && r.criadoEm >= desde);
  }

  /** Quantas reações uma pessoa já mandou no evento. */
  reacoesDe(codigo: string, participanteId: string): number {
    if (this.humorNoSupabase) {
      this.garantirHumor(codigo);
      return this.reacoesRemotas.get(codigo)?.minhas || 0;
    }
    return this.db.reacoes.filter(r => r.codigo === codigo && r.participanteId === participanteId).length;
  }

  totalReacoes(codigo: string): Record<string, number> {
    if (this.humorNoSupabase) {
      this.garantirHumor(codigo);
      return { ...(this.reacoesRemotas.get(codigo)?.totais || {}) };
    }
    const total: Record<string, number> = {};
    this.db.reacoes.filter(r => r.codigo === codigo).forEach(r => total[r.emoji] = (total[r.emoji] || 0) + 1);
    return total;
  }

  temas(codigo: string): Tema[] {
    if (this.humorNoSupabase) this.garantirHumor(codigo);
    return (this.humorNoSupabase ? this.temasRemotos.get(codigo) || [] : this.db.temas.filter(t => t.codigo === codigo))
      .sort((a, b) => Number(a.usado) - Number(b.usado) || b.votos.length - a.votos.length || b.criadoEm - a.criadoEm);
  }

  sugerirTema(codigo: string, p: Participante, texto: string): Tema {
    if (!this.exigirConta()) return undefined as any; // anônimo só vê
    const t: Tema = { id: novoId(), codigo, participanteId: p.id, nome: p.nome, texto: texto.trim(), votos: [], usado: false, criadoEm: Date.now() };
    if (this.humorNoSupabase) return this.sugerirTemaRemoto(t);
    this.db.temas.push(t);
    this.salvar();
    return t;
  }

  votarTema(id: string, participanteId: string): void {
    if (!this.exigirConta()) return undefined as any; // anônimo só vê
    if (this.humorNoSupabase) return this.votarTemaRemoto(id);
    const t = this.db.temas.find(x => x.id === id);
    if (!t) return;
    t.votos = this.alternar(t.votos, participanteId);
    this.salvar();
  }

  marcarTemaUsado(id: string, usado: boolean): void {
    if (this.humorNoSupabase) return this.marcarTemaUsadoRemoto(id, usado);
    const t = this.db.temas.find(x => x.id === id);
    if (!t) return;
    t.usado = usado;
    this.salvar();
  }

  // ===================================================================
  // SUPABASE — pedidos de música (cache local + tempo real)
  //
  // As telas leem de forma síncrona (do cache). Ao abrir um evento, o cache é
  // preenchido do banco e passa a ouvir o tempo real; cada mudança recarrega a
  // lista e dispara `mudou$` (as telas atualizam sozinhas).
  // Escritas aparecem na hora (otimistas) e depois confirmam no banco.
  // ===================================================================

  private pedidosRemotos = new Map<string, Pedido[]>();
  private canaisPedidos = new Map<string, RealtimeChannel>();
  private buscasAgendadas = new Map<string, any>();

  /** Pedidos estão no Supabase? (configurado + conectado) */
  get pedidosNoSupabase(): boolean {
    return this.supabase.usar('pedidos');
  }

  private garantirPedidosRemotos(codigo: string): void {
    if (this.canaisPedidos.has(codigo)) return;
    this.pedidosRemotos.set(codigo, this.pedidosRemotos.get(codigo) || []);
    const canal = this.supabase.cliente
      .channel('pedidos-' + codigo)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pedidos', filter: `codigo=eq.${codigo}` },
        () => this.agendarBuscaPedidos(codigo))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pedido_hypes', filter: `codigo=eq.${codigo}` },
        () => this.agendarBuscaPedidos(codigo))
      .subscribe();
    this.canaisPedidos.set(codigo, canal);
    this.agendarBuscaPedidos(codigo, 0);
  }

  /** Junta várias mudanças seguidas numa busca só. */
  private agendarBuscaPedidos(codigo: string, atraso = 150): void {
    clearTimeout(this.buscasAgendadas.get(codigo));
    this.buscasAgendadas.set(codigo, setTimeout(() => this.buscarPedidosRemotos(codigo), atraso));
  }

  private async buscarPedidosRemotos(codigo: string): Promise<void> {
    const { data, error } = await this.supabase.cliente
      .from('pedidos')
      .select('*, pedido_hypes(participante_id)')
      .eq('codigo', codigo)
      .order('criado_em', { ascending: false });
    if (error) {
      console.warn('[Supabase] erro ao buscar pedidos:', error.message);
      this.marcarCarregado('pedidos', codigo); // (deu erro: libera a tela, sem skeleton infinito)
      return;
    }
    const lista: Pedido[] = (data || []).map((r: any) => ({
      id: r.id,
      codigo: r.codigo,
      participanteId: r.participante_id,
      nome: r.nome,
      musica: r.musica,
      artista: r.artista || 'Artista desconhecido',
      status: r.status as StatusPedido,
      motivo: r.motivo || undefined,
      hypes: (r.pedido_hypes || []).map((h: any) => h.participante_id),
      criadoEm: Date.parse(r.criado_em),
    }));
    this.zone.run(() => {
      this.marcarCarregado('pedidos', codigo);
      this.pedidosRemotos.set(codigo, lista);
      this.mudou$.next();
    });
  }

  private pedirRemoto(codigo: string, p: Participante, musica: string, artista: string): Pedido {
    const temporario: Pedido = {
      id: 'tmp-' + novoId(), codigo, participanteId: this.supabase.usuarioId || p.id, nome: p.nome,
      musica: musica.trim(), artista: artista.trim() || 'Artista desconhecido', status: 'fila', hypes: [], criadoEm: Date.now(),
    };
    this.pedidosRemotos.set(codigo, [temporario, ...(this.pedidosRemotos.get(codigo) || [])]);
    this.mudou$.next();

    this.inserirOuEnfileirar('pedidos', codigo, { codigo, nome: temporario.nome, musica: temporario.musica, artista: temporario.artista }, error => {
      if (error) { this.avisarRecusa(error); console.warn('[Supabase] pedido recusado:', error.message); }
      this.agendarBuscaPedidos(codigo, 0);
    });
    return temporario;
  }

  private hypeRemoto(id: string): void {
    const eu = this.supabase.usuarioId;
    const ped = this.acharPedidoRemoto(id);
    if (!ped || !eu || id.startsWith('tmp-')) return;
    const jaDei = ped.hypes.includes(eu);
    ped.hypes = jaDei ? ped.hypes.filter(x => x !== eu) : [...ped.hypes, eu];
    this.mudou$.next();

    const consulta = jaDei
      ? this.supabase.cliente.from('pedido_hypes').delete().eq('pedido_id', id).eq('participante_id', eu)
      : this.supabase.cliente.from('pedido_hypes').insert({ pedido_id: id, codigo: ped.codigo });
    consulta.then(({ error }) => {
      if (error) { this.avisarRecusa(error); console.warn('[Supabase] hype recusado:', error.message); }
      this.agendarBuscaPedidos(ped.codigo, 0);
    });
  }

  private statusRemoto(id: string, status: StatusPedido, motivo?: string): void {
    const ped = this.acharPedidoRemoto(id);
    if (!ped || id.startsWith('tmp-')) return;
    ped.status = status;
    ped.motivo = status === 'recusada' ? (motivo || 'Sem motivo') : undefined;
    this.mudou$.next();

    this.supabase.cliente.from('pedidos')
      .update({ status, motivo: ped.motivo ?? null })
      .eq('id', id)
      .then(({ error }) => {
        if (error) { this.avisarRecusa(error); console.warn('[Supabase] status recusado:', error.message); }
        this.agendarBuscaPedidos(ped.codigo, 0);
      });
  }

  private acharPedidoRemoto(id: string): Pedido | undefined {
    for (const lista of this.pedidosRemotos.values()) {
      const p = lista.find(x => x.id === id);
      if (p) return p;
    }
    return undefined;
  }

  // ===================================================================
  // Recados e presentes no Supabase (mesmo esquema dos pedidos:
  // cache por evento + tempo real + "otimista" ao mandar)
  // ===================================================================

  private recadosRemotos = new Map<string, Recado[]>();
  private presentesRemotos = new Map<string, Presente[]>();
  private canaisShow = new Map<string, RealtimeChannel>();
  private buscasShow = new Map<string, any>();
  /** Fica false se o script 004 ainda não rodou (aí segue no simulado). */
  private tabelasDeRecadosExistem = true;

  /** Recados/presentes estão no Supabase? */
  get recadosNoSupabase(): boolean {
    return this.supabase.usar('recados') && this.contasNoSupabase && this.tabelasDeRecadosExistem;
  }

  private garantirShowRemoto(codigo: string): void {
    if (this.canaisShow.has(codigo)) return;
    const agendar = () => this.agendarBuscaShow(codigo);
    const filtro = `codigo=eq.${codigo}`;
    const canal = this.supabase.cliente
      .channel('show-' + codigo)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'recados', filter: filtro }, agendar)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'recado_curtidas', filter: filtro }, agendar)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'presentes', filter: filtro }, agendar)
      .subscribe();
    this.canaisShow.set(codigo, canal);
    this.agendarBuscaShow(codigo, 0);
  }

  private agendarBuscaShow(codigo: string, atraso = 150): void {
    clearTimeout(this.buscasShow.get(codigo));
    this.buscasShow.set(codigo, setTimeout(() => this.buscarShowRemoto(codigo), atraso));
  }

  private async buscarShowRemoto(codigo: string): Promise<void> {
    const sb = this.supabase.cliente;
    const [r, g] = await Promise.all([
      sb.from('recados').select('*, recado_curtidas(participante_id)').eq('codigo', codigo).order('criado_em', { ascending: false }),
      sb.from('presentes').select('*').eq('codigo', codigo).order('criado_em', { ascending: false }),
    ]);
    const erro = r.error || g.error;
    if (erro) {
      if (erro.code === '42P01' || erro.code === 'PGRST205' || /does not exist|schema cache/i.test(erro.message)) {
        this.tabelasDeRecadosExistem = false;
        console.warn('[Supabase] tabelas de recados/presentes não existem (rode supabase/004_recados_e_presentes.sql). Seguindo no simulado.');
        this.zone.run(() => this.mudou$.next());
      } else {
        console.warn('[Supabase] erro ao buscar recados/presentes:', erro.message);
        this.marcarCarregado('show', codigo); // (deu erro: libera a tela, sem skeleton infinito)
      }
      return;
    }
    const recados: Recado[] = (r.data || []).map((x: any) => ({
      id: x.id, codigo: x.codigo, participanteId: x.participante_id, nome: x.nome, mesa: x.mesa, texto: x.texto,
      curtidas: (x.recado_curtidas || []).map((c: any) => c.participante_id), criadoEm: Date.parse(x.criado_em),
      fixadoEm: x.fixado_em ? Date.parse(x.fixado_em) : undefined,
    }));
    const presentes: Presente[] = (g.data || []).map((x: any) => ({
      id: x.id, codigo: x.codigo, participanteId: x.participante_id, nome: x.nome, emoji: x.emoji,
      tipoNome: x.tipo_nome, criadoEm: Date.parse(x.criado_em),
    }));
    this.zone.run(() => {
      this.marcarCarregado('show', codigo);
      this.recadosRemotos.set(codigo, recados);
      this.presentesRemotos.set(codigo, presentes);
      this.mudou$.next();
    });
  }

  private recadarRemoto(codigo: string, p: Participante, texto: string, mesa: string): Recado {
    const r: Recado = {
      id: 'tmp-' + novoId(), codigo, participanteId: this.supabase.usuarioId || p.id, nome: p.nome.trim().slice(0, 60),
      mesa: (mesa || (p.mesa ? String(p.mesa) : '–')).slice(0, 10), texto: texto.trim().slice(0, 280),
      curtidas: [], criadoEm: Date.now(),
    };
    this.recadosRemotos.set(codigo, [r, ...(this.recadosRemotos.get(codigo) || [])]);
    this.mudou$.next();
    this.inserirOuEnfileirar('recados', codigo, { codigo, nome: r.nome, mesa: r.mesa, texto: r.texto }, error => {
      if (error) { this.avisarRecusa(error); console.warn('[Supabase] recado recusado:', error.message); }
      this.agendarBuscaShow(codigo, 0);
    });
    return r;
  }

  private curtirRecadoRemoto(id: string): void {
    const eu = this.supabase.usuarioId;
    let rec: Recado | undefined;
    for (const lista of this.recadosRemotos.values()) rec = rec || lista.find(x => x.id === id);
    if (!rec || !eu || id.startsWith('tmp-')) return;
    const jaCurti = rec.curtidas.includes(eu);
    rec.curtidas = jaCurti ? rec.curtidas.filter(x => x !== eu) : [...rec.curtidas, eu];
    this.mudou$.next();
    const consulta = jaCurti
      ? this.supabase.cliente.from('recado_curtidas').delete().eq('recado_id', id).eq('participante_id', eu)
      : this.supabase.cliente.from('recado_curtidas').insert({ recado_id: id, codigo: rec.codigo });
    const codigo = rec.codigo;
    consulta.then(({ error }) => {
      if (error) { this.avisarRecusa(error); console.warn('[Supabase] curtida recusada:', error.message); }
      this.agendarBuscaShow(codigo, 0);
    });
  }

  private presentearRemoto(codigo: string, p: Participante, emoji: string, tipoNome: string): Presente {
    const g: Presente = {
      id: 'tmp-' + novoId(), codigo, participanteId: this.supabase.usuarioId || p.id, nome: p.nome.trim().slice(0, 60),
      emoji, tipoNome, criadoEm: Date.now(),
    };
    this.presentesRemotos.set(codigo, [g, ...(this.presentesRemotos.get(codigo) || [])]);
    this.mudou$.next();
    this.supabase.cliente.from('presentes').insert({ codigo, nome: g.nome, emoji, tipo_nome: tipoNome })
      .then(({ error }) => {
        if (error) { this.avisarRecusa(error); console.warn('[Supabase] presente recusado:', error.message); }
        this.agendarBuscaShow(codigo, 0);
      });
    return g;
  }

  // ===================================================================
  // Palestra no Supabase: chat, enquetes e resposta rápida
  // ===================================================================

  private mensagensRemotas = new Map<string, Mensagem[]>();
  private enquetesRemotas = new Map<string, Enquete[]>();
  private rapidasRemotas = new Map<string, PerguntaRapida[]>();
  private canaisPalestra = new Map<string, RealtimeChannel>();
  private buscasPalestra = new Map<string, any>();
  /** Fica false se o script 005 ainda não rodou (aí segue no simulado). */
  private tabelasDePalestraExistem = true;

  get palestraNoSupabase(): boolean {
    return this.supabase.usar('palestra') && this.contasNoSupabase && this.tabelasDePalestraExistem;
  }

  private garantirPalestraRemota(codigo: string): void {
    if (this.canaisPalestra.has(codigo)) return;
    const agendar = () => this.agendarBuscaPalestra(codigo);
    const filtro = `codigo=eq.${codigo}`;
    let canal = this.supabase.cliente.channel('palestra-' + codigo);
    for (const tabela of ['mensagens', 'enquetes', 'enquete_votos', 'perguntas_rapidas', 'rapida_respostas']) {
      canal = canal.on('postgres_changes', { event: '*', schema: 'public', table: tabela, filter: filtro }, agendar);
    }
    canal.subscribe();
    this.canaisPalestra.set(codigo, canal);
    this.agendarBuscaPalestra(codigo, 0);
  }

  private agendarBuscaPalestra(codigo: string, atraso = 150): void {
    clearTimeout(this.buscasPalestra.get(codigo));
    this.buscasPalestra.set(codigo, setTimeout(() => this.buscarPalestraRemota(codigo), atraso));
  }

  private async buscarPalestraRemota(codigo: string): Promise<void> {
    const sb = this.supabase.cliente;
    const [m, e, r] = await Promise.all([
      // últimas 300 mensagens
      sb.from('mensagens').select('*').eq('codigo', codigo).order('criado_em', { ascending: false }).limit(300),
      sb.from('enquetes').select('*, enquete_votos(participante_id, opcao_id)').eq('codigo', codigo).order('criado_em', { ascending: false }),
      sb.from('perguntas_rapidas').select('*, rapida_respostas(participante_id, resposta)').eq('codigo', codigo).order('criado_em', { ascending: false }),
    ]);
    const erro = m.error || e.error || r.error;
    if (erro) {
      if (erro.code === '42P01' || erro.code === 'PGRST205' || /does not exist|schema cache/i.test(erro.message)) {
        this.tabelasDePalestraExistem = false;
        console.warn('[Supabase] tabelas da palestra não existem (rode supabase/005_chat_enquetes_rapida.sql). Seguindo no simulado.');
        this.zone.run(() => this.mudou$.next());
      } else {
        console.warn('[Supabase] erro ao buscar chat/enquetes:', erro.message);
        this.marcarCarregado('palestra', codigo); // (deu erro: libera a tela, sem skeleton infinito)
      }
      return;
    }
    const mensagens: Mensagem[] = (m.data || []).reverse().map((x: any) => ({
      id: x.id, codigo: x.codigo, autorId: x.autor_id, nome: x.nome, texto: x.texto,
      organizador: x.organizador, criadoEm: Date.parse(x.criado_em),
    }));
    const enquetes: Enquete[] = (e.data || []).map((x: any) => ({
      id: x.id, codigo: x.codigo, pergunta: x.pergunta, opcoes: x.opcoes, aberta: x.aberta,
      votos: Object.fromEntries((x.enquete_votos || []).map((v: any) => [v.participante_id, v.opcao_id])),
      criadoEm: Date.parse(x.criado_em),
    }));
    const rapidas: PerguntaRapida[] = (r.data || []).map((x: any) => ({
      id: x.id, codigo: x.codigo, texto: x.texto, aberta: x.aberta, criadoEm: Date.parse(x.criado_em),
      sim: (x.rapida_respostas || []).filter((v: any) => v.resposta === 'sim').map((v: any) => v.participante_id),
      nao: (x.rapida_respostas || []).filter((v: any) => v.resposta === 'nao').map((v: any) => v.participante_id),
    }));
    this.zone.run(() => {
      this.marcarCarregado('palestra', codigo);
      this.mensagensRemotas.set(codigo, mensagens);
      this.enquetesRemotas.set(codigo, enquetes);
      this.rapidasRemotas.set(codigo, rapidas);
      this.mudou$.next();
    });
  }

  /** Grava no banco e, no fim (dando certo ou não), recarrega o evento. */
  private gravarPalestra(codigo: string, oQue: string, consulta: PromiseLike<{ error: any }>): void {
    consulta.then(({ error }) => {
      if (error) { this.avisarRecusa(error); console.warn(`[Supabase] ${oQue} recusado:`, error.message); }
      this.agendarBuscaPalestra(codigo, 0);
    });
  }

  private acharNaPalestra<T extends { id: string }>(mapa: Map<string, T[]>, id: string): T | undefined {
    for (const lista of mapa.values()) {
      const x = lista.find(i => i.id === id);
      if (x) return x;
    }
    return undefined;
  }

  private enviarMensagemRemota(codigo: string, nome: string, texto: string, organizador: boolean): Mensagem {
    const msg: Mensagem = {
      id: 'tmp-' + novoId(), codigo, autorId: this.supabase.usuarioId || '', nome: nome.trim().slice(0, 60),
      texto: texto.trim().slice(0, 500), organizador, criadoEm: Date.now(),
    };
    this.mensagensRemotas.set(codigo, [...(this.mensagensRemotas.get(codigo) || []), msg]);
    this.mudou$.next();
    this.inserirOuEnfileirar('mensagens', codigo, { codigo, nome: msg.nome, texto: msg.texto, organizador }, error => {
      if (error) { this.avisarRecusa(error); console.warn('[Supabase] mensagem recusada:', error.message); }
      this.agendarBuscaPalestra(codigo, 0);
    });
    return msg;
  }

  private criarEnqueteRemota(e: Enquete): Enquete {
    e.id = 'tmp-' + e.id;
    this.enquetesRemotas.set(e.codigo, [e, ...(this.enquetesRemotas.get(e.codigo) || [])]);
    this.mudou$.next();
    this.gravarPalestra(e.codigo, 'enquete',
      this.supabase.cliente.from('enquetes').insert({ codigo: e.codigo, pergunta: e.pergunta, opcoes: e.opcoes }));
    return e;
  }

  private votarRemoto(enqueteId: string, opcaoId: string): void {
    const e = this.acharNaPalestra(this.enquetesRemotas, enqueteId);
    const eu = this.supabase.usuarioId;
    if (!e || !e.aberta || !eu || enqueteId.startsWith('tmp-')) return;
    e.votos = { ...e.votos, [eu]: opcaoId };
    this.mudou$.next();
    this.gravarPalestra(e.codigo, 'voto', this.supabase.cliente.from('enquete_votos')
      .upsert({ enquete_id: enqueteId, participante_id: eu, opcao_id: opcaoId, codigo: e.codigo }));
  }

  private abrirFecharEnqueteRemota(enqueteId: string, aberta: boolean): void {
    const e = this.acharNaPalestra(this.enquetesRemotas, enqueteId);
    if (!e || enqueteId.startsWith('tmp-')) return;
    e.aberta = aberta;
    this.mudou$.next();
    this.gravarPalestra(e.codigo, 'abrir/fechar enquete',
      this.supabase.cliente.from('enquetes').update({ aberta }).eq('id', enqueteId));
  }

  private apagarEnqueteRemota(enqueteId: string): void {
    const e = this.acharNaPalestra(this.enquetesRemotas, enqueteId);
    if (!e) return;
    this.enquetesRemotas.set(e.codigo, (this.enquetesRemotas.get(e.codigo) || []).filter(x => x.id !== enqueteId));
    this.mudou$.next();
    if (!enqueteId.startsWith('tmp-')) {
      this.gravarPalestra(e.codigo, 'apagar enquete', this.supabase.cliente.from('enquetes').delete().eq('id', enqueteId));
    }
  }

  private lancarRapidaRemota(codigo: string, texto: string): PerguntaRapida {
    const lista = this.rapidasRemotas.get(codigo) || [];
    const abertas = lista.filter(p => p.aberta && !p.id.startsWith('tmp-')).map(p => p.id);
    lista.forEach(p => p.aberta = false);
    const nova: PerguntaRapida = { id: 'tmp-' + novoId(), codigo, texto: texto.slice(0, 200), sim: [], nao: [], aberta: true, criadoEm: Date.now() };
    this.rapidasRemotas.set(codigo, [nova, ...lista]);
    this.mudou$.next();
    // só uma no ar: encerra a anterior ANTES de lançar a nova (o banco exige)
    const sb = this.supabase.cliente;
    this.gravarPalestra(codigo, 'pergunta rápida', (async () => {
      if (abertas.length) {
        const r = await sb.from('perguntas_rapidas').update({ aberta: false }).in('id', abertas);
        if (r.error) return r;
      }
      return await sb.from('perguntas_rapidas').insert({ codigo, texto: nova.texto });
    })());
    return nova;
  }

  private responderRapidaRemota(id: string, resposta: 'sim' | 'nao'): void {
    const p = this.acharNaPalestra(this.rapidasRemotas, id);
    const eu = this.supabase.usuarioId;
    if (!p || !p.aberta || !eu || id.startsWith('tmp-')) return;
    p.sim = p.sim.filter(x => x !== eu);
    p.nao = p.nao.filter(x => x !== eu);
    (resposta === 'sim' ? p.sim : p.nao).push(eu);
    this.mudou$.next();
    this.gravarPalestra(p.codigo, 'resposta', this.supabase.cliente.from('rapida_respostas')
      .upsert({ pergunta_id: id, participante_id: eu, resposta, codigo: p.codigo }));
  }

  private encerrarRapidaRemota(id: string): void {
    const p = this.acharNaPalestra(this.rapidasRemotas, id);
    if (!p || id.startsWith('tmp-')) return;
    p.aberta = false;
    this.mudou$.next();
    this.gravarPalestra(p.codigo, 'encerrar pergunta',
      this.supabase.cliente.from('perguntas_rapidas').update({ aberta: false }).eq('id', id));
  }

  // ===================================================================
  // Publicações e stories no Supabase
  //  - feed de cada evento: carregado quando a tela pede
  //  - prontas do perfil + stories de hoje: carregados uma vez (são poucos)
  // ===================================================================

  private pubsRemotas = new Map<string, Publicacao[]>();
  private prontasRemotas: Publicacao[] = [];
  private storiesRemotos: Story[] = [];
  private canalSocial?: RealtimeChannel;
  private buscaSocial: any;
  /** Fica false se o script 007 ainda não rodou (aí segue no simulado). */
  private tabelasSociaisExistem = true;

  get socialNoSupabase(): boolean {
    return this.supabase.usar('social') && this.contasNoSupabase && this.tabelasSociaisExistem;
  }

  private garantirSocial(codigo?: string): void {
    if (!this.canalSocial) {
      const agendar = () => this.agendarBuscaSocial();
      let canal = this.supabase.cliente.channel('social');
      for (const tabela of ['publicacoes', 'publicacao_curtidas', 'stories', 'story_vistos']) {
        canal = canal.on('postgres_changes', { event: '*', schema: 'public', table: tabela }, agendar);
      }
      this.canalSocial = canal.subscribe();
      this.agendarBuscaSocial(0);
    }
    if (codigo && !this.pubsRemotas.has(codigo)) {
      this.pubsRemotas.set(codigo, []);
      this.agendarBuscaSocial(0);
    }
  }

  private agendarBuscaSocial(atraso = 200): void {
    clearTimeout(this.buscaSocial);
    this.buscaSocial = setTimeout(() => this.buscarSocial(), atraso);
  }

  private async buscarSocial(): Promise<void> {
    const sb = this.supabase.cliente;
    const codigos = [...this.pubsRemotas.keys()];
    // visualizações das publicações: consulta separada (se o script 042 não rodou, só fica sem o número)
    const vistosPub = sb.from('publicacao_vistos').select('publicacao_id, pessoa_id, codigo').limit(20000)
      .then(r => r, () => ({ data: null, error: true } as any));
    const [pubs, prontas, st] = await Promise.all([
      codigos.length
        ? sb.from('publicacoes').select('*, publicacao_curtidas(participante_id)').in('codigo', codigos).order('criado_em', { ascending: false })
        : Promise.resolve({ data: [], error: null } as any),
      // publicações do perfil (valem pra todos os eventos) — com as curtidas, senão o ❤️ "volta" depois de curtir
      sb.from('publicacoes').select('*, publicacao_curtidas(participante_id)').is('codigo', null).order('criado_em', { ascending: false }),
      sb.from('stories').select('*, story_vistos(pessoa_id)').order('criado_em', { ascending: true }),
    ]);
    const erro = pubs.error || prontas.error || st.error;
    if (erro) {
      if (erro.code === '42P01' || erro.code === 'PGRST205' || /does not exist|schema cache/i.test(erro.message)) {
        this.tabelasSociaisExistem = false;
        console.warn('[Supabase] tabelas de publicações/stories não existem (rode supabase/007_publicacoes_e_stories.sql). Seguindo no simulado.');
        this.zone.run(() => this.mudou$.next());
      } else {
        console.warn('[Supabase] erro ao buscar publicações/stories:', erro.message);
        codigos.forEach(c => this.marcarCarregado('social', c)); // (deu erro: libera a tela, sem skeleton infinito)
      }
      return;
    }
    const vp = await vistosPub;
    const vistosPorPub = new Map<string, string[]>();
    const vistosEvPorPub = new Map<string, Record<string, number>>();
    if (!vp.error) for (const v of vp.data || []) {
      vistosPorPub.set(v.publicacao_id, [...(vistosPorPub.get(v.publicacao_id) || []), v.pessoa_id]);
      if (v.codigo) {
        const m = vistosEvPorPub.get(v.publicacao_id) || {};
        m[v.codigo] = (m[v.codigo] || 0) + 1;
        vistosEvPorPub.set(v.publicacao_id, m);
      }
    }
    const paraPub = (x: any): Publicacao => ({
      id: x.id, codigo: x.codigo ?? '', autorId: x.autor_id, texto: x.texto, imagem: x.imagem || undefined, promo: x.promo,
      visivel: x.visivel !== false, tipos: x.tipos || undefined,
      curtidas: (x.publicacao_curtidas || []).map((c: any) => c.participante_id), criadoEm: Date.parse(x.criado_em),
      vistos: vistosPorPub.get(x.id) || [],
      vistosEvento: vistosEvPorPub.get(x.id) || {},
    });
    const porEvento = new Map<string, Publicacao[]>(codigos.map(c => [c, []]));
    for (const x of pubs.data || []) porEvento.get(x.codigo)?.push(paraPub(x));
    this.zone.run(() => {
      codigos.forEach(c => this.marcarCarregado('social', c));
      this.marcarCarregado('social', '');
      this.pubsRemotas = porEvento;
      this.prontasRemotas = (prontas.data || []).map(paraPub);
      this.storiesRemotos = (st.data || []).map((x: any) => ({
        id: x.id, autorId: x.autor_id, imagem: x.imagem || '', texto: x.texto || undefined, estilo: x.estilo || undefined,
        tipos: x.tipos || undefined, vistos: (x.story_vistos || []).map((v: any) => v.pessoa_id), criadoEm: Date.parse(x.criado_em),
      }));
      this.mudou$.next();
    });
  }

  private acharPublicacao(id: string): Publicacao | undefined {
    for (const lista of this.pubsRemotas.values()) {
      const p = lista.find(x => x.id === id);
      if (p) return p;
    }
    return this.prontasRemotas.find(x => x.id === id);
  }

  /** Mostra na hora (otimista), sobe a imagem pro Storage e grava. */
  private publicarRemoto(pub: Publicacao): Publicacao {
    pub.id = 'tmp-' + pub.id;
    if (pub.codigo) this.pubsRemotas.set(pub.codigo, [pub, ...(this.pubsRemotas.get(pub.codigo) || [])]);
    else this.prontasRemotas = [pub, ...this.prontasRemotas];
    this.mudou$.next();
    (async () => {
      const imagem = await this.paraLink(pub.imagem);
      const { error } = await this.supabase.cliente.from('publicacoes')
        .insert({ codigo: pub.codigo || null, texto: pub.texto, imagem: imagem ?? null });
      if (error) { this.avisarRecusa(error); console.warn('[Supabase] publicação recusada:', error.message); }
      this.agendarBuscaSocial(0);
    })();
    return pub;
  }

  private apagarPublicacaoRemota(id: string): void {
    for (const [c, lista] of this.pubsRemotas) this.pubsRemotas.set(c, lista.filter(x => x.id !== id));
    this.prontasRemotas = this.prontasRemotas.filter(x => x.id !== id);
    this.mudou$.next();
    if (id.startsWith('tmp-')) return;
    // a imagem fica no Storage: cópias publicadas em eventos usam o mesmo link
    this.supabase.cliente.from('publicacoes').delete().eq('id', id).then(({ error }) => {
      if (error) console.warn('[Supabase] publicação não apagada:', error.message);
      this.agendarBuscaSocial(0);
    });
  }

  private curtirPublicacaoRemota(id: string): void {
    const pub = this.acharPublicacao(id);
    const eu = this.supabase.usuarioId;
    if (!pub || !eu || id.startsWith('tmp-')) return;
    const jaCurti = pub.curtidas.includes(eu);
    pub.curtidas = jaCurti ? pub.curtidas.filter(x => x !== eu) : [...pub.curtidas, eu];
    this.mudou$.next();
    const consulta = jaCurti
      ? this.supabase.cliente.from('publicacao_curtidas').delete().eq('publicacao_id', id).eq('participante_id', eu)
      : this.supabase.cliente.from('publicacao_curtidas').insert({ publicacao_id: id, codigo: pub.codigo || null });
    consulta.then(({ error }) => {
      if (error) { this.avisarRecusa(error); console.warn('[Supabase] curtida recusada:', error.message); }
      this.agendarBuscaSocial(0);
    });
  }

  private criarStoryRemoto(s: Story): Story {
    s.id = 'tmp-' + s.id;
    this.storiesRemotos = [...this.storiesRemotos, s];
    this.mudou$.next();
    (async () => {
      const imagem = s.imagem ? await this.paraLink(s.imagem) : null;
      const linha: Record<string, any> = { imagem, texto: s.texto ?? null };
      if (s.estilo) linha['estilo'] = s.estilo;
      let { error } = await this.supabase.cliente.from('stories').insert(linha);
      // banco sem o script 029: grava sem o estilo (se tiver imagem)
      if (error && 'estilo' in linha && imagem && /estilo|schema cache|column/i.test(error.message)) {
        console.warn('[Supabase] estilo do story não gravado (rode o script 029):', error.message);
        delete linha['estilo'];
        ({ error } = await this.supabase.cliente.from('stories').insert(linha));
      }
      if (error) {
        this.avisarRecusa(error);
        console.warn('[Supabase] story recusado:', error.message);
        if (imagem) await this.supabase.apagarImagem(imagem);
      }
      this.agendarBuscaSocial(0);
    })();
    return s;
  }

  private verStoryRemoto(id: string): void {
    const s = this.storiesRemotos.find(x => x.id === id);
    const eu = this.supabase.usuarioId;
    if (!s || !eu || s.vistos.includes(eu) || id.startsWith('tmp-')) return;
    s.vistos = [...s.vistos, eu];
    this.supabase.cliente.from('story_vistos').upsert({ story_id: id, pessoa_id: eu }, { ignoreDuplicates: true })
      .then(({ error }) => { if (error) console.warn('[Supabase] visto não marcado:', error.message); });
  }

  private apagarStoryRemoto(id: string): void {
    const s = this.storiesRemotos.find(x => x.id === id);
    this.storiesRemotos = this.storiesRemotos.filter(x => x.id !== id);
    this.mudou$.next();
    if (!s || id.startsWith('tmp-')) return;
    this.supabase.cliente.from('stories').delete().eq('id', id).then(async ({ error }) => {
      if (error) console.warn('[Supabase] story não apagado:', error.message);
      else if (s.imagem) await this.supabase.apagarImagem(s.imagem); // a imagem do story é só dele
      this.agendarBuscaSocial(0);
    });
  }

  // ===================================================================
  // Fotos da galera no Supabase (as 40 mais novas de cada evento)
  // ===================================================================

  private fotosRemotas = new Map<string, FotoEvento[]>();
  private canaisFotos = new Map<string, RealtimeChannel>();
  private buscasFotos = new Map<string, any>();
  /** Fica false se o script 008 ainda não rodou (aí segue no simulado). */
  private tabelasDeFotosExistem = true;

  get fotosNoSupabase(): boolean {
    return this.supabase.usar('fotos') && this.contasNoSupabase && this.tabelasDeFotosExistem;
  }

  private garantirFotos(codigo: string): void {
    if (this.canaisFotos.has(codigo)) return;
    const agendar = () => this.agendarBuscaFotos(codigo);
    const filtro = `codigo=eq.${codigo}`;
    const canal = this.supabase.cliente.channel('fotos-' + codigo)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'fotos_evento', filter: filtro }, agendar)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'foto_vistos', filter: filtro }, agendar)
      .subscribe();
    this.canaisFotos.set(codigo, canal);
    this.agendarBuscaFotos(codigo, 0);
  }

  private agendarBuscaFotos(codigo: string, atraso = 200): void {
    clearTimeout(this.buscasFotos.get(codigo));
    this.buscasFotos.set(codigo, setTimeout(() => this.buscarFotos(codigo), atraso));
  }

  private async buscarFotos(codigo: string): Promise<void> {
    const { data, error } = await this.supabase.cliente.from('fotos_evento')
      .select('*, foto_vistos(pessoa_id)').eq('codigo', codigo).order('criado_em', { ascending: false }).limit(40);
    if (error) {
      if (error.code === '42P01' || error.code === 'PGRST205' || /does not exist|schema cache/i.test(error.message)) {
        this.tabelasDeFotosExistem = false;
        console.warn('[Supabase] tabela de fotos não existe (rode supabase/008_fotos_da_galera.sql). Seguindo no simulado.');
        this.zone.run(() => this.mudou$.next());
      } else {
        console.warn('[Supabase] erro ao buscar fotos:', error.message);
        this.marcarCarregado('fotos', codigo); // (deu erro: libera a tela, sem skeleton infinito)
      }
      return;
    }
    const lista: FotoEvento[] = (data || []).map((x: any) => ({
      id: x.id, codigo: x.codigo, participanteId: x.participante_id, nome: x.nome, imagem: x.imagem,
      vistos: (x.foto_vistos || []).map((v: any) => v.pessoa_id), criadoEm: Date.parse(x.criado_em),
    }));
    this.zone.run(() => {
      this.marcarCarregado('fotos', codigo);
      this.fotosRemotas.set(codigo, lista);
      this.mudou$.next();
    });
  }

  private acharFoto(id: string): FotoEvento | undefined {
    for (const lista of this.fotosRemotas.values()) {
      const f = lista.find(x => x.id === id);
      if (f) return f;
    }
    return undefined;
  }

  private enviarFotoRemota(codigo: string, p: Participante, imagem: string): FotoEvento {
    const f: FotoEvento = {
      id: 'tmp-' + novoId(), codigo, participanteId: this.supabase.usuarioId || p.id, nome: p.nome.trim().slice(0, 60),
      imagem, vistos: [], criadoEm: Date.now(),
    };
    this.fotosRemotas.set(codigo, [f, ...(this.fotosRemotas.get(codigo) || [])]);
    this.mudou$.next();
    (async () => {
      const link = await this.paraLink(imagem);
      const { error } = await this.supabase.cliente.from('fotos_evento').insert({ codigo, nome: f.nome, imagem: link });
      if (error) {
        this.avisarRecusa(error);
        console.warn('[Supabase] foto recusada:', error.message);
        await this.supabase.apagarImagem(link);
      }
      this.agendarBuscaFotos(codigo, 0);
    })();
    return f;
  }

  private verFotoRemota(id: string): void {
    const f = this.acharFoto(id);
    const eu = this.supabase.usuarioId;
    if (!f || !eu || f.vistos.includes(eu) || id.startsWith('tmp-')) return;
    f.vistos = [...f.vistos, eu];
    this.supabase.cliente.from('foto_vistos').upsert({ foto_id: id, pessoa_id: eu, codigo: f.codigo }, { ignoreDuplicates: true })
      .then(({ error }) => { if (error) console.warn('[Supabase] visto não marcado:', error.message); });
  }

  private apagarFotoRemota(id: string): void {
    const f = this.acharFoto(id);
    if (!f) return;
    this.fotosRemotas.set(f.codigo, (this.fotosRemotas.get(f.codigo) || []).filter(x => x.id !== id));
    this.mudou$.next();
    if (id.startsWith('tmp-')) return;
    this.supabase.cliente.from('fotos_evento').delete().eq('id', id).then(async ({ error }) => {
      if (error) console.warn('[Supabase] foto não apagada:', error.message);
      // o arquivo só some se foi a própria pessoa que mandou (a pasta é dela)
      else if (f.participanteId === this.supabase.usuarioId) await this.supabase.apagarImagem(f.imagem);
      this.agendarBuscaFotos(f.codigo, 0);
    });
  }

  // ===================================================================
  // Humor no Supabase: reações (chegam em rajada → entram direto pelo
  // tempo real, sem recarregar tudo), temas e sorteio
  // ===================================================================

  private reacoesRemotas = new Map<string, { recentes: Reacao[]; totais: Record<string, number>; minhas: number }>();
  private temasRemotos = new Map<string, Tema[]>();
  private sorteiosRemotos = new Map<string, Sorteio[]>();
  private canaisHumor = new Map<string, RealtimeChannel>();
  private buscasHumor = new Map<string, any>();
  /** Fica false se o script 009 ainda não rodou (aí segue no simulado). */
  private tabelasDeHumorExistem = true;

  get humorNoSupabase(): boolean {
    return this.supabase.usar('humor') && this.contasNoSupabase && this.tabelasDeHumorExistem;
  }

  private garantirHumor(codigo: string): void {
    if (this.canaisHumor.has(codigo)) return;
    this.reacoesRemotas.set(codigo, { recentes: [], totais: {}, minhas: 0 });
    const agendar = () => this.agendarBuscaHumor(codigo);
    const filtro = `codigo=eq.${codigo}`;
    let canal = this.supabase.cliente.channel('humor-' + codigo)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'reacoes', filter: filtro },
        (m: any) => this.zone.run(() => this.chegouReacao(codigo, m.new)));
    for (const tabela of ['temas', 'tema_votos', 'sorteios', 'sorteio_participantes']) {
      canal = canal.on('postgres_changes', { event: '*', schema: 'public', table: tabela, filter: filtro }, agendar);
    }
    canal.subscribe();
    this.canaisHumor.set(codigo, canal);
    this.agendarBuscaHumor(codigo, 0, true);
  }

  private agendarBuscaHumor(codigo: string, atraso = 150, comReacoes = false): void {
    clearTimeout(this.buscasHumor.get(codigo));
    this.buscasHumor.set(codigo, setTimeout(() => this.buscarHumor(codigo, comReacoes), atraso));
  }

  private async buscarHumor(codigo: string, comReacoes: boolean): Promise<void> {
    const sb = this.supabase.cliente;
    const desde = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const [t, s, rr, rs] = await Promise.all([
      sb.from('temas').select('*, tema_votos(participante_id)').eq('codigo', codigo),
      sb.from('sorteios').select('*, sorteio_participantes(participante_id, nome)').eq('codigo', codigo).order('criado_em', { ascending: false }),
      comReacoes ? sb.from('reacoes').select('*').eq('codigo', codigo).gte('criado_em', desde).order('criado_em', { ascending: false }).limit(1000)
        : Promise.resolve({ data: null, error: null } as any),
      comReacoes ? sb.rpc('resumo_reacoes', { p_codigo: codigo }) : Promise.resolve({ data: null, error: null } as any),
    ]);
    const erro = t.error || s.error || rr.error || rs.error;
    if (erro) {
      if (erro.code === '42P01' || erro.code === 'PGRST205' || erro.code === 'PGRST202' || /does not exist|schema cache/i.test(erro.message)) {
        this.tabelasDeHumorExistem = false;
        console.warn('[Supabase] tabelas do humor não existem (rode supabase/009_humor_e_sorteio.sql). Seguindo no simulado.');
        this.zone.run(() => this.mudou$.next());
      } else {
        console.warn('[Supabase] erro ao buscar humor/sorteio:', erro.message);
        this.marcarCarregado('humor', codigo); // (deu erro: libera a tela, sem skeleton infinito)
      }
      return;
    }
    this.zone.run(() => {
      this.marcarCarregado('humor', codigo);
      this.temasRemotos.set(codigo, (t.data || []).map((x: any) => ({
        id: x.id, codigo: x.codigo, participanteId: x.participante_id, nome: x.nome, texto: x.texto, usado: x.usado,
        votos: (x.tema_votos || []).map((v: any) => v.participante_id), criadoEm: Date.parse(x.criado_em),
      })));
      this.sorteiosRemotos.set(codigo, (s.data || []).map((x: any) => {
        const ps = x.sorteio_participantes || [];
        return {
          id: x.id, codigo: x.codigo, premio: x.premio, status: x.status,
          participantes: ps.map((p: any) => p.participante_id),
          nomes: Object.fromEntries([...ps.map((p: any) => [p.participante_id, p.nome]), ...(x.vencedor_id ? [[x.vencedor_id, x.vencedor_nome]] : [])]),
          vencedorId: x.vencedor_id || undefined, criadoEm: Date.parse(x.criado_em),
          sorteadoEm: x.sorteado_em ? Date.parse(x.sorteado_em) : undefined,
        } as Sorteio;
      }));
      if (comReacoes) {
        const totais: Record<string, number> = {};
        let minhas = 0;
        for (const r of rs.data || []) { totais[r.emoji] = Number(r.total); minhas += Number(r.minhas); }
        const recentes = (rr.data || []).reverse().map((x: any) => this.paraReacao(x));
        this.reacoesRemotas.set(codigo, { recentes, totais, minhas });
      }
      this.mudou$.next();
    });
  }

  private paraReacao(x: any): Reacao {
    return { id: String(x.id), codigo: x.codigo, participanteId: x.participante_id, emoji: x.emoji, criadoEm: Date.parse(x.criado_em) };
  }

  /** Reação nova pelo tempo real: a minha substitui a "otimista"; a dos outros entra e soma. */
  private chegouReacao(codigo: string, linha: any): void {
    const est = this.reacoesRemotas.get(codigo);
    if (!est) return;
    const r = this.paraReacao(linha);
    if (est.recentes.some(x => x.id === r.id)) return;
    const tmp = r.participanteId === this.supabase.usuarioId
      ? est.recentes.findIndex(x => x.id.startsWith('tmp-') && x.emoji === r.emoji) : -1;
    if (tmp >= 0) {
      est.recentes[tmp] = { ...r, criadoEm: est.recentes[tmp].criadoEm }; // mantém a hora local (a animação não pula)
    } else {
      est.recentes.push(r);
      est.totais[r.emoji] = (est.totais[r.emoji] || 0) + 1;
      if (r.participanteId === this.supabase.usuarioId) est.minhas++;
    }
    const corte = Date.now() - 60 * 60 * 1000;
    if (est.recentes.length > 1200) est.recentes = est.recentes.filter(x => x.criadoEm >= corte).slice(-1000);
    this.mudou$.next();
  }

  private reagirRemoto(codigo: string, emoji: string): void {
    this.garantirHumor(codigo);
    const est = this.reacoesRemotas.get(codigo)!;
    const r: Reacao = { id: 'tmp-' + novoId(), codigo, participanteId: this.supabase.usuarioId || '', emoji, criadoEm: Date.now() };
    est.recentes.push(r);
    est.totais[emoji] = (est.totais[emoji] || 0) + 1;
    est.minhas++;
    this.mudou$.next();
    this.supabase.cliente.from('reacoes').insert({ codigo, emoji }).then(({ error }) => {
      if (!error) return;
      // recusada (ex.: anti-spam): desfaz a otimista
      this.zone.run(() => {
        est.recentes = est.recentes.filter(x => x.id !== r.id);
        est.totais[emoji] = Math.max(0, (est.totais[emoji] || 1) - 1);
        est.minhas = Math.max(0, est.minhas - 1);
        this.mudou$.next();
      });
      this.avisarRecusa(error);
      if (!/muitas reações/i.test(error.message)) console.warn('[Supabase] reação recusada:', error.message);
    });
  }

  private gravarHumor(codigo: string, oQue: string, consulta: PromiseLike<{ error: any }>): void {
    consulta.then(({ error }) => {
      if (error) { this.avisarRecusa(error); console.warn(`[Supabase] ${oQue} recusado:`, error.message); }
      this.agendarBuscaHumor(codigo, 0);
    });
  }

  private acharNoHumor<T extends { id: string }>(mapa: Map<string, T[]>, id: string): T | undefined {
    for (const lista of mapa.values()) {
      const x = lista.find(i => i.id === id);
      if (x) return x;
    }
    return undefined;
  }

  private sugerirTemaRemoto(t: Tema): Tema {
    t.id = 'tmp-' + t.id;
    t.participanteId = this.supabase.usuarioId || t.participanteId;
    t.nome = t.nome.trim().slice(0, 60);
    t.texto = t.texto.slice(0, 140);
    this.temasRemotos.set(t.codigo, [...(this.temasRemotos.get(t.codigo) || []), t]);
    this.mudou$.next();
    this.gravarHumor(t.codigo, 'tema', this.supabase.cliente.from('temas').insert({ codigo: t.codigo, nome: t.nome, texto: t.texto }));
    return t;
  }

  private votarTemaRemoto(id: string): void {
    const t = this.acharNoHumor(this.temasRemotos, id);
    const eu = this.supabase.usuarioId;
    if (!t || !eu || id.startsWith('tmp-')) return;
    const jaVotei = t.votos.includes(eu);
    t.votos = jaVotei ? t.votos.filter(x => x !== eu) : [...t.votos, eu];
    this.mudou$.next();
    this.gravarHumor(t.codigo, 'voto no tema', jaVotei
      ? this.supabase.cliente.from('tema_votos').delete().eq('tema_id', id).eq('participante_id', eu)
      : this.supabase.cliente.from('tema_votos').insert({ tema_id: id, codigo: t.codigo }));
  }

  private marcarTemaUsadoRemoto(id: string, usado: boolean): void {
    const t = this.acharNoHumor(this.temasRemotos, id);
    if (!t || id.startsWith('tmp-')) return;
    t.usado = usado;
    this.mudou$.next();
    this.gravarHumor(t.codigo, 'tema usado', this.supabase.cliente.from('temas').update({ usado }).eq('id', id));
  }

  private criarSorteioRemoto(s: Sorteio): Sorteio {
    s.id = 'tmp-' + s.id;
    s.premio = s.premio.slice(0, 80);
    this.sorteiosRemotos.set(s.codigo, [s, ...(this.sorteiosRemotos.get(s.codigo) || [])]);
    this.mudou$.next();
    this.gravarHumor(s.codigo, 'sorteio', this.supabase.cliente.from('sorteios').insert({ codigo: s.codigo, premio: s.premio }));
    return s;
  }

  private participarSorteioRemoto(id: string, p: Participante): void {
    const s = this.acharNoHumor(this.sorteiosRemotos, id);
    const eu = this.supabase.usuarioId;
    if (!s || !eu || s.status !== 'aberto' || s.participantes.includes(eu) || id.startsWith('tmp-')) return;
    const nome = p.nome.trim().slice(0, 60);
    s.participantes = [...s.participantes, eu];
    s.nomes = { ...s.nomes, [eu]: nome };
    this.mudou$.next();
    this.gravarHumor(s.codigo, 'entrada no sorteio',
      this.supabase.cliente.from('sorteio_participantes').insert({ sorteio_id: id, nome, codigo: s.codigo }));
  }

  /** Quem sorteia é o servidor; o resultado chega pelo tempo real (e já atualizo aqui). */
  private sortearRemoto(id: string): Sorteio {
    const s = this.acharNoHumor(this.sorteiosRemotos, id) || this.erro('Sorteio não encontrado.');
    if (!s.participantes.length) this.erro('Ninguém entrou no sorteio ainda.');
    this.gravarHumor(s.codigo, 'sorteio', this.supabase.cliente.rpc('sortear', { p_sorteio: id }));
    return s;
  }

  private apagarSorteioRemoto(id: string): void {
    const s = this.acharNoHumor(this.sorteiosRemotos, id);
    if (!s) return;
    this.sorteiosRemotos.set(s.codigo, (this.sorteiosRemotos.get(s.codigo) || []).filter(x => x.id !== id));
    this.mudou$.next();
    if (!id.startsWith('tmp-')) this.gravarHumor(s.codigo, 'apagar sorteio', this.supabase.cliente.from('sorteios').delete().eq('id', id));
  }

  // ===================================================================
  // Participantes no Supabase
  // ===================================================================

  private participantesRemotos = new Map<string, Participante[]>();
  private canaisParticipantes = new Map<string, RealtimeChannel>();
  private buscasParticipantes = new Map<string, any>();
  /** Fica false se o script 012 ainda não rodou (aí segue no simulado/aparelho). */
  private tabelasDeParticipantesExistem = true;

  get participantesNoSupabase(): boolean {
    return this.supabase.usar('participantes') && this.contasNoSupabase && this.tabelasDeParticipantesExistem;
  }

  private garantirParticipantes(codigo: string): void {
    if (!codigo || this.canaisParticipantes.has(codigo)) return;
    const canal = this.supabase.cliente.channel('participantes-' + codigo)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'participantes', filter: `codigo=eq.${codigo}` },
        () => this.agendarBuscaParticipantes(codigo))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'moderadores', filter: `codigo=eq.${codigo}` },
        () => this.agendarBuscaParticipantes(codigo))
      .subscribe();
    this.canaisParticipantes.set(codigo, canal);
    this.agendarBuscaParticipantes(codigo, 0);
  }

  private agendarBuscaParticipantes(codigo: string, atraso = 250): void {
    clearTimeout(this.buscasParticipantes.get(codigo));
    this.buscasParticipantes.set(codigo, setTimeout(() => this.buscarParticipantes(codigo), atraso));
  }

  private async buscarParticipantes(codigo: string): Promise<void> {
    const sb = this.supabase.cliente;
    // o nascimento só volta pra própria pessoa e pro dono do evento (regra do banco)
    const [p, priv, mods] = await Promise.all([
      sb.from('participantes').select('*').eq('codigo', codigo),
      sb.from('participantes_privado').select('participante_id, nascimento').eq('codigo', codigo),
      sb.from('moderadores').select('usuario_id').eq('codigo', codigo),   // script 038 (sem ele: ninguém é moderador)
    ]);
    const erro = p.error || priv.error;
    if (erro) {
      if (erro.code === '42P01' || erro.code === 'PGRST205' || /does not exist|schema cache/i.test(erro.message)) {
        this.tabelasDeParticipantesExistem = false;
        console.warn('[Supabase] tabela de participantes não existe (rode supabase/012_participantes_e_cadastro.sql).');
      } else {
        console.warn('[Supabase] erro ao buscar participantes:', erro.message);
      }
      this.zone.run(() => this.mudou$.next());
      return;
    }
    const nasc = new Map<string, string>((priv.data || []).map((x: any) => [x.participante_id, x.nascimento]));
    const lista: Participante[] = (p.data || []).map((x: any) => ({
      id: x.participante_id, codigo: x.codigo, nome: x.nome, mesa: x.mesa, foto: x.foto || undefined, emoji: x.emoji || undefined,
      aceitouPrivacidade: true, aceitouEm: x.aceitou_em || undefined, criadoEm: Date.parse(x.criado_em),
      nascimento: nasc.get(x.participante_id), status: x.status, sincronizado: true,
      silenciadoAte: x.silenciado_ate ? Date.parse(x.silenciado_ate) : undefined,
      redes: x.redes && Object.keys(x.redes).length ? x.redes : undefined,
      semaforo: x.semaforo || undefined,
      bio: x.bio || undefined,
      handle: x.handle || undefined,
    }));
    this.zone.run(() => {
      this.marcarCarregado('participantes', codigo);
      this.atualizarModeradores(codigo, mods.error ? [] : (mods.data || []).map((x: any) => x.usuario_id));
      this.participantesRemotos.set(codigo, this.comPendente(codigo, lista));
      this.conferirMinhaParticipacao(codigo, lista);
      this.mudou$.next();
    });
  }

  /**
   * Minha participação (cache do aparelho) x banco:
   *  - já confirmada antes e sumiu do banco → o dono me excluiu: apaga o cache
   *  - nunca foi pro banco (entrei antes do script 012 / falhou) → envia agora
   *  - está no banco → atualiza o cache (status, etc.)
   */
  private conferirMinhaParticipacao(codigo: string, lista: Participante[]): void {
    const eu = this.supabase.usuarioId;
    const local = this.db.participantes.find(x => x.codigo === codigo && x.id === eu);
    if (!local) return;
    const remoto = lista.find(x => x.id === eu);
    if (remoto) {
      Object.assign(local, { status: remoto.status, sincronizado: true });
      this.gravar();
    } else if (local.sincronizado) {
      this.db.participantes = this.db.participantes.filter(x => x !== local);
      this.gravar();
    } else {
      this.enviarParticipante(local);
    }
  }

  private async enviarParticipante(p: Participante): Promise<void> {
    if (p.id !== this.supabase.usuarioId) return; // só a própria pessoa
    const foto = await this.paraLink(p.foto);
    const linha: Record<string, any> = {
      codigo: p.codigo, participante_id: p.id, nome: p.nome.trim().slice(0, 40), mesa: p.mesa ?? null,
      foto: foto && !foto.startsWith('data:') ? foto : null, emoji: p.emoji ?? null,
      aceitou_em: p.aceitouEm || new Date().toISOString(),
    };
    const extras: Record<string, any> = {};
    if (p.redes) extras['redes'] = limparRedes(p.redes);
    if (p.semaforo !== undefined) extras['semaforo'] = p.semaforo || null;
    if (p.bio !== undefined) extras['bio'] = (p.bio || '').trim().slice(0, 160) || null;
    if (p.handle !== undefined) extras['handle'] = p.handle || null;
    let { error } = await this.supabase.cliente.from('participantes').upsert({ ...linha, ...extras });
    // banco ainda sem a coluna "redes" (script 018 não rodou): salva o resto mesmo assim
    if (error && Object.keys(extras).length && /redes|semaforo|bio|handle|schema cache|column/i.test(error.message)) {
      console.warn('[Supabase] redes/semáforo não salvos (rode os scripts 018 e 021).');
      ({ error } = await this.supabase.cliente.from('participantes').upsert(linha));
    }
    if (error) {
      this.avisarRecusa(error);
      console.warn('[Supabase] participação não salva:', error.message);
      return;
    }
    if (p.nascimento) {
      const { error: e2 } = await this.supabase.cliente.from('participantes_privado')
        .upsert({ codigo: p.codigo, participante_id: p.id, nascimento: p.nascimento });
      if (e2) {
        console.warn('[Supabase] nascimento não salvo:', e2.message);
        // menor de idade: o banco recusou → desfaz a entrada no evento
        if (/18 anos|maior_de_idade/i.test(e2.message)) {
          await this.supabase.cliente.from('participantes').delete().eq('codigo', p.codigo).eq('participante_id', p.id);
          this.db.participantes = this.db.participantes.filter(x => !(x.codigo === p.codigo && x.id === p.id));
          this.gravar();
          this.avisarRecusa({ code: 'P0001', message: 'Só pode entrar no evento quem tem 18 anos ou mais.' });
          this.agendarBuscaParticipantes(p.codigo, 0);
          return;
        }
      }
    }
    const local = this.db.participantes.find(x => x.codigo === p.codigo && x.id === p.id);
    if (local) { local.sincronizado = true; this.gravar(); }
    this.agendarBuscaParticipantes(p.codigo, 0);
  }

  // ===================================================================
  // Mensagens privadas (entre pessoas do mesmo evento)
  // No Supabase cada um só recebe as suas (regra do banco, script 019).
  // ===================================================================

  private privadasRemotas = new Map<string, MensagemPrivada[]>();
  private canaisPrivadas = new Map<string, RealtimeChannel>();
  private buscasPrivadas = new Map<string, any>();
  private privadasLocais: MensagemPrivada[] = [];
  /** false = tabela não existe (script 019 não rodou). */
  tabelaDePrivadasExiste = true;

  private get privadasNoSupabase(): boolean {
    return this.participantesNoSupabase && this.tabelaDePrivadasExiste;
  }

  /** Todas as minhas mensagens privadas no evento (mandadas e recebidas), mais antigas primeiro. */
  privadas(codigo: string): MensagemPrivada[] {
    if (this.privadasNoSupabase) {
      this.garantirPrivadas(codigo);
      return [...(this.privadasRemotas.get(codigo) || [])];
    }
    return this.privadasLocais.filter(m => m.codigo === codigo);
  }

  // ---------------------------------------------- perfil salvo na conta
  private perfilSalvo: PerfilSalvo | null = null;
  private perfilSalvoDe = '';

  /** Perfil salvo da conta logada (nome, foto, redes, nascimento, semáforo). Sem conta: null. */
  async meuPerfilSalvo(): Promise<PerfilSalvo | null> {
    const uid = this.supabase.usuarioId;
    if (!this.supabase.temConta || !uid) return null;
    if (this.perfilSalvoDe === uid) return this.perfilSalvo;
    const { data, error } = await this.supabase.cliente.from('perfis_publico').select('*').eq('id', uid).maybeSingle();
    if (error) {
      console.warn('[Supabase] perfil salvo não carregou (rode o script 022):', error.message);
      return null;
    }
    this.perfilSalvoDe = uid;
    this.perfilSalvo = data ? {
      nome: data.nome || undefined, foto: data.foto || undefined, emoji: data.emoji || undefined,
      redes: data.redes && Object.keys(data.redes).length ? data.redes : undefined,
      nascimento: data.nascimento || undefined, semaforo: data.semaforo || undefined, bio: data.bio || undefined,
      handle: data.handle || undefined,
    } : null;
    return this.perfilSalvo;
  }

  /**
   * Guarda na conta o que a pessoa preencheu (vale pros próximos eventos).
   * Só os campos informados mudam. Sem conta: não faz nada.
   */
  async salvarPerfilSalvo(d: PerfilSalvo): Promise<void> {
    const uid = this.supabase.usuarioId;
    if (!this.supabase.temConta || !uid) return;
    // já mostra (topo, home do site…) enquanto a foto sobe
    if (this.perfilSalvoDe === uid || !this.perfilSalvoDe) {
      this.perfilSalvoDe = uid;
      this.perfilSalvo = { ...(this.perfilSalvo || {}), ...d } as PerfilSalvo;
      this.mudou$.next();
    }
    const foto = d.foto !== undefined ? await this.paraLink(d.foto) : undefined;
    const linha: Record<string, any> = { id: uid, atualizado_em: new Date().toISOString() };
    if (d.nome !== undefined) linha['nome'] = d.nome.trim().slice(0, 40) || null;
    if (d.foto !== undefined) linha['foto'] = foto && !foto.startsWith('data:') ? foto : null;
    if (d.emoji !== undefined) linha['emoji'] = d.emoji || null;
    if (d.redes !== undefined) linha['redes'] = limparRedes(d.redes || {});
    if (d.nascimento !== undefined) linha['nascimento'] = d.nascimento || null;
    if (d.semaforo !== undefined) linha['semaforo'] = d.semaforo || null;
    if (d.bio !== undefined) linha['bio'] = (d.bio || '').trim().slice(0, 160) || null;
    if (d.handle !== undefined) linha['handle'] = d.handle || null;
    if (d.aceite === 'S') linha['aceite'] = 'S';
    let { error } = await this.supabase.cliente.from('perfis_publico').upsert(linha);
    // banco ainda sem alguma coluna nova (scripts 023/025): salva o resto
    if (error && /bio|aceite|schema cache|column/i.test(error.message) && ('bio' in linha || 'aceite' in linha)) {
      console.warn('[Supabase] bio/aceite não gravados (rode os scripts 023 e 025):', error.message);
      delete linha['bio'];
      delete linha['aceite'];
      ({ error } = await this.supabase.cliente.from('perfis_publico').upsert(linha));
    }
    if (error) {
      // @ repetido: avisa quem chamou (a tela mostra a mensagem)
      if (/handle|duplicate|já está em uso/i.test(error.message) && 'handle' in linha) {
        throw new Error('Esse @ já está em uso. Escolha outro.');
      }
      console.warn('[Supabase] perfil salvo não gravado (rode o script 022):', error.message);
      return;
    }
    this.perfilSalvoDe = uid;
    this.perfilSalvo = { ...(this.perfilSalvo || {}), ...d, foto: linha['foto'] ?? this.perfilSalvo?.foto };
  }

  /**
   * Histórico: eventos em que a conta logada entrou (mais recentes primeiro),
   * com a mesa e quando entrou.
   */
  async meusEventosParticipados(): Promise<{ evento: Evento; mesa?: number; entrouEm: number }[]> {
    const uid = this.supabase.usuarioId;
    if (!this.supabase.temConta || !uid) return [];
    const { data, error } = await this.supabase.cliente.from('participantes')
      .select('codigo, mesa, criado_em').eq('participante_id', uid).order('criado_em', { ascending: false }).limit(200);
    if (error) {
      console.warn('[Supabase] histórico de eventos não carregou:', error.message);
      return [];
    }
    // os eventos já vêm carregados com o app (a tela refaz quando chegam)
    return (data || [])
      .map(l => ({ evento: this.evento(String(l.codigo))!, mesa: l.mesa ?? undefined, entrouEm: Date.parse(l.criado_em) }))
      .filter(x => !!x.evento);
  }

  /** O @ está livre? (confere no banco sem expor de quem é; sem o script 024, deixa passar) */
  async handleDisponivel(handle: string): Promise<boolean> {
    const { data, error } = await this.supabase.cliente.rpc('handle_disponivel', { p_handle: handle });
    if (error) return true;
    return data === true;
  }

  /** O perfil salvo já carregado (sem ir no banco), pra telas que só mostram. */
  get perfilSalvoAtual(): PerfilSalvo | null {
    return this.perfilSalvoDe === this.supabase.usuarioId ? this.perfilSalvo : null;
  }

  /** A participação mais recente deste aparelho (pra montar o perfil salvo ao criar a conta). */
  ultimaParticipacao(pessoaId: string): Participante | undefined {
    return this.db.participantes.filter(x => x.id === pessoaId).sort((a, b) => b.criadoEm - a.criadoEm)[0];
  }

  /** Semáforo de alguém no evento (só se o artista ligou o recurso). */
  semaforoDe(codigo: string, pessoaId: string): Semaforo | null {
    const ev = this.evento(String(codigo));
    if (!recursoLigado(ev, 'semaforo')) return null;
    return this.participante(pessoaId, String(codigo))?.semaforo || null;
  }

  /** Quantas mensagens recebidas ainda não li nesse evento (de quem eu não bloqueei). */
  naoLidas(codigo: string, eu: string): number {
    return this.privadas(codigo).filter(m => m.para === eu && !m.lida && !this.bloqueei(m.de)).length
      + this.mensagensArtista(codigo).filter(m => m.para === eu && !m.lida).length;
  }

  // ===================================================================
  // Chat da equipe (dono do evento + parceiros). Script 031.
  // ===================================================================
  private equipeRemotas = new Map<string, MensagemEquipe[]>();
  private canaisEquipe = new Map<string, RealtimeChannel>();
  private buscasEquipe = new Map<string, any>();
  private equipeLocais: MensagemEquipe[] = [];
  /** false = tabela não existe (script 031 não rodou). */
  tabelaEquipeExiste = true;

  private get equipeNoSupabase(): boolean {
    return this.contasNoSupabase && this.tabelaEquipeExiste;
  }

  /** Mensagens da equipe do evento, mais antigas primeiro. */
  mensagensEquipe(codigo: string): MensagemEquipe[] {
    if (this.equipeNoSupabase) {
      this.garantirEquipe(codigo);
      return [...(this.equipeRemotas.get(codigo) || [])];
    }
    return this.equipeLocais.filter(m => m.codigo === codigo);
  }

  enviarEquipe(codigo: string, de: Conta, texto: string): void {
    const t = texto.trim().slice(0, 500);
    if (!t) return;
    const m: MensagemEquipe = {
      id: 'tmp-' + novoId(), codigo, de: de.id, deNome: de.nome.trim().slice(0, 60) || 'Equipe', texto: t, criadoEm: Date.now(),
    };
    if (!this.equipeNoSupabase) {
      this.equipeLocais.push(m);
      this.mudou$.next();
      return;
    }
    this.equipeRemotas.set(codigo, [...(this.equipeRemotas.get(codigo) || []), m]);
    this.mudou$.next();
    this.supabase.cliente.from('mensagens_equipe').insert({ codigo, de_nome: m.deNome, texto: t }).then(({ error }) => {
      if (error) {
        console.warn('[Supabase] mensagem da equipe recusada:', error.message);
        this.avisarRecusa(/mensagens_equipe|schema cache|does not exist/i.test(error.message)
          ? { code: 'P0001', message: 'Pra usar o chat da equipe, rode o script supabase/031 no banco.' } : error);
      }
      this.agendarBuscaEquipe(codigo, 0);
    });
  }

  private garantirEquipe(codigo: string): void {
    if (this.canaisEquipe.has(codigo)) return;
    const canal = this.supabase.cliente
      .channel('equipe-' + codigo)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'mensagens_equipe', filter: 'codigo=eq.' + codigo },
        () => this.agendarBuscaEquipe(codigo))
      .subscribe();
    this.canaisEquipe.set(codigo, canal);
    this.agendarBuscaEquipe(codigo, 0);
  }

  private agendarBuscaEquipe(codigo: string, atraso = 150): void {
    clearTimeout(this.buscasEquipe.get(codigo));
    this.buscasEquipe.set(codigo, setTimeout(() => this.buscarEquipe(codigo), atraso));
  }

  private async buscarEquipe(codigo: string): Promise<void> {
    const { data, error } = await this.supabase.cliente.from('mensagens_equipe').select('*')
      .eq('codigo', codigo).order('criado_em', { ascending: true }).limit(300);
    if (error) {
      if (error.code === '42P01' || error.code === 'PGRST205' || /does not exist|schema cache/i.test(error.message)) {
        this.tabelaEquipeExiste = false;
        console.warn('[Supabase] tabela mensagens_equipe não existe (rode supabase/031).');
      } else {
        console.warn('[Supabase] chat da equipe:', error.message);
      }
      return;
    }
    const lista: MensagemEquipe[] = (data || []).map((x: any) => ({
      id: x.id, codigo: x.codigo, de: x.de, deNome: x.de_nome, texto: x.texto, criadoEm: Date.parse(x.criado_em),
    }));
    this.zone.run(() => {
      this.equipeRemotas.set(codigo, lista);
      this.mudou$.next();
    });
  }

  // ===================================================================
  // Mensagens do artista (dono do evento -> uma pessoa). Só de ida:
  // a pessoa lê, mas não responde. Script 030.
  // ===================================================================
  private artistaRemotas = new Map<string, MensagemArtista[]>();
  private canaisArtista = new Map<string, RealtimeChannel>();
  private buscasArtista = new Map<string, any>();
  private artistaLocais: MensagemArtista[] = [];
  /** false = tabela não existe (script 030 não rodou). */
  tabelaArtistaExiste = true;

  private get artistaNoSupabase(): boolean {
    return this.participantesNoSupabase && this.tabelaArtistaExiste;
  }

  /** Mensagens do artista que eu recebi (ou, sendo o artista, que mandei), mais antigas primeiro. */
  mensagensArtista(codigo: string): MensagemArtista[] {
    if (this.artistaNoSupabase) {
      this.garantirArtista(codigo);
      return [...(this.artistaRemotas.get(codigo) || [])];
    }
    return this.artistaLocais.filter(m => m.codigo === codigo);
  }

  enviarMensagemArtista(codigo: string, para: string, texto: string): void {
    const t = texto.trim().slice(0, 500);
    if (!t) return;
    const m: MensagemArtista = {
      id: 'tmp-' + novoId(), codigo, de: this.supabase.usuarioId || 'artista', para, texto: t, criadoEm: Date.now(), lida: false,
    };
    if (!this.artistaNoSupabase) {
      this.artistaLocais.push(m);
      this.mudou$.next();
      return;
    }
    this.artistaRemotas.set(codigo, [...(this.artistaRemotas.get(codigo) || []), m]);
    this.mudou$.next();
    this.supabase.cliente.from('mensagens_artista').insert({ codigo, para, texto: t }).then(({ error }) => {
      if (error) {
        console.warn('[Supabase] mensagem do artista recusada:', error.message);
        this.avisarRecusa(/mensagens_artista|schema cache|does not exist/i.test(error.message)
          ? { code: 'P0001', message: 'Pra mandar mensagem pra galera, rode o script supabase/030 no banco.' } : error);
      }
      this.agendarBuscaArtista(codigo, 0);
    });
  }

  marcarArtistaLidas(codigo: string, eu: string): void {
    const pendentes = this.mensagensArtista(codigo).filter(m => m.para === eu && !m.lida);
    if (!pendentes.length) return;
    pendentes.forEach(m => m.lida = true);
    this.mudou$.next();
    if (!this.artistaNoSupabase) return;
    const ids = pendentes.map(m => m.id).filter(id => !id.startsWith('tmp-'));
    if (!ids.length) return;
    this.supabase.cliente.from('mensagens_artista').update({ lida_em: new Date().toISOString() }).in('id', ids)
      .then(({ error }) => { if (error) console.warn('[Supabase] marcar lidas (artista):', error.message); });
  }

  private garantirArtista(codigo: string): void {
    if (this.canaisArtista.has(codigo)) return;
    const canal = this.supabase.cliente
      .channel('artista-' + codigo)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'mensagens_artista', filter: 'codigo=eq.' + codigo },
        () => this.agendarBuscaArtista(codigo))
      .subscribe();
    this.canaisArtista.set(codigo, canal);
    this.agendarBuscaArtista(codigo, 0);
  }

  private agendarBuscaArtista(codigo: string, atraso = 150): void {
    clearTimeout(this.buscasArtista.get(codigo));
    this.buscasArtista.set(codigo, setTimeout(() => this.buscarArtista(codigo), atraso));
  }

  private async buscarArtista(codigo: string): Promise<void> {
    const { data, error } = await this.supabase.cliente.from('mensagens_artista').select('*')
      .eq('codigo', codigo).order('criado_em', { ascending: true }).limit(500);
    if (error) {
      if (error.code === '42P01' || error.code === 'PGRST205' || /does not exist|schema cache/i.test(error.message)) {
        this.tabelaArtistaExiste = false;
        console.warn('[Supabase] tabela mensagens_artista não existe (rode supabase/030).');
      } else {
        console.warn('[Supabase] mensagens do artista:', error.message);
      }
      return;
    }
    const lista: MensagemArtista[] = (data || []).map((x: any) => ({
      id: x.id, codigo: x.codigo, de: x.de, para: x.para, texto: x.texto, criadoEm: Date.parse(x.criado_em), lida: !!x.lida_em,
    }));
    this.zone.run(() => {
      this.artistaRemotas.set(codigo, lista);
      this.mudou$.next();
    });
  }

  // ---------------------------------------------------------- envio sem sinal
  // Show lotado = internet ruim. Pedido, recado e mensagem que falham por falta de
  // sinal não somem: ficam guardados no aparelho e vão sozinhos quando a rede volta.
  private readonly CHAVE_FILA = 'cf-fila-envio';
  private fila: { tabela: string; codigo: string; linha: any; em: number }[] = [];
  private enviandoFila = false;
  private avisouSemSinal = 0;

  /** Quantas coisas estão esperando sinal pra sair. */
  get naFila(): number {
    return this.fila.length;
  }

  private iniciarFila(): void {
    try { this.fila = JSON.parse(localStorage.getItem(this.CHAVE_FILA) || '[]'); } catch { this.fila = []; }
    // o que ficou guardado há mais de 6 h já perdeu o sentido (o show acabou)
    this.fila = this.fila.filter(x => Date.now() - x.em < 6 * 3600_000);
    window.addEventListener('online', () => this.enviarFila());
    setInterval(() => { if (this.fila.length) this.enviarFila(); }, 15000);
    if (this.fila.length) setTimeout(() => this.enviarFila(), 3000);
  }

  private gravarFila(): void {
    try { localStorage.setItem(this.CHAVE_FILA, JSON.stringify(this.fila)); } catch { /* cheio */ }
  }

  /** Erro de rede (sem sinal / caiu) — diferente de o banco recusar. */
  private ehFaltaDeSinal(error: any): boolean {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
    return /failed to fetch|networkerror|network request failed|load failed|fetch failed|timeout|err_internet|err_network/i.test(String(error?.message || error || ''));
  }

  /** Insere; sem sinal, guarda na fila (a tela já mostrou o item na hora). */
  private inserirOuEnfileirar(tabela: string, codigo: string, linha: any, depois: (error: any) => void): void {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { this.enfileirar(tabela, codigo, linha); return; }
    Promise.resolve(this.supabase.cliente.from(tabela).insert(linha))
      .then(({ error }) => {
        if (error && this.ehFaltaDeSinal(error)) { this.enfileirar(tabela, codigo, linha); return; }
        depois(error);
      }, (e: any) => {
        if (this.ehFaltaDeSinal(e)) this.enfileirar(tabela, codigo, linha); else depois(e);
      });
  }

  private enfileirar(tabela: string, codigo: string, linha: any): void {
    this.fila.push({ tabela, codigo, linha, em: Date.now() });
    this.gravarFila();
    if (Date.now() - this.avisouSemSinal > 20000) {
      this.avisouSemSinal = Date.now();
      this.zone.run(() => this.envio.aviso('Sem sinal: guardamos e mandamos quando a internet voltar', 'aviso', { duracao: 4500 }));
    }
  }

  private async enviarFila(): Promise<void> {
    if (this.enviandoFila || !this.fila.length) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    this.enviandoFila = true;
    let foram = 0;
    try {
      while (this.fila.length) {
        const item = this.fila[0];
        let error: any = null;
        try { ({ error } = await this.supabase.cliente.from(item.tabela).insert(item.linha)); } catch (e) { error = e; }
        if (error && this.ehFaltaDeSinal(error)) break;   // ainda sem sinal: tenta depois
        this.fila.shift();
        this.gravarFila();
        if (error) { this.avisarRecusa(error); console.warn(`[Supabase] ${item.tabela} da fila recusado:`, error.message); continue; }
        foram++;
        if (item.tabela === 'pedidos') this.agendarBuscaPedidos(item.codigo, 0);
        else if (item.tabela === 'recados') this.agendarBuscaShow(item.codigo, 0);
        else if (item.tabela === 'mensagens') this.agendarBuscaPalestra(item.codigo, 0);
      }
    } finally {
      this.enviandoFila = false;
    }
    if (foram) this.zone.run(() => this.envio.aviso(foram === 1 ? 'Sinal voltou: enviamos o que estava guardado' : `Sinal voltou: ${foram} envios feitos`, 'sucesso'));
  }

  // ---------------------------------------------------------- LGPD: baixar meus dados
  /** Junta tudo que é da pessoa (perfil, participações, mensagens, fotos…) e baixa um arquivo .json. */
  async baixarMeusDados(): Promise<void> {
    const e = this.envio.enviando('Juntando seus dados…', { icone: 'download' });
    try {
      let dados: any;
      if (this.contasNoSupabase) {
        const { data, error } = await this.supabase.cliente.rpc('meus_dados');
        if (error) throw new Error(/function|schema cache/i.test(error.message) ? 'Rode o script 035 no Supabase pra liberar o download dos dados.' : error.message);
        dados = data;
      } else {
        dados = { aviso: 'modo simulado (dados só neste aparelho)', ...this.db };
      }
      const blob = new Blob([JSON.stringify(dados, null, 2)], { type: 'application/json' });
      const dia = new Date().toISOString().slice(0, 10);
      const nome = `connect-meus-dados-${dia}.json`;
      if (Capacitor.isNativePlatform()) {
        // no celular: salva no aparelho / abre o compartilhar do sistema
        if (await salvarOuCompartilhar(blob, nome) === 'cancelado') { e.erro('Download cancelado'); return; }
      } else {
        // no navegador: baixa o arquivo direto
        const url = URL.createObjectURL(blob);
        const a = Object.assign(document.createElement('a'), { href: url, download: nome });
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      }
      e.ok('Seus dados foram baixados');
    } catch (err: any) {
      e.erro(err?.message || 'Não deu pra baixar agora.');
    }
  }

  // ---------------------------------------------------------- denúncias
  /** Denuncia uma pessoa ou um conteúdo (vai pra aba Denúncias do /adm). Devolve se foi. */
  async denunciar(d: {
    codigo?: string; tipo: 'pessoa' | 'recado' | 'foto' | 'mensagem' | 'privada' | 'publicacao';
    denunciado: string; denunciadoNome?: string; alvoId?: string; alvoTexto?: string;
    motivo: 'spam' | 'ofensivo' | 'sexual' | 'violencia' | 'falso' | 'menor' | 'outro'; detalhe?: string;
  }): Promise<void> {
    if (!this.contasNoSupabase) return; // simulado: só finge
    const { error } = await this.supabase.cliente.from('denuncias').insert({
      denunciado: d.denunciado, denunciado_nome: (d.denunciadoNome || '').slice(0, 80) || null, codigo: d.codigo || null,
      tipo: d.tipo, alvo_id: d.alvoId && !d.alvoId.startsWith('tmp-') ? d.alvoId : null,
      alvo_texto: (d.alvoTexto || '').slice(0, 600) || null, motivo: d.motivo, detalhe: (d.detalhe || '').trim().slice(0, 500) || null,
    });
    if (!error) return;
    if (error.code === '23505') return; // já tinha denunciado isso: tudo certo
    if (/does not exist|schema cache|denuncias/i.test(error.message)) this.erro('Rode o script 033 no Supabase pra poder denunciar.');
    if (/uuid/i.test(error.message)) this.erro('Não deu pra denunciar essa pessoa.');
    this.erro(error.message);
  }

  // ---------------------------------------------------------- seguir artista
  private seguidos = new Set<string>();
  private seguidosCarregados = false;
  private seguidosDe = '';
  private totaisSeguidores = new Map<string, { n: number; em: number }>();

  /** Eu sigo essa conta (artista / bar)? */
  sigo(contaId: string | undefined): boolean {
    this.garantirSeguidos();
    return !!contaId && this.seguidos.has(contaId);
  }

  /** Contas que eu sigo. */
  contasQueSigo(): string[] {
    this.garantirSeguidos();
    return [...this.seguidos];
  }

  private garantirSeguidos(): void {
    // recarrega quando troca de conta (entrou / saiu)
    const dono = this.contasNoSupabase ? (this.supabase.usuario?.id || '') : 'local';
    if (this.seguidosCarregados && this.seguidosDe === dono) return;
    this.seguidosCarregados = true;
    this.seguidosDe = dono;
    this.seguidos = new Set();
    if (!this.contasNoSupabase) {
      try { this.seguidos = new Set(JSON.parse(localStorage.getItem('cf-seguindo') || '[]')); } catch { /* nada */ }
      return;
    }
    const u = this.supabase.usuario;
    if (!u || u.is_anonymous) return;
    this.supabase.cliente.from('seguindo').select('conta_id').then(({ data, error }) => {
      if (error) { console.warn('[Supabase] seguindo não carregado (rode o script 034):', error.message); return; }
      this.zone.run(() => {
        this.seguidos = new Set((data || []).map((x: any) => x.conta_id));
        this.mudou$.next();
      });
    });
  }

  /** Recarrega quem eu sigo (trocou de conta). */
  esquecerSeguidos(): void {
    this.seguidosCarregados = false;
    this.seguidos.clear();
  }

  /** Quantas pessoas seguem a conta (número público). */
  totalSeguidores(contaId: string | undefined): number {
    if (!contaId) return 0;
    const t = this.totaisSeguidores.get(contaId);
    if (this.contasNoSupabase && (!t || Date.now() - t.em > 60000) && ehUuid(contaId)) {
      this.totaisSeguidores.set(contaId, { n: t?.n || 0, em: Date.now() });
      this.supabase.cliente.rpc('total_seguidores', { p_conta: contaId }).then(({ data, error }) => {
        if (error) return;
        this.zone.run(() => { this.totaisSeguidores.set(contaId, { n: Number(data) || 0, em: Date.now() }); this.mudou$.next(); });
      });
    }
    return t?.n || 0;
  }

  /** Seguir / deixar de seguir. */
  async seguir(contaId: string, seguir: boolean): Promise<void> {
    if (!this.exigirConta()) return;
    this.garantirSeguidos();
    const ajusta = (d: number) => {
      const t = this.totaisSeguidores.get(contaId);
      if (t) t.n = Math.max(0, t.n + d);
    };
    if (seguir) this.seguidos.add(contaId); else this.seguidos.delete(contaId);
    ajusta(seguir ? 1 : -1);
    this.mudou$.next();
    if (!this.contasNoSupabase) {
      try { localStorage.setItem('cf-seguindo', JSON.stringify([...this.seguidos])); } catch { /* cheio */ }
      return;
    }
    const { error } = seguir
      ? await this.supabase.cliente.from('seguindo').upsert({ conta_id: contaId })
      : await this.supabase.cliente.from('seguindo').delete().eq('conta_id', contaId);
    if (error) {
      if (seguir) this.seguidos.delete(contaId); else this.seguidos.add(contaId);
      ajusta(seguir ? -1 : 1);
      this.mudou$.next();
      this.erro(/does not exist|schema cache|seguindo/i.test(error.message) ? 'Rode o script 034 no Supabase pra poder seguir.' : error.message);
    }
  }

  /** Próximos eventos (hoje em diante, não finalizados) de quem eu sigo. */
  proximosDeQuemSigo(): Evento[] {
    const sigo = new Set(this.contasQueSigo());
    if (!sigo.size) return [];
    const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    const dia = (e: Evento) => e.data ? new Date(e.data + 'T00:00:00').getTime() : 0;
    return this.eventosTodos()
      .filter(e => (sigo.has(e.donoId) || e.parceiros.some(p => sigo.has(p))) && !e.encerradoEm && (!e.data || dia(e) >= hoje.getTime()))
      .sort((a, b) => (dia(a) - dia(b)) || String(a.hora || '').localeCompare(String(b.hora || '')));
  }

  // ---------------------------------------------------------- bloqueio
  /** Tira da lista o que veio de quem eu bloqueei (vale no mural, chat e fotos). */
  private semBloqueados<T>(lista: T[], autor: (x: T) => string): T[] {
    this.garantirBloqueios();
    if (!this.bloqueados.size) return [...lista];
    return lista.filter(x => !this.bloqueados.has(autor(x)));
  }

  /** Pessoas que eu bloqueei no privado (vale em todos os eventos). */
  private bloqueados = new Set<string>();
  private bloqueiosCarregados = false;

  /** Eu bloqueei essa pessoa? */
  bloqueei(pessoaId: string): boolean {
    this.garantirBloqueios();
    return this.bloqueados.has(pessoaId);
  }

  /** Lista de quem eu bloqueei (Configurações e privacidade). */
  meusBloqueados(): string[] {
    this.garantirBloqueios();
    return [...this.bloqueados];
  }

  private garantirBloqueios(): void {
    if (this.bloqueiosCarregados || !this.privadasNoSupabase) return;
    this.bloqueiosCarregados = true;
    this.supabase.cliente.from('bloqueios_privado').select('bloqueado').then(({ data, error }) => {
      if (error) {
        console.warn('[Supabase] bloqueios não carregados (rode o script 020):', error.message);
        return;
      }
      this.zone.run(() => {
        this.bloqueados = new Set((data || []).map((x: any) => x.bloqueado));
        this.mudou$.next();
      });
    });
  }

  /** Bloqueia (ou desbloqueia) alguém no privado. */
  async bloquearNoPrivado(codigo: string, pessoaId: string, bloquear: boolean): Promise<void> {
    if (bloquear) this.bloqueados.add(pessoaId); else this.bloqueados.delete(pessoaId);
    this.mudou$.next();
    if (!this.privadasNoSupabase) return;
    const { error } = bloquear
      ? await this.supabase.cliente.from('bloqueios_privado').upsert({ bloqueado: pessoaId, codigo })
      : await this.supabase.cliente.from('bloqueios_privado').delete().eq('bloqueado', pessoaId);
    if (error) {
      if (bloquear) this.bloqueados.delete(pessoaId); else this.bloqueados.add(pessoaId);
      this.mudou$.next();
      this.erro(/does not exist|schema cache|bloqueios_privado/i.test(error.message)
        ? 'Rode o script 020 no Supabase pra poder bloquear pessoas.' : error.message);
    }
  }

  enviarPrivada(codigo: string, de: Participante, para: string, texto: string): void {
    if (!this.exigirConta()) return undefined as any; // anônimo só vê
    const t = texto.trim().slice(0, 500);
    if (!t) return;
    const m: MensagemPrivada = {
      id: 'tmp-' + novoId(), codigo, de: this.supabase.usuarioId || de.id, para, deNome: de.nome.trim().slice(0, 60),
      texto: t, criadoEm: Date.now(), lida: false,
    };
    if (!this.privadasNoSupabase) {
      this.privadasLocais.push(m);
      this.mudou$.next();
      return;
    }
    this.privadasRemotas.set(codigo, [...(this.privadasRemotas.get(codigo) || []), m]);
    this.mudou$.next();
    this.supabase.cliente.from('mensagens_privadas').insert({ codigo, para, de_nome: m.deNome, texto: t })
      .then(({ error }) => {
        if (error) { this.avisarRecusa(error); console.warn('[Supabase] mensagem privada recusada:', error.message); }
        this.agendarBuscaPrivadas(codigo, 0);
      });
  }

  /** Abri a conversa: marca como lidas as que a outra pessoa me mandou. */
  marcarPrivadasLidas(codigo: string, eu: string, outro: string): void {
    const pendentes = this.privadas(codigo).filter(m => m.para === eu && m.de === outro && !m.lida);
    if (!pendentes.length) return;
    if (!this.privadasNoSupabase) {
      pendentes.forEach(m => m.lida = true);
      this.mudou$.next();
      return;
    }
    const lista = this.privadasRemotas.get(codigo) || [];
    lista.forEach(m => { if (m.para === eu && m.de === outro) m.lida = true; });
    this.mudou$.next();
    this.supabase.cliente.from('mensagens_privadas').update({ lida_em: new Date().toISOString() })
      .eq('codigo', codigo).eq('para', eu).eq('de', outro).is('lida_em', null)
      .then(({ error }) => { if (error) console.warn('[Supabase] não marcou como lida:', error.message); });
  }

  private garantirPrivadas(codigo: string): void {
    if (this.canaisPrivadas.has(codigo)) return;
    const agendar = () => this.agendarBuscaPrivadas(codigo);
    const canal = this.supabase.cliente.channel('privadas-' + codigo)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'mensagens_privadas', filter: 'codigo=eq.' + codigo }, agendar)
      .subscribe();
    this.canaisPrivadas.set(codigo, canal);
    this.agendarBuscaPrivadas(codigo, 0);
  }

  private agendarBuscaPrivadas(codigo: string, atraso = 200): void {
    clearTimeout(this.buscasPrivadas.get(codigo));
    this.buscasPrivadas.set(codigo, setTimeout(() => this.buscarPrivadas(codigo), atraso));
  }

  private async buscarPrivadas(codigo: string): Promise<void> {
    const { data, error } = await this.supabase.cliente.from('mensagens_privadas')
      .select('*').eq('codigo', codigo).order('criado_em', { ascending: true }).limit(500);
    if (error) {
      if (error.code === '42P01' || error.code === 'PGRST205' || /does not exist|schema cache/i.test(error.message)) {
        this.tabelaDePrivadasExiste = false;
        console.warn('[Supabase] tabela de mensagens privadas não existe (rode supabase/019_recursos_e_privado.sql).');
      } else {
        console.warn('[Supabase] erro ao buscar mensagens privadas:', error.message);
      }
      this.zone.run(() => this.mudou$.next());
      return;
    }
    const lista: MensagemPrivada[] = (data || []).map((x: any) => ({
      id: x.id, codigo: x.codigo, de: x.de, para: x.para, deNome: x.de_nome, texto: x.texto,
      criadoEm: Date.parse(x.criado_em), lida: !!x.lida_em,
    }));
    this.zone.run(() => {
      this.privadasRemotas.set(codigo, lista);
      this.mudou$.next();
    });
  }

  // ===================================================================
  // Chamar o garçom (show com mesa) — script 027
  // O parceiro liga o atendimento; quem está na mesa chama; a equipe atende.
  // ===================================================================

  private garcomAtivos = new Map<string, Set<string>>();          // codigo -> parceiros com garçom ligado
  private chamadosRemotos = new Map<string, ChamadoGarcom[]>();
  private canaisGarcom = new Map<string, RealtimeChannel>();
  private buscasGarcom = new Map<string, any>();
  private chamadosLocais: ChamadoGarcom[] = [];
  /** false = tabelas não existem (script 027 não rodou). */
  tabelaDeGarcomExiste = true;

  private get garcomNoSupabase(): boolean {
    return this.participantesNoSupabase && this.tabelaDeGarcomExiste;
  }

  /** Algum parceiro ligou o garçom neste evento? */
  garcomAtivo(codigo: string): boolean {
    this.garantirGarcom(codigo);
    return (this.garcomAtivos.get(codigo)?.size || 0) > 0;
  }

  /** Eu (parceiro/dono logado) liguei o garçom neste evento? */
  garcomLigadoPorMim(codigo: string): boolean {
    this.garantirGarcom(codigo);
    const eu = this.supabase.usuarioId || 'local';
    return !!this.garcomAtivos.get(codigo)?.has(eu);
  }

  /** Parceiro liga/desliga o atendimento de garçom no evento. */
  async ligarGarcom(codigo: string, ativo: boolean): Promise<void> {
    const eu = this.supabase.usuarioId || 'local';
    const set = new Set(this.garcomAtivos.get(codigo) || []);
    if (ativo) set.add(eu); else set.delete(eu);
    this.garcomAtivos.set(codigo, set);
    this.mudou$.next();
    if (!this.garcomNoSupabase) return;
    const { error } = await this.supabase.cliente.from('garcom_evento')
      .upsert({ codigo, parceiro_id: eu, ativo, atualizado_em: new Date().toISOString() });
    if (error) {
      if (ativo) set.delete(eu); else set.add(eu);
      this.mudou$.next();
      throw new Error(/does not exist|schema cache|garcom_evento/i.test(error.message)
        ? 'Rode o script 027 no Supabase pra ligar o garçom.' : error.message);
    }
  }

  /** Chamados do evento (equipe vê todos; a pessoa, os dela), mais novos primeiro. */
  chamadosGarcom(codigo: string): ChamadoGarcom[] {
    if (this.garcomNoSupabase) {
      this.garantirGarcom(codigo);
      return [...(this.chamadosRemotos.get(codigo) || [])];
    }
    return this.chamadosLocais.filter(c => c.codigo === codigo).sort((a, b) => b.criadoEm - a.criadoEm);
  }

  /** Meu chamado em andamento (aberto ou a caminho), se tiver. */
  meuChamadoAberto(codigo: string, eu: string): ChamadoGarcom | undefined {
    return this.chamadosGarcom(codigo).find(c => c.participanteId === eu && (c.status === 'aberto' || c.status === 'a_caminho'));
  }

  /** Participante chama o garçom na mesa dele. */
  async chamarGarcom(codigo: string, p: Participante, pedido = ''): Promise<void> {
    if (!this.exigirConta()) return;
    if (!p.mesa) throw new Error('Escolha sua mesa no perfil para chamar o garçom.');
    const c: ChamadoGarcom = {
      id: 'tmp-' + novoId(), codigo, participanteId: this.supabase.usuarioId || p.id, nome: p.nome.trim().slice(0, 60),
      mesa: p.mesa, pedido: pedido.trim().slice(0, 140) || undefined, status: 'aberto', criadoEm: Date.now(),
    };
    if (!this.garcomNoSupabase) {
      this.chamadosLocais.push(c);
      this.mudou$.next();
      return;
    }
    this.chamadosRemotos.set(codigo, [c, ...(this.chamadosRemotos.get(codigo) || [])]);
    this.mudou$.next();
    const { error } = await this.supabase.cliente.from('chamados_garcom')
      .insert({ codigo, nome: c.nome, mesa: c.mesa, pedido: c.pedido || null });
    this.agendarBuscaGarcom(codigo, 0);
    if (error) {
      this.chamadosRemotos.set(codigo, (this.chamadosRemotos.get(codigo) || []).filter(x => x.id !== c.id));
      this.mudou$.next();
      throw new Error(/row-level|policy/i.test(error.message)
        ? 'O garçom não está atendendo por aqui agora.' : error.message);
    }
  }

  /** Muda o andamento: equipe (a caminho / atendido) ou a pessoa (cancelar). */
  async mudarChamado(codigo: string, id: string, status: StatusChamado): Promise<void> {
    const lista = this.garcomNoSupabase ? (this.chamadosRemotos.get(codigo) || []) : this.chamadosLocais;
    const c = lista.find(x => x.id === id);
    const antes = c?.status;
    if (c) c.status = status;
    this.mudou$.next();
    if (!this.garcomNoSupabase || id.startsWith('tmp-')) return;
    const { error } = await this.supabase.cliente.from('chamados_garcom').update({ status }).eq('id', id);
    if (error) {
      if (c && antes) c.status = antes;
      this.mudou$.next();
      throw new Error(error.message);
    }
  }

  private garantirGarcom(codigo: string): void {
    if (!this.garcomNoSupabase || this.canaisGarcom.has(codigo)) return;
    const agendar = () => this.agendarBuscaGarcom(codigo);
    const filtro = 'codigo=eq.' + codigo;
    const canal = this.supabase.cliente.channel('garcom-' + codigo)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'garcom_evento', filter: filtro }, agendar)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chamados_garcom', filter: filtro }, agendar)
      .subscribe();
    this.canaisGarcom.set(codigo, canal);
    this.agendarBuscaGarcom(codigo, 0);
  }

  private agendarBuscaGarcom(codigo: string, atraso = 200): void {
    clearTimeout(this.buscasGarcom.get(codigo));
    this.buscasGarcom.set(codigo, setTimeout(() => this.buscarGarcom(codigo), atraso));
  }

  private async buscarGarcom(codigo: string): Promise<void> {
    const sb = this.supabase.cliente;
    const [g, c] = await Promise.all([
      sb.from('garcom_evento').select('parceiro_id, ativo').eq('codigo', codigo),
      sb.from('chamados_garcom').select('*').eq('codigo', codigo).order('criado_em', { ascending: false }).limit(200),
    ]);
    const erro = g.error || c.error;
    if (erro) {
      if (erro.code === '42P01' || erro.code === 'PGRST205' || /does not exist|schema cache/i.test(erro.message)) {
        this.tabelaDeGarcomExiste = false;
        console.warn('[Supabase] tabelas do garçom não existem (rode supabase/027_chamar_garcom.sql).');
      } else {
        console.warn('[Supabase] erro ao buscar o garçom:', erro.message);
      }
      this.zone.run(() => this.mudou$.next());
      return;
    }
    const ativos = new Set((g.data || []).filter((x: any) => x.ativo).map((x: any) => x.parceiro_id as string));
    const lista: ChamadoGarcom[] = (c.data || []).map((x: any) => ({
      id: x.id, codigo: x.codigo, participanteId: x.participante_id, nome: x.nome, mesa: x.mesa,
      pedido: x.pedido || undefined, status: x.status, criadoEm: Date.parse(x.criado_em),
    }));
    this.zone.run(() => {
      this.garcomAtivos.set(codigo, ativos);
      this.chamadosRemotos.set(codigo, lista);
      this.mudou$.next();
    });
  }

  // ===================================================================
  // Reações (❤️🔥😂😮👏🙌) em publicações, stories e fotos — script 029
  // Uma reação por pessoa por conteúdo (dá pra trocar ou tirar).
  // ===================================================================

  /** "alvo:id" -> (pessoa -> emoji) */
  private reacoesMapa = new Map<string, Map<string, string>>();
  private reacoesPendentes = new Set<string>();
  private buscaReacoes: any;
  private canalReacoes?: RealtimeChannel;
  /** false = tabela não existe (script 029 não rodou): reações ficam só no aparelho. */
  tabelaDeReacoesExiste = true;

  private get reacoesNoSupabase(): boolean {
    return this.supabase.conectado && this.tabelaDeReacoesExiste;
  }

  private chaveReacao(alvo: AlvoReacao, id: string): string {
    return alvo + ':' + id;
  }

  /** Resumo das reações: emojis mais usados primeiro. */
  reacoesResumo(alvo: AlvoReacao, id: string): { emoji: string; qtd: number }[] {
    const mapa = this.mapaReacoes(alvo, id);
    const cont = new Map<string, number>();
    for (const e of mapa.values()) cont.set(e, (cont.get(e) || 0) + 1);
    return [...cont.entries()].map(([emoji, qtd]) => ({ emoji, qtd })).sort((a, b) => b.qtd - a.qtd);
  }

  totalReacoesDe(alvo: AlvoReacao, id: string): number {
    return this.mapaReacoes(alvo, id).size;
  }

  minhaReacao(alvo: AlvoReacao, id: string): string | null {
    const eu = this.supabase.usuarioId || 'local';
    return this.mapaReacoes(alvo, id).get(eu) || null;
  }

  /** Reage (mesmo emoji de novo = tira a reação). */
  reagirConteudo(alvo: AlvoReacao, id: string, emoji: string): void {
    if (!this.exigirConta()) return;
    const eu = this.supabase.usuarioId || 'local';
    const mapa = this.mapaReacoes(alvo, id);
    const antes = mapa.get(eu) || null;
    const tirar = antes === emoji;
    if (tirar) mapa.delete(eu); else mapa.set(eu, emoji);
    this.mudou$.next();
    if (!this.reacoesNoSupabase || !ehUuid(id)) return;
    const sb = this.supabase.cliente.from('reacoes_conteudo');
    const pedido = tirar
      ? sb.delete().eq('alvo', alvo).eq('alvo_id', id).eq('pessoa_id', eu)
      : sb.upsert({ alvo, alvo_id: id, pessoa_id: eu, emoji, criado_em: new Date().toISOString() });
    pedido.then(({ error }) => {
      if (!error) return;
      if (antes) mapa.set(eu, antes); else mapa.delete(eu);
      this.zone.run(() => this.mudou$.next());
      if (/does not exist|schema cache/i.test(error.message)) {
        this.tabelaDeReacoesExiste = false;
        console.warn('[Supabase] reações só no aparelho (rode supabase/029_reacoes_e_estilo_story.sql).');
      } else {
        this.avisarRecusa(error);
      }
    });
  }

  private mapaReacoes(alvo: AlvoReacao, id: string): Map<string, string> {
    const k = this.chaveReacao(alvo, id);
    let mapa = this.reacoesMapa.get(k);
    if (!mapa) {
      mapa = new Map();
      this.reacoesMapa.set(k, mapa);
      if (this.reacoesNoSupabase && ehUuid(id)) {
        this.reacoesPendentes.add(k);
        clearTimeout(this.buscaReacoes);
        this.buscaReacoes = setTimeout(() => this.buscarReacoes(), 120);
      }
    }
    return mapa;
  }

  private async buscarReacoes(): Promise<void> {
    const chaves = [...this.reacoesPendentes];
    this.reacoesPendentes.clear();
    if (!chaves.length) return;
    this.garantirCanalReacoes();
    const ids = [...new Set(chaves.map(k => k.split(':')[1]))];
    const { data, error } = await this.supabase.cliente.from('reacoes_conteudo')
      .select('alvo, alvo_id, pessoa_id, emoji').in('alvo_id', ids).limit(5000);
    if (error) {
      if (/does not exist|schema cache/i.test(error.message)) {
        this.tabelaDeReacoesExiste = false;
        console.warn('[Supabase] tabela de reações não existe (rode supabase/029_reacoes_e_estilo_story.sql).');
      }
      return;
    }
    this.zone.run(() => {
      for (const k of chaves) this.reacoesMapa.get(k)?.clear();
      for (const r of data || []) {
        const k = this.chaveReacao(r.alvo, r.alvo_id);
        if (!this.reacoesMapa.has(k)) this.reacoesMapa.set(k, new Map());
        this.reacoesMapa.get(k)!.set(r.pessoa_id, r.emoji);
      }
      this.mudou$.next();
    });
  }

  /** Ao vivo: aplica direto o que mudou (sem buscar tudo de novo). */
  private garantirCanalReacoes(): void {
    if (this.canalReacoes) return;
    this.canalReacoes = this.supabase.cliente.channel('reacoes-conteudo')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reacoes_conteudo' }, (p: any) => {
        const r = p.eventType === 'DELETE' ? p.old : p.new;
        if (!r?.alvo || !r?.alvo_id) return;
        const mapa = this.reacoesMapa.get(this.chaveReacao(r.alvo, r.alvo_id));
        if (!mapa) return; // ninguém nesta tela está olhando esse conteúdo
        this.zone.run(() => {
          if (p.eventType === 'DELETE') mapa.delete(r.pessoa_id); else mapa.set(r.pessoa_id, r.emoji);
          this.mudou$.next();
        });
      })
      .subscribe();
  }

  // ===================================================================
  // util
  // ===================================================================

  private alternar(lista: string[], id: string): string[] {
    return lista.includes(id) ? lista.filter(x => x !== id) : [...lista, id];
  }
}

/** É um id do banco (uuid)? (ids "tmp-…" e do modo simulado não vão pro Supabase) */
function ehUuid(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

/** Redes: só textos curtos e sem espaços nas pontas; tira as vazias. */
function limparRedes(r: Record<string, any>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(r || {})) {
    const t = String(v ?? '').trim().slice(0, 150);
    if (t) out[k] = t;
  }
  return out;
}

/** Recado fixado primeiro; o resto do mais novo pro mais antigo. */
function ordenarRecados(lista: Recado[]): Recado[] {
  return lista.sort((a, b) => (b.fixadoEm || 0) - (a.fixadoEm || 0) || b.criadoEm - a.criadoEm);
}

/** Baixa a imagem antes de trocar na tela (assim a foto nova não pisca em branco). Desiste em 5 s. */
function preCarregar(url: string | undefined): Promise<void> {
  if (!url || url.startsWith('data:')) return Promise.resolve();
  return new Promise(res => {
    const img = new Image();
    const fim = () => res();
    img.onload = fim;
    img.onerror = fim;
    setTimeout(fim, 5000);
    img.src = url;
  });
}
