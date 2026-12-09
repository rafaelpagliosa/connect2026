import { REDES } from '../../core/exemplos';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { ToastController } from '@ionic/angular';
import { Subscription, debounceTime } from 'rxjs';

import { Aparencia, AparenciaService, CORES, CorDestaque, TamanhoTexto, TemaEscolha } from '../../core/aparencia.service';
import { BackendService } from '../../core/backend.service';
import { DialogoService } from '../../core/dialogo.service';
import { reduzirImagem } from '../../core/imagem';
import { Evento, NOMES_TIPO, NivelSelo, PerfilSalvo, Redes, dataEvento, paraHandle, seloPara, situacaoEvento } from '../../core/modelos';
import { EnvioService } from '../../core/envio.service';
import { SupabaseService } from '../../core/supabase.service';

interface Participacao { evento: Evento; mesa?: number; entrouEm: number; }

/**
 * /eu — perfil da conta do público (fora de evento):
 * foto, nome, @ e bio (editáveis) + histórico dos eventos que a pessoa participou.
 */
@Component({
    selector: 'app-meu-perfil',
    templateUrl: './meu-perfil.component.html',
    styleUrls: ['./meu-perfil.component.scss'],
    standalone: false
})
export class MeuPerfilComponent implements OnInit, OnDestroy {

  constructor(
    private envio: EnvioService,
    private backend: BackendService,
    private supabase: SupabaseService,
    private router: Router,
    private toast: ToastController,
    private aparencia: AparenciaService,
    private dialogo: DialogoService,
  ) { }

  /** Perfil ou Configurações e privacidade (mesma tela, como dentro do evento). */
  tela: 'perfil' | 'config' = 'perfil';

  readonly nomesTipo = NOMES_TIPO;

  carregando = true;
  perfil: PerfilSalvo | null = null;
  historico: Participacao[] = [];
  ajuda = false;

  editando = false;
  salvando = false;
  erroHandle = '';
  rascunho = { nome: '', handle: '', bio: '', foto: undefined as string | undefined, redes: {} as Redes };

  /** Redes que o público pode mostrar no perfil (WhatsApp fica de fora: é o número pessoal). */
  readonly redesEditaveis = REDES.filter(r => r.id !== 'whatsapp');

  get redesPerfil() {
    return REDES.filter(r => this.perfil?.redes?.[r.id]);
  }

  linkRede(id: keyof Redes): string {
    return REDES.find(r => r.id === id)!.link(this.perfil?.redes?.[id] || '');
  }
  private fotoMudou = false;

  private sub?: Subscription;

  get logado(): boolean {
    return this.supabase.temConta && !!this.supabase.usuarioId;
  }

  get email(): string {
    return this.supabase.emailConta;
  }

  get nomeExibido(): string {
    return this.perfil?.nome || this.email.split('@')[0] || 'Você';
  }

  get inicial(): string {
    return (this.nomeExibido.trim().charAt(0) || '?').toUpperCase();
  }

  /** Artistas/organizadores diferentes que a pessoa já curtiu. */
  get totalMesas(): number {
    return this.historico.filter(h => h.mesa).length;
  }

  get totalArtistas(): number {
    return new Set(this.historico.map(h => h.evento.donoId)).size;
  }

  get uid(): string {
    return this.supabase.usuarioId || '';
  }

  /** Interações no CONNECT (todos os eventos). */
  get totalInteracoes(): number {
    const uid = this.supabase.usuarioId;
    if (!uid) return 0;
    return this.backend.interacoesConnect(uid);
  }

  /** Selo pelo total de interações (Bronze 10 … Diamante 50). */
  get selo(): NivelSelo | undefined {
    return seloPara(this.totalInteracoes);
  }

  /** Mês/ano do primeiro evento ("desde nov 2026"). */
  get desde(): string {
    const primeiro = this.historico[this.historico.length - 1];
    return primeiro ? new Date(primeiro.entrouEm).toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' }).replace('.', '') : '';
  }

