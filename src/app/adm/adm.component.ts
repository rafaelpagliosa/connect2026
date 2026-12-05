import { Component, OnDestroy, OnInit } from '@angular/core';
import { Meta } from '@angular/platform-browser';
import { ToastController } from '@ionic/angular';

import { NavegacaoService } from '../core/navegacao.service';
import { AdmService, ItemConteudo, TipoConteudo } from './adm.service';

type Aba = 'geral' | 'contas' | 'eventos' | 'conteudo' | 'denuncias' | 'palavras' | 'banidos' | 'registro' | 'config';

/** Pedido de confirmação (o popup do painel). */
interface Confirmacao {
  titulo: string;
  texto: string;
  botao: string;
  perigo?: boolean;
  /** Pede um motivo (ex.: banir). */
  motivo?: boolean;
  /** Obriga a digitar essa palavra pra liberar o botão (ações sem volta). */
  digitar?: string;
  resolver: (r: { ok: boolean; motivo: string }) => void;
}

/** Painel administrativo do CONNECT (/adm). */
@Component({
  selector: 'app-adm',
  templateUrl: './adm.component.html',
  styleUrls: ['./adm.component.scss'],
})
export class AdmComponent implements OnInit, OnDestroy {

  constructor(
    public adm: AdmService,
    private toast: ToastController,
    private nav: NavegacaoService,
    private meta: Meta
  ) { }

  // ------------------------------------------------------------- acesso
  estado: 'carregando' | 'entrar' | 'codigo' | 'painel' = 'carregando';
  modoAcesso: 'entrar' | 'criar' = 'entrar';
  f = { nome: '', email: '', senha: '', codigo: '' };
  verSenha = false;
  erroAcesso = '';
  enviando = false;

  // -------------------------------------------------------------- abas
  readonly abas: { id: Aba; nome: string; icone: string }[] = [
    { id: 'geral', nome: 'Visão geral', icone: 'speedometer-outline' },
    { id: 'contas', nome: 'Contas', icone: 'people-outline' },
    { id: 'eventos', nome: 'Eventos', icone: 'calendar-outline' },
    { id: 'denuncias', nome: 'Denúncias', icone: 'flag-outline' },
    { id: 'conteudo', nome: 'Moderação', icone: 'images-outline' },
    { id: 'palavras', nome: 'Palavras proibidas', icone: 'ban-outline' },
    { id: 'banidos', nome: 'Banidos', icone: 'hand-left-outline' },
    { id: 'registro', nome: 'Registro', icone: 'document-text-outline' },
    { id: 'config', nome: 'Configurações', icone: 'settings-outline' },
  ];
  aba: Aba = 'geral';

  get tituloAba(): string {
    return this.aba === 'registro' ? 'Registro de ações' : this.abas.find(a => a.id === this.aba)!.nome;
  }
  carregandoAba = false;

  // dados de cada aba
  resumo: any = null;
  contas: any[] = [];
  buscaContas = '';
  filtroContas: 'todas' | 'artistas' | 'parceiros' | 'admins' | 'banidos' | 'incompletos' = 'todas';
  eventos: any[] = [];
  buscaEventos = '';
  filtroEventos: 'todos' | 'hoje' | 'futuros' | 'passados' | 'finalizados' = 'todos';
  tipoConteudo: TipoConteudo = 'fotos_evento';
  readonly tiposConteudo: { id: TipoConteudo; nome: string; icone: string }[] = [
    { id: 'fotos_evento', nome: 'Fotos', icone: 'camera-outline' },
    { id: 'publicacoes', nome: 'Publicações', icone: 'grid-outline' },
    { id: 'stories', nome: 'Stories', icone: 'aperture-outline' },
    { id: 'recados', nome: 'Recados', icone: 'chatbubble-ellipses-outline' },
    { id: 'mensagens', nome: 'Chat', icone: 'chatbubbles-outline' },
    { id: 'temas', nome: 'Temas', icone: 'bulb-outline' },
    { id: 'pedidos', nome: 'Pedidos', icone: 'musical-notes-outline' },
    { id: 'presentes', nome: 'Presentes', icone: 'gift-outline' },
  ];
  conteudo: ItemConteudo[] = [];
  codigoConteudo = '';
  buscaConteudo = '';
  palavras: { palavra: string; criado_em: string }[] = [];
  novasPalavras = '';
  buscaPalavras = '';
  textoTeste = '';
  resultadoTeste: boolean | null = null;
  banidos: any[] = [];
  denuncias: any[] = [];
  statusDenuncias: 'aberta' | 'resolvida' | 'descartada' = 'aberta';
  /** Denúncias abertas (número no menu). */
  denunciasAbertas = 0;
  readonly nomesMotivo: Record<string, string> = {
    spam: 'Spam/golpe', ofensivo: 'Ofensa/assédio', sexual: 'Sexual', violencia: 'Violência', falso: 'Perfil falso', menor: 'Menor de idade', outro: 'Outro',
  };
  readonly nomesTipoDenuncia: Record<string, string> = {
    pessoa: 'Perfil', recado: 'Recado', foto: 'Foto', mensagem: 'Chat', privada: 'Mensagem privada', publicacao: 'Publicação',
  };
  /** Tabela de onde dá pra apagar o conteúdo denunciado. */
  private readonly tabelaDenuncia: Record<string, string> = { recado: 'recados', foto: 'fotos_evento', mensagem: 'mensagens', publicacao: 'publicacoes' };
  registro: any[] = [];
  abertoLog: number | null = null;
  admins: any[] = [];
  troca = { atual: '', novo: '', repetir: '' };

