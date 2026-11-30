import { Injectable, NgZone } from '@angular/core';
import { RealtimeChannel } from '@supabase/supabase-js';
import { Observable, Subject, merge, of } from 'rxjs';
import { map } from 'rxjs/operators';

import {
  CadastroCompleto, Conta, Db, Enquete, Evento, Mensagem, Papel, Participante, Pedido, Presente, Publicacao, Reacao, Recado,
  DURACAO_STORY_MS, FotoEvento, PerguntaRapida, Sorteio, Story, StatusPedido, Tema, TipoEvento, novoId,
} from './modelos';
import { VERSAO_DB, criarSeed } from './seed';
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

  /** O banco recusou algo por uma regra nossa (anti-spam, evento encerrado…): a tela mostra o aviso. */
  readonly recusa$ = new Subject<string>();

  /** Só repassa as recusas "nossas" (raise exception com errcode P0001) — o resto fica no console. */
  private avisarRecusa(error: any): void {
    if (error?.code === 'P0001' && error.message) this.zone.run(() => this.recusa$.next(error.message));
  }

  constructor(private zone: NgZone, private supabase: SupabaseService) {
    this.db = this.ler() || criarSeed();
    this.gravar();

    // Tempo real entre abas
    try {
      this.canal = new BroadcastChannel('cf-db');
      this.canal.onmessage = () => this.recarregar();
    } catch { /* navegador sem BroadcastChannel: fica só o evento storage */ }
    window.addEventListener('storage', e => {
      if (e.key === this.CHAVE) this.recarregar();
    });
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
      return await envio;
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

  // ------------------------------------------------------------ eventos

  /** Cria evento (assíncrono: no Supabase o NÚMERO é gerado pelo banco). */
  async criarEventoAsync(donoId: string, dados: {
    tipo: TipoEvento; titulo: string; local: string; capa?: string; data?: string; hora?: string; descricao?: string; lat?: number; lng?: number;
  }): Promise<Evento> {
    if (!this.contasNoSupabase) return this.criarEvento(donoId, dados);
    const capa = await this.paraLink(dados.capa);
    const { data, error } = await this.supabase.cliente.from('eventos').insert({
      tipo: dados.tipo, titulo: dados.titulo.trim(), local: dados.local.trim(),
      capa: capa ?? null, data: dados.data || null, hora: dados.hora || null, descricao: dados.descricao?.trim() || null,
      // localização só vai se foi marcada (assim funciona mesmo antes do script 010)
      ...(dados.lat != null && dados.lng != null ? { lat: dados.lat, lng: dados.lng } : {}),
    }).select().single();
    if (error) this.erro(error.message.includes('row-level security') ? 'Só artista, palestrante ou comediante pode criar evento.' : error.message);
    await this.buscarContasEventos();
    return this.evento(data!.codigo) || this.erro('Evento criado, mas não carregou. Atualize a página.');
  }

  criarEvento(donoId: string, dados: {
    tipo: TipoEvento; titulo: string; local: string; capa?: string; data?: string; hora?: string; descricao?: string; lat?: number; lng?: number;
  }): Evento {
    let codigo = '';
    do {
      codigo = String(1000 + Math.floor(Math.random() * 9000));
    } while (this.evento(codigo));

    const evento: Evento = {
      codigo, tipo: dados.tipo, titulo: dados.titulo.trim(), local: dados.local.trim(),
      capa: dados.capa, data: dados.data, hora: dados.hora, descricao: dados.descricao?.trim(), lat: dados.lat, lng: dados.lng,
      pinTelao: this.novoPin(),
      donoId, parceiros: [], aoVivo: true, criadoEm: Date.now(),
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
    if (this.participantesNoSupabase) this.enviarParticipante(p);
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
    this.cadastroCache = data ? {
      nomeCompleto: data.nome_completo, cpf: data.cpf, nascimento: data.nascimento, telefone: data.telefone, cep: data.cep,
      logradouro: data.logradouro, numero: data.numero, complemento: data.complemento || undefined, bairro: data.bairro,
      cidade: data.cidade, uf: data.uf,
    } : null;
    return this.cadastroCache;
  }

  /** O cadastro completo é exigido? (só com o banco ligado e o script 012 rodado) */
  get cadastroNoSupabase(): boolean {
    return this.participantesNoSupabase;
  }

  async salvarCadastro(c: CadastroCompleto): Promise<void> {
    const { error } = await this.supabase.cliente.from('perfis_privados').upsert({
      id: this.supabase.contaId,
      nome_completo: c.nomeCompleto.trim(), cpf: c.cpf, nascimento: c.nascimento, telefone: c.telefone, cep: c.cep,
      logradouro: c.logradouro.trim(), numero: c.numero.trim(), complemento: c.complemento?.trim() || null,
      bairro: c.bairro.trim(), cidade: c.cidade.trim(), uf: c.uf.toUpperCase(), atualizado_em: new Date().toISOString(),
    });
    if (error) {
      const m = error.message;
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
      return [...(this.recadosRemotos.get(codigo) || [])];
    }
    return this.db.recados.filter(r => r.codigo === codigo).sort((a, b) => b.criadoEm - a.criadoEm);
  }

  recadar(codigo: string, p: Participante, texto: string, mesa: string): Recado {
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
      return [...(this.mensagensRemotas.get(codigo) || [])];
    }
    return this.db.mensagens.filter(m => m.codigo === codigo).sort((a, b) => a.criadoEm - b.criadoEm);
  }

  enviarMensagem(codigo: string, autorId: string, nome: string, texto: string, organizador = false): Mensagem {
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
      return [...(this.fotosRemotas.get(codigo) || [])];
    }
    return this.db.fotos.filter(f => f.codigo === codigo).sort((a, b) => b.criadoEm - a.criadoEm);
  }

  enviarFoto(codigo: string, p: Participante, imagem: string): FotoEvento {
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

  criarStory(contaId: string, imagem: string, texto?: string): Story {
    if (!imagem) this.erro('Escolhe uma imagem pro story.');
    const s: Story = { id: novoId(), autorId: contaId, imagem, texto: texto?.trim() || undefined, vistos: [], criadoEm: Date.now() };
    if (this.socialNoSupabase) return this.criarStoryRemoto(s);
    this.db.stories.push(s);
    // limpa stories vencidos
    const limite = Date.now() - DURACAO_STORY_MS;
    this.db.stories = this.db.stories.filter(x => x.criadoEm > limite);
    this.salvar();
    return s;
  }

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
    const t: Tema = { id: novoId(), codigo, participanteId: p.id, nome: p.nome, texto: texto.trim(), votos: [], usado: false, criadoEm: Date.now() };
    if (this.humorNoSupabase) return this.sugerirTemaRemoto(t);
    this.db.temas.push(t);
    this.salvar();
    return t;
  }

  votarTema(id: string, participanteId: string): void {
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

    this.supabase.cliente.from('pedidos')
      .insert({ codigo, nome: temporario.nome, musica: temporario.musica, artista: temporario.artista })
      .then(({ error }) => {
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
    this.supabase.cliente.from('recados').insert({ codigo, nome: r.nome, mesa: r.mesa, texto: r.texto })
      .then(({ error }) => {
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
    this.gravarPalestra(codigo, 'mensagem',
      this.supabase.cliente.from('mensagens').insert({ codigo, nome: msg.nome, texto: msg.texto, organizador }));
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
    const [pubs, prontas, st] = await Promise.all([
      codigos.length
        ? sb.from('publicacoes').select('*, publicacao_curtidas(participante_id)').in('codigo', codigos).order('criado_em', { ascending: false })
        : Promise.resolve({ data: [], error: null } as any),
      sb.from('publicacoes').select('*').is('codigo', null).order('criado_em', { ascending: false }),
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
    const paraPub = (x: any): Publicacao => ({
      id: x.id, codigo: x.codigo ?? '', autorId: x.autor_id, texto: x.texto, imagem: x.imagem || undefined, promo: x.promo,
      visivel: x.visivel !== false,
      curtidas: (x.publicacao_curtidas || []).map((c: any) => c.participante_id), criadoEm: Date.parse(x.criado_em),
    });
    const porEvento = new Map<string, Publicacao[]>(codigos.map(c => [c, []]));
    for (const x of pubs.data || []) porEvento.get(x.codigo)?.push(paraPub(x));
    this.zone.run(() => {
      codigos.forEach(c => this.marcarCarregado('social', c));
      this.marcarCarregado('social', '');
      this.pubsRemotas = porEvento;
      this.prontasRemotas = (prontas.data || []).map(paraPub);
      this.storiesRemotos = (st.data || []).map((x: any) => ({
        id: x.id, autorId: x.autor_id, imagem: x.imagem, texto: x.texto || undefined,
        vistos: (x.story_vistos || []).map((v: any) => v.pessoa_id), criadoEm: Date.parse(x.criado_em),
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
      const imagem = await this.paraLink(s.imagem);
      const { error } = await this.supabase.cliente.from('stories').insert({ imagem, texto: s.texto ?? null });
      if (error) {
        this.avisarRecusa(error);
        console.warn('[Supabase] story recusado:', error.message);
        await this.supabase.apagarImagem(imagem);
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
      else await this.supabase.apagarImagem(s.imagem); // a imagem do story é só dele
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
    const [p, priv] = await Promise.all([
      sb.from('participantes').select('*').eq('codigo', codigo),
      sb.from('participantes_privado').select('participante_id, nascimento').eq('codigo', codigo),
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
    }));
    this.zone.run(() => {
      this.marcarCarregado('participantes', codigo);
      this.participantesRemotos.set(codigo, lista);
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
    const { error } = await this.supabase.cliente.from('participantes').upsert({
      codigo: p.codigo, participante_id: p.id, nome: p.nome.trim().slice(0, 40), mesa: p.mesa ?? null,
      foto: foto && !foto.startsWith('data:') ? foto : null, emoji: p.emoji ?? null,
      aceitou_em: p.aceitouEm || new Date().toISOString(),
    });
    if (error) {
      console.warn('[Supabase] participação não salva:', error.message);
      return;
    }
    if (p.nascimento) {
      const { error: e2 } = await this.supabase.cliente.from('participantes_privado')
        .upsert({ codigo: p.codigo, participante_id: p.id, nascimento: p.nascimento });
      if (e2) console.warn('[Supabase] nascimento não salvo:', e2.message);
    }
    const local = this.db.participantes.find(x => x.codigo === p.codigo && x.id === p.id);
    if (local) { local.sincronizado = true; this.gravar(); }
    this.agendarBuscaParticipantes(p.codigo, 0);
  }

  // ===================================================================
  // util
  // ===================================================================

  private alternar(lista: string[], id: string): string[] {
    return lista.includes(id) ? lista.filter(x => x !== id) : [...lista, id];
  }
}