  async ngOnInit(): Promise<void> {
    // a sessão do Supabase pode demorar um pouco pra voltar quando a página abre direto
    for (let i = 0; i < 25 && !this.logado; i++) await new Promise(r => setTimeout(r, 150));
    if (!this.logado) {
      this.carregando = false;
      return;
    }
    this.perfil = await this.backend.meuPerfilSalvo();
    await this.carregarHistorico();
    this.carregando = false;
    // os eventos chegam junto com o app: quando chegarem, o histórico se completa
    this.sub = this.backend.mudou$.pipe(debounceTime(600)).subscribe(() => this.carregarHistorico());
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  private async carregarHistorico(): Promise<void> {
    this.historico = await this.backend.meusEventosParticipados();
  }

  // ---------------------------------------------------------------- lista
  quando(e: Evento): string {
    return dataEvento(e);
  }

  entrouEm(ts: number): string {
    return new Date(ts).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }).replace('.', '');
  }

  situacao(e: Evento): { rotulo: string; classe: string } {
    const s = situacaoEvento(e);
    if (s === 'aberto' && e.aoVivo) return { rotulo: 'Ao vivo', classe: 'aovivo' };
    if (s === 'aberto') return { rotulo: 'Hoje', classe: 'hoje' };
    if (s === 'antes') return { rotulo: 'Em breve', classe: 'breve' };
    return { rotulo: 'Encerrado', classe: 'fim' };
  }

  artista(e: Evento): string {
    return this.backend.conta(e.donoId)?.nome || '';
  }

  abrirEvento(e: Evento): void {
    // já entrou nesse evento: vai direto (o guard confere; se não achar, cai na entrada)
    this.router.navigate(['/evento', e.codigo, 'home']);
  }

  trackEv = (_: number, h: Participacao) => h.evento.codigo;

  // ---------------------------------------------------------------- editar
  abrirEditar(): void {
    this.rascunho = {
      nome: this.perfil?.nome || '',
      handle: this.perfil?.handle || '',
      bio: this.perfil?.bio || '',
      foto: this.perfil?.foto,
      redes: { ...(this.perfil?.redes || {}) },
    };
    this.fotoMudou = false;
    this.erroHandle = '';
    this.editando = true;
  }

  async escolheuFoto(ev: Event): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const arq = input.files?.[0];
    input.value = '';
    if (!arq) return;
    this.rascunho.foto = await reduzirImagem(arq, 640, true, 0.9);
    this.fotoMudou = true;
  }

  tirarFoto(): void {
    this.rascunho.foto = undefined;
    this.fotoMudou = true;
  }

  async salvar(): Promise<void> {
    if (this.salvando) return;
    const nome = this.rascunho.nome.trim();
    if (!nome) {
      (await this.toast.create({ message: 'Coloca seu nome.', duration: 1800, position: 'top' })).present();
      return;
    }
    this.erroHandle = '';
    const h = paraHandle(this.rascunho.handle);
    if (h && h !== this.perfil?.handle) {
      if (h.length < 3) { this.erroHandle = 'Use pelo menos 3 letras ou números.'; return; }
      if (!await this.backend.handleDisponivel(h)) { this.erroHandle = `O @${h} já está em uso.`; return; }
    }
    const dados = {
      nome,
      handle: h || undefined,
      bio: this.rascunho.bio.trim(),
      redes: Object.fromEntries(Object.entries(this.rascunho.redes).map(([k, v]) => [k, String(v || '').trim()]).filter(([, v]) => v)) as Redes,
      ...(this.fotoMudou ? { foto: this.rascunho.foto || '' } : {}),
    };
    // a tela já mostra o perfil novo; o banco grava por trás (a foto sobe sem travar)
    const antes = this.perfil;
    this.perfil = { ...(this.perfil || {}), ...dados } as PerfilSalvo;
    this.editando = false;
    this.envio.enviado('Perfil atualizado', { icone: 'person-circle' });
    this.salvando = true;
    try {
      await this.backend.salvarPerfilSalvo(dados);
      const doBanco = await this.backend.meuPerfilSalvo();
      if (doBanco) this.perfil = doBanco;
    } catch (e: any) {
      this.perfil = antes;
      this.editando = true;
      if (/@/.test(e?.message || '')) this.erroHandle = e.message;
      else (await this.toast.create({ message: e?.message || 'Não deu pra salvar.', duration: 2400, position: 'top' })).present();
    } finally {
      this.salvando = false;
    }
  }

  // ---------------------------------------------------------------- conta
  entrar(): void {
    this.backend.abrirConta('entrar');
  }

  criar(): void {
    this.backend.abrirConta('criar');
  }

  async sair(): Promise<void> {
    const ok = await this.dialogo.confirmar({ titulo: 'Sair da sua conta?', texto: 'Para ver seu perfil de novo, é só entrar.', botao: 'Sair', perigo: true });
    if (!ok) return;
    await this.supabase.sairConta();
    (await this.toast.create({ message: 'Você saiu da sua conta.', duration: 2000, position: 'top' })).present();
    this.router.navigateByUrl('/');
  }

  excluindo = false;

  /** LGPD: baixa um arquivo com todos os dados da pessoa. */
  /** Linha "Privacidade e dados" aberta (baixar dados / excluir conta). */
  dadosAberto = false;

  baixarDados(): void {
    this.backend.baixarMeusDados();
  }

  async excluirConta(): Promise<void> {
    const ok = await this.dialogo.confirmar({
      titulo: 'Excluir sua conta?',
      texto: 'Isso apaga de vez seu perfil, seu @, seus pedidos, recados, presentes e mensagens em todos os eventos. Não dá para desfazer.',
      botao: 'Excluir minha conta', perigo: true,
    });
    if (!ok) return;
    const certeza = await this.dialogo.confirmar({ titulo: 'Última confirmação', texto: 'Tem certeza mesmo? Sua conta será excluída agora.', botao: 'Sim, excluir', perigo: true });
    if (!certeza) return;
    this.excluindo = true;
    try {
      await this.supabase.excluirConta();
      (await this.toast.create({ message: 'Sua conta foi excluída. Sentiremos sua falta!', duration: 2600, position: 'top' })).present();
      this.router.navigate(['/'], { replaceUrl: true });
    } catch (e: any) {
      (await this.toast.create({ message: e?.message || 'Não deu para excluir agora. Tente de novo.', duration: 2600, position: 'top' })).present();
    } finally {
      this.excluindo = false;
    }
  }

  // ------------------------------------------------------------ aparência
  ap: Aparencia = this.aparencia.valor;
  get celularBasico(): boolean { return this.aparencia.celularBasico; }
  readonly cores = Object.entries(CORES).map(([id, c]) => ({ id: id as CorDestaque, nome: c.nome, cor: `linear-gradient(135deg, ${c.grad[0]}, ${c.grad[1]})` }));
  readonly temas: { id: TemaEscolha; nome: string; icone: string }[] = [
    { id: 'dark', nome: 'Escuro', icone: 'moon-outline' },
    { id: 'light', nome: 'Claro', icone: 'sunny-outline' },
    { id: 'sistema', nome: 'Automático', icone: 'phone-portrait-outline' },
  ];
  readonly tamanhos: { id: TamanhoTexto; nome: string }[] = [
    { id: 'p', nome: 'Menor' }, { id: 'm', nome: 'Padrão' }, { id: 'g', nome: 'Maior' },
  ];

  mudar(p: Partial<Aparencia>): void {
    this.aparencia.mudar(p);
    this.ap = this.aparencia.valor;
  }

  restaurarAparencia(): void {
    this.aparencia.restaurar();
    this.ap = this.aparencia.valor;
  }

  get escuro(): boolean {
    return document.body.classList.contains('dark');
  }

  trocarTema(): void {
    this.mudar({ tema: this.escuro ? 'light' : 'dark' });
  }
}