  /** Dados privados abertos (popup). */
  privado: { conta: any; dados: any } | null = null;
  confirmacao: Confirmacao | null = null;
  textoConfirmacao = '';
  motivoConfirmacao = '';
  /** Foto ampliada na moderação. */
  ampliada: string | null = null;

  private timerBusca: any;

  async ngOnInit(): Promise<void> {
    this.meta.updateTag({ name: 'robots', content: 'noindex, nofollow' });
    await this.conferirAcesso();
  }

  ngOnDestroy(): void {
    this.meta.removeTag("name='robots'");
    clearTimeout(this.timerBusca);
  }

  voltar(): void {
    this.nav.voltar('/');
  }

  // ============================================================= acesso
  async conferirAcesso(): Promise<void> {
    this.estado = 'carregando';
    if (!this.adm.conta) {
      this.estado = 'entrar';
      return;
    }
    if (await this.adm.souAdmin()) {
      this.estado = 'painel';
      this.abrir(this.aba);
    } else {
      this.estado = 'codigo';
    }
  }

  async entrar(): Promise<void> {
    if (this.enviando) return;
    this.erroAcesso = '';
    const { nome, email, senha, codigo } = this.f;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) { this.erroAcesso = 'Digite um e-mail válido.'; return; }
    if (!senha) { this.erroAcesso = 'Digite a senha.'; return; }
    if (this.modoAcesso === 'criar') {
      if (nome.trim().length < 2) { this.erroAcesso = 'Digite seu nome.'; return; }
      if (senha.length < 8) { this.erroAcesso = 'A senha precisa de pelo menos 8 caracteres.'; return; }
      if (!codigo.trim()) { this.erroAcesso = 'Digite o código secreto.'; return; }
    }
    this.enviando = true;
    try {
      if (this.modoAcesso === 'criar') await this.adm.criarAdmin(nome, email, senha, codigo);
      else await this.adm.entrar(email, senha);
      this.f.senha = '';
      this.f.codigo = '';
      await this.conferirAcesso();
    } catch (e: any) {
      this.erroAcesso = e.message;
      if (this.adm.conta && this.modoAcesso === 'criar') await this.conferirAcesso();
    } finally {
      this.enviando = false;
    }
  }

  async liberar(): Promise<void> {
    if (this.enviando || !this.f.codigo.trim()) return;
    this.erroAcesso = '';
    this.enviando = true;
    try {
      await this.adm.liberar(this.f.codigo);
      this.f.codigo = '';
      await this.conferirAcesso();
    } catch (e: any) {
      this.erroAcesso = e.message;
    } finally {
      this.enviando = false;
    }
  }

  async sair(): Promise<void> {
    await this.adm.sair();
    this.resumo = null;
    this.estado = 'entrar';
    this.modoAcesso = 'entrar';
  }

  // ============================================================== abas
  async abrir(aba: Aba): Promise<void> {
    this.aba = aba;
    this.carregandoAba = true;
    try {
      switch (aba) {
        case 'geral': this.resumo = await this.adm.rpc('adm_resumo'); break;
        case 'contas': this.contas = await this.adm.rpc('adm_contas', { p_busca: this.buscaContas }); break;
        case 'eventos': this.eventos = await this.adm.rpc('adm_eventos', { p_busca: this.buscaEventos }); break;
        case 'conteudo': this.conteudo = await this.adm.conteudo(this.tipoConteudo, { codigo: this.codigoConteudo, busca: this.buscaConteudo }); break;
        case 'palavras': this.palavras = await this.adm.rpc('adm_palavras'); break;
        case 'banidos': this.banidos = await this.adm.rpc('adm_banidos'); break;
        case 'denuncias': this.denuncias = await this.adm.rpc('adm_denuncias', { p_status: this.statusDenuncias }); break;
        case 'registro': this.registro = await this.adm.rpc('adm_log', { p_limite: 300 }); break;
        case 'config': this.admins = await this.adm.rpc('adm_admins'); break;
      }
    } catch (e: any) {
      this.avisar(e.message, true);
      if (/restrito/i.test(e.message)) this.estado = 'codigo';
    } finally {
      this.carregandoAba = false;
    }
    this.contarDenuncias();
  }

  private contarDenuncias(): void {
    this.adm.rpc<number>('adm_denuncias_abertas').then(n => this.denunciasAbertas = Number(n) || 0, () => this.denunciasAbertas = 0);
  }

  // -------------------------------------------------------- denúncias
  trocarStatusDenuncias(s: 'aberta' | 'resolvida' | 'descartada'): void {
    this.statusDenuncias = s;
    this.abrir('denuncias');
  }

  podeApagarDenunciado(d: any): boolean {
    return !!d.alvo_id && !!this.tabelaDenuncia[d.tipo];
  }

  ehImagem(texto: string | null): boolean {
    return !!texto && /^(https?:|data:image)/.test(texto);
  }

  async resolverDenuncia(d: any, status: 'resolvida' | 'descartada' | 'aberta'): Promise<void> {
    await this.executar(() => this.adm.rpc('adm_resolver_denuncias', { p_ids: d.ids, p_status: status }),
      status === 'resolvida' ? 'Marcada como resolvida.' : status === 'descartada' ? 'Denúncia descartada.' : 'Reaberta.');
  }

  /** Apaga o conteúdo denunciado e já resolve. */
  async apagarDenunciado(d: any): Promise<void> {
    const r = await this.confirmar({ titulo: 'Apagar esse conteúdo?', texto: 'Some pra todo mundo. Uma cópia fica no registro.', botao: 'Apagar', perigo: true });
    if (!r.ok) return;
    await this.executar(async () => {
      await this.adm.apagar(this.tabelaDenuncia[d.tipo], d.alvo_id, d.tipo === 'foto' && this.ehImagem(d.alvo_texto) ? d.alvo_texto : null);
      await this.adm.rpc('adm_resolver_denuncias', { p_ids: d.ids, p_status: 'resolvida' });
    }, 'Conteúdo apagado e denúncia resolvida.');
  }

  /** Bane quem foi denunciado e já resolve. */
  async banirDenunciado(d: any): Promise<void> {
    const r = await this.confirmar({
      titulo: `Banir ${d.denunciado_nome || 'essa pessoa'}?`,
      texto: 'Ela não vai conseguir mandar mais nada no CONNECT até você desbanir.',
      botao: 'Banir', perigo: true, motivo: true,
    });
    if (!r.ok) return;
    await this.executar(async () => {
      await this.adm.rpc('adm_banir', { p_usuario: d.denunciado, p_nome: d.denunciado_nome || null, p_motivo: r.motivo || 'Denúncia' });
      await this.adm.rpc('adm_resolver_denuncias', { p_ids: d.ids, p_status: 'resolvida' });
    }, 'Banido e denúncia resolvida.');
  }

  /** Busca com uma pausinha enquanto digita. */
  buscar(): void {
    clearTimeout(this.timerBusca);
    this.timerBusca = setTimeout(() => this.abrir(this.aba), 350);
  }

  trocarTipoConteudo(t: TipoConteudo): void {
    this.tipoConteudo = t;
    this.abrir('conteudo');
  }

  verConteudoDoEvento(codigo: string): void {
    this.codigoConteudo = codigo;
    this.buscaConteudo = '';
    this.abrir('conteudo');
  }

  // ------------------------------------------------------------ geral
  get cartoesResumo(): { rotulo: string; valor: number; extra?: string; icone: string; aba?: Aba }[] {
    const r = this.resumo;
    if (!r) return [];
    return [
      { rotulo: 'Contas', valor: r.contas, extra: `+${r.contas_7d} na semana`, icone: 'people-outline', aba: 'contas' },
      { rotulo: 'Artistas', valor: r.artistas, extra: `${r.parceiros} parceiros`, icone: 'mic-outline', aba: 'contas' },
      { rotulo: 'Eventos', valor: r.eventos, extra: `${r.eventos_futuros} por vir`, icone: 'calendar-outline', aba: 'eventos' },
      { rotulo: 'Hoje', valor: r.eventos_hoje, extra: 'eventos no ar', icone: 'radio-outline', aba: 'eventos' },
      { rotulo: 'Participantes', valor: r.participantes, extra: `+${r.participantes_7d} na semana`, icone: 'person-add-outline' },
      { rotulo: 'Pedidos', valor: r.pedidos, icone: 'musical-notes-outline', aba: 'conteudo' },
      { rotulo: 'Recados', valor: r.recados, icone: 'chatbubble-ellipses-outline', aba: 'conteudo' },
      { rotulo: 'Fotos', valor: r.fotos, icone: 'camera-outline', aba: 'conteudo' },
      { rotulo: 'Chat', valor: r.mensagens, icone: 'chatbubbles-outline', aba: 'conteudo' },
      { rotulo: 'Publicações', valor: r.publicacoes, icone: 'grid-outline', aba: 'conteudo' },
      { rotulo: 'Banidos', valor: r.banidos, icone: 'hand-left-outline', aba: 'banidos' },
      { rotulo: 'Palavras proibidas', valor: r.palavras, icone: 'ban-outline', aba: 'palavras' },
    ];
  }

  get maiorDia(): number {
    return Math.max(1, ...((this.resumo?.por_dia || []) as any[]).map(d => d.participantes));
  }

  // ----------------------------------------------------------- contas
  get contasFiltradas(): any[] {
    return this.contas.filter(c => {
      switch (this.filtroContas) {
        case 'artistas': return ['artista', 'palestrante', 'comediante'].includes(c.papel);
        case 'parceiros': return c.papel === 'parceiro';
        case 'admins': return c.admin;
        case 'banidos': return c.banido;
        case 'incompletos': return c.papel && c.papel !== 'parceiro' && !c.cadastro_completo;
        default: return true;
      }
    });
  }

  async verPrivado(c: any): Promise<void> {
    try {
      const dados = await this.adm.rpc('adm_cadastro', { p_id: c.id });
      this.privado = { conta: c, dados };
    } catch (e: any) { this.avisar(e.message, true); }
  }

  async banir(id: string, nome: string): Promise<void> {
    const r = await this.confirmar({
      titulo: `Banir ${nome || 'essa pessoa'}?`,
      texto: 'Ela não vai conseguir mandar mais nada no CONNECT (pedidos, recados, fotos, publicações, eventos…) até você desbanir.',
      botao: 'Banir', perigo: true, motivo: true,
    });
    if (!r.ok) return;
    await this.executar(() => this.adm.rpc('adm_banir', { p_usuario: id, p_nome: nome || null, p_motivo: r.motivo }), 'Banido.');
  }

  async desbanir(id: string, nome: string): Promise<void> {
    const r = await this.confirmar({ titulo: `Desbanir ${nome || 'essa pessoa'}?`, texto: 'Ela volta a poder usar o CONNECT normalmente.', botao: 'Desbanir' });
    if (!r.ok) return;
    await this.executar(() => this.adm.rpc('adm_desbanir', { p_usuario: id }), 'Desbanido.');
  }

  async promover(c: any): Promise<void> {
    const r = await this.confirmar({
      titulo: `Dar acesso de administrador?`,
      texto: `${c.nome || c.email} vai poder ver e mudar TUDO neste painel, inclusive dados privados.`,
      botao: 'Dar acesso', perigo: true,
    });
    if (!r.ok) return;
    await this.executar(() => this.adm.rpc('adm_promover', { p_id: c.id }), 'Agora é administrador.');
  }

  async excluirConta(c: any): Promise<void> {
    const r = await this.confirmar({
      titulo: `Excluir a conta de ${c.nome || c.email}?`,
      texto: 'Apaga a conta, o perfil, os eventos dela e tudo que foi enviado nesses eventos. Não tem como desfazer.',
      botao: 'Excluir para sempre', perigo: true, digitar: 'EXCLUIR',
    });
    if (!r.ok) return;
    await this.executar(() => this.adm.rpc('adm_excluir_conta', { p_id: c.id }), 'Conta excluída.');
  }

  // ---------------------------------------------------------- eventos
  hoje(): string {
    const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  get eventosFiltrados(): any[] {
    const h = this.hoje();
    return this.eventos.filter(e => {
      switch (this.filtroEventos) {
        case 'hoje': return e.data === h && !e.encerrado_em;
        case 'futuros': return e.data > h && !e.encerrado_em;
        case 'passados': return e.data < h;
        case 'finalizados': return !!e.encerrado_em;
        default: return true;
      }
    });
  }

  situacao(e: any): { texto: string; classe: string } {
    const h = this.hoje();
    if (e.encerrado_em) return { texto: 'Finalizado', classe: 'cinza' };
    if (e.data === h) return { texto: 'Hoje', classe: 'verde' };
    if (e.data > h) return { texto: 'Em breve', classe: 'azul' };
    return { texto: 'Já aconteceu', classe: 'cinza' };
  }

  async finalizar(e: any, finalizar: boolean): Promise<void> {
    const r = await this.confirmar({
      titulo: finalizar ? `Finalizar "${e.titulo}"?` : `Reabrir "${e.titulo}"?`,
      texto: finalizar ? 'O público não consegue mais interagir nesse evento.' : 'O evento volta a aceitar interações (no dia dele).',
      botao: finalizar ? 'Finalizar' : 'Reabrir', perigo: finalizar,
    });
    if (!r.ok) return;
    await this.executar(() => this.adm.rpc('adm_finalizar', { p_codigo: e.codigo, p_finalizar: finalizar }), finalizar ? 'Evento finalizado.' : 'Evento reaberto.');
  }

  async apagarEvento(e: any): Promise<void> {
    const r = await this.confirmar({
      titulo: `Apagar o evento #${e.codigo}?`,
      texto: `"${e.titulo}" e tudo que foi enviado nele (pedidos, recados, fotos, chat…) somem para sempre.`,
      botao: 'Apagar evento', perigo: true, digitar: e.codigo,
    });
    if (!r.ok) return;
    await this.executar(() => this.adm.apagar('eventos', e.codigo, e.capa), 'Evento apagado.');
  }

  // --------------------------------------------------------- conteúdo
  async apagarItem(i: ItemConteudo): Promise<void> {
    const r = await this.confirmar({ titulo: 'Apagar esse conteúdo?', texto: 'Ele some do app e do telão na hora.', botao: 'Apagar', perigo: true });
    if (!r.ok) return;
    await this.executar(async () => {
      await this.adm.apagar(i.tabela, i.id, i.imagem);
      this.conteudo = this.conteudo.filter(x => x.id !== i.id);
    }, 'Apagado.', false);
  }

  /** Imagem do app (assets/…) ou do Storage. */
  img(link: string | null): string {
    return link || '';
  }

  // --------------------------------------------------------- palavras
  get palavrasFiltradas() {
    const b = this.buscaPalavras.trim().toLowerCase();
    return b ? this.palavras.filter(p => p.palavra.includes(b)) : this.palavras;
  }

  async adicionarPalavras(): Promise<void> {
    const lista = this.novasPalavras.split(/[\n,;]+/).map(x => x.trim()).filter(Boolean);
    if (!lista.length) return;
    await this.executar(async () => {
      const n = await this.adm.rpc<number>('adm_adicionar_palavras', { p_lista: lista });
      this.novasPalavras = '';
      this.avisar(n ? `${n} ${n === 1 ? 'palavra adicionada' : 'palavras adicionadas'}.` : 'Essas palavras já estavam na lista.');
    }, '');
  }

  async removerPalavra(p: string): Promise<void> {
    await this.executar(async () => {
      await this.adm.rpc('adm_remover_palavra', { p_palavra: p });
      this.palavras = this.palavras.filter(x => x.palavra !== p);
    }, `"${p}" removida.`, false);
  }

  async testar(): Promise<void> {
    if (!this.textoTeste.trim()) return;
    try {
      this.resultadoTeste = await this.adm.rpc<boolean>('adm_testar_texto', { p_texto: this.textoTeste });
    } catch (e: any) { this.avisar(e.message, true); }
  }

  // ----------------------------------------------------------- config
  async removerAdmin(a: any): Promise<void> {
    const r = await this.confirmar({
      titulo: a.eu ? 'Tirar o SEU acesso de administrador?' : `Tirar o acesso de ${a.nome || a.email}?`,
      texto: a.eu ? 'Você sai do painel na hora e só volta com o código secreto.' : 'A conta continua existindo, só perde o acesso ao painel.',
      botao: 'Tirar acesso', perigo: true,
    });
    if (!r.ok) return;
    await this.executar(async () => {
      await this.adm.rpc('adm_remover_admin', { p_id: a.usuario_id });
      if (a.eu) await this.conferirAcesso();
    }, 'Acesso removido.');
  }

  async trocarCodigo(): Promise<void> {
    const { atual, novo, repetir } = this.troca;
    if (novo.length < 8) return this.avisar('O código novo precisa de pelo menos 8 caracteres.', true);
    if (novo !== repetir) return this.avisar('Os códigos novos não são iguais.', true);
    await this.executar(async () => {
      await this.adm.rpc('adm_trocar_codigo', { p_atual: atual, p_novo: novo });
      this.troca = { atual: '', novo: '', repetir: '' };
    }, 'Código secreto trocado.', false);
  }

  // ---------------------------------------------------------- registro
  descricaoLog(l: any): string {
    return l.alvo ? `${l.acao} · ${l.alvo}` : l.acao;
  }

  json(d: any): string {
    return JSON.stringify(d, null, 2);
  }

  // ========================================================= utilidades
  /** Roda uma ação, avisa e recarrega a aba. */
  private async executar(acao: () => Promise<any>, ok: string, recarregar = true): Promise<void> {
    try {
      await acao();
      if (ok) this.avisar(ok);
      if (recarregar) await this.abrir(this.aba);
    } catch (e: any) {
      this.avisar(e.message, true);
    }
  }

  confirmar(c: Omit<Confirmacao, 'resolver'>): Promise<{ ok: boolean; motivo: string }> {
    this.textoConfirmacao = '';
    this.motivoConfirmacao = '';
    return new Promise(resolver => this.confirmacao = { ...c, resolver });
  }

  responder(ok: boolean): void {
    const c = this.confirmacao;
    if (!c) return;
    if (ok && c.digitar && this.textoConfirmacao.trim() !== c.digitar) return;
    this.confirmacao = null;
    c.resolver({ ok, motivo: this.motivoConfirmacao.trim() });
  }

  async avisar(texto: string, erro = false): Promise<void> {
    const t = await this.toast.create({
      message: texto, duration: erro ? 4000 : 2200, position: 'top',
      icon: erro ? 'alert-circle-outline' : 'checkmark-circle-outline', color: erro ? 'danger' : 'dark',
    });
    await t.present();
  }

  copiar(texto: string): void {
    navigator.clipboard?.writeText(texto).then(() => this.avisar('Copiado.'), () => { });
  }

  rotuloPapel(p: string | null): string {
    return ({ artista: 'Artista', palestrante: 'Palestrante', comediante: 'Comediante', parceiro: 'Parceiro' } as any)[p || ''] || 'Sem perfil';
  }

  rotuloTipo(t: string): string {
    return ({ show: 'Show', palestra: 'Palestra', humor: 'Humor' } as any)[t] || t;
  }

  cpf(c: string): string {
    return c?.length === 11 ? `${c.slice(0, 3)}.${c.slice(3, 6)}.${c.slice(6, 9)}-${c.slice(9)}` : c;
  }

  cnpj(c: string): string {
    return c?.length === 14 ? `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}` : c;
  }

  tel(t: string): string {
    if (!t) return '';
    return t.length === 11 ? `(${t.slice(0, 2)}) ${t.slice(2, 7)}-${t.slice(7)}` : `(${t.slice(0, 2)}) ${t.slice(2, 6)}-${t.slice(6)}`;
  }

  dataBr(iso: string | null): string {
    if (!iso) return '—';
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
      const [a, m, d] = iso.split('-');
      return `${d}/${m}/${a}`;
    }
    return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  diaCurto(iso: string): string {
    const [, m, d] = iso.split('-');
    return `${d}/${m}`;
  }
}
