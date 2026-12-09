import { Component, OnDestroy, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { ToastController } from '@ionic/angular';
import { Subscription } from 'rxjs';

import { BackendService } from '../../core/backend.service';
import { DialogoService } from '../../core/dialogo.service';
import { REDES } from '../../core/exemplos';
import { reduzirImagem } from '../../core/imagem';
import { Conta, Evento, NOMES_PAPEL, Publicacao, Redes, Story } from '../../core/modelos';
import { StoryItem } from '../../publico/estruturais/modal-stories/modal-stories.component';
import { EnvioService } from '../../core/envio.service';
import { SessaoService } from '../../core/sessao.service';

/**
 * /conta/perfil — perfil do organizador estilo Instagram.
 * É o perfil "pré-definido": vale pra todos os eventos (foto, bio, redes e
 * publicações prontas). "Editar perfil" abre uma gaveta.
 */
@Component({
    selector: 'app-conta-perfil',
    templateUrl: './conta-perfil.component.html',
    styleUrls: ['./conta-perfil.component.scss'],
    standalone: false
})
export class ContaPerfilComponent implements OnInit, OnDestroy {

  /** Tela de Ajuda aberta. */
  ajuda = false;

  constructor(
    private envio: EnvioService,
    private backend: BackendService,
    private sessao: SessaoService,
    private router: Router,
    private toast: ToastController,
    private dialogo: DialogoService
  ) { }

  // ------------------------------------------------------------ vídeo do telão
  enviandoVideo = false;
  progressoVideo = 0;

  async escolherVideo(ev: Event): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const arquivo = input.files?.[0];
    input.value = '';
    if (!arquivo || !this.conta) return;
    const avisar = async (message: string) => (await this.toast.create({ message, duration: 3200, position: 'top' })).present();
    if (!/^video\/(mp4|webm|quicktime)$/.test(arquivo.type)) return avisar('Formato não aceito. Use MP4, WebM ou MOV.');
    if (arquivo.size > 30 * 1024 * 1024) return avisar(`O vídeo tem ${(arquivo.size / 1048576).toFixed(0)} MB. O limite é 30 MB — encurte ou exporte em 720p.`);
    const duracao = await duracaoDoVideo(arquivo);
    if (duracao > 61) return avisar(`O vídeo tem ${Math.round(duracao)} s. Use um trecho de até 60 s.`);
    this.enviandoVideo = true;
    this.progressoVideo = 0;
    try {
      await this.backend.salvarVideoTelao(this.conta.id, arquivo, p => this.progressoVideo = p);
      avisar('Vídeo no telão! Ele aparece de fundo em todos os seus eventos.');
    } catch (e: any) {
      avisar(e.message || 'Não deu pra subir o vídeo.');
    } finally {
      this.enviandoVideo = false;
    }
  }

  async removerVideo(): Promise<void> {
    if (!this.conta || !await this.dialogo.confirmar('Remover o vídeo do telão? O fundo volta a ser as fotos do evento.')) return;
    await this.backend.removerVideoTelao(this.conta.id);
  }

  readonly emojis = ['🎧', '🎤', '😂', '🍺', '🔥', '⭐', '🎸', '🥁', '🎹', '🦄', '👑', '🌈'];
  readonly redes = REDES;

  conta?: Conta;
  prontas: Publicacao[] = [];
  eventos: Evento[] = [];
  aberta?: Publicacao;   // publicação pronta aberta (gaveta)

  // stories (24h)
  stories: Story[] = [];
  storiesAbertos: StoryItem[] | null = null;
  inicioStories = 0;

  // configurações (☰)
  config = false;
  isDarkTheme = true;

  // edição
  editando = false;
  nome = '';
  handle = '';
  bio = '';
  foto?: string;
  emoji?: string;
  links: Redes = {};

  private sub?: Subscription;

  ngOnInit(): void {
    this.sub = this.backend.aoVivo(() => 0).subscribe(() => this.carregar());
  }

  ionViewWillEnter() {
    this.carregar();
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  private carregar(): void {
    this.conta = this.sessao.conta;
    if (!this.conta) {
      this.router.navigateByUrl('/conta/entrar', { replaceUrl: true });
      return;
    }
    this.prontas = this.backend.publicacoesDoPerfil(this.conta.id);
    this.eventos = this.backend.eventosDaConta(this.conta.id);
    this.stories = this.backend.stories(this.conta.id);
  }

  // -------------------------------------------------------------- stories
  verStories(inicio = 0): void {
    if (!this.conta || !this.stories.length) return;
    this.storiesAbertos = this.stories.map(s => ({
      id: s.id, title: this.conta!.nome, img: s.imagem, texto: s.texto, estilo: s.estilo,
      avatar: this.conta!.foto, emoji: this.conta!.emoji, criadoEm: s.criadoEm,
      meu: true, // são os stories da própria conta
    }));
    this.inicioStories = inicio;
  }

  async apagarStory(s: Story): Promise<void> {
    if (await this.dialogo.confirmar('Apagar esse story?')) this.backend.apagarStory(s.id);
  }

  /** Avatar: com story → abre os stories; sem story → cria um. */
  tocarAvatar(): void {
    if (this.stories.length) this.verStories();
    else this.router.navigate(['/conta/nova'], { queryParams: { tipo: 'story' } });
  }

  novoStory(ev?: Event): void {
    ev?.stopPropagation();
    this.router.navigate(['/conta/nova'], { queryParams: { tipo: 'story' } });
  }

  get papel(): string {
    return this.conta ? NOMES_PAPEL[this.conta.papel] : '';
  }

  get redesPreenchidas() {
    return this.redes.filter(r => this.conta?.redes?.[r.id]);
  }

  link(id: keyof Redes): string {
    const v = this.conta?.redes?.[id] || '';
    return this.redes.find(r => r.id === id)!.link(v);
  }

  inicial(): string {
    return (this.conta?.nome || '?').charAt(0);
  }

  // ----------------------------------------------------- publicação pronta
  abrir(p: Publicacao): void {
    this.aberta = p;
  }

  /** Mostra/oculta a publicação em todos os eventos. */
  async alternarVisivel(p: Publicacao): Promise<void> {
    try {
      await this.backend.alternarVisibilidade(p.id, p.visivel === false);
    } catch (e: any) {
      (await this.toast.create({ message: e.message, duration: 3000, position: 'top' })).present();
    }
  }

  async apagar(): Promise<void> {
    if (this.aberta && await this.dialogo.confirmar('Apagar essa publicação? Ela some de todos os eventos.')) {
      this.backend.apagarPublicacao(this.aberta.id);
      this.aberta = undefined;
    }
  }

  // --------------------------------------------------------------- editar
  abrirEditar(): void {
    if (!this.conta) return;
    ({ nome: this.nome, handle: this.handle, bio: this.bio, foto: this.foto, emoji: this.emoji } = this.conta);
    this.links = { ...(this.conta.redes || {}) };
    this.editando = true;
  }

  async escolheuFoto(ev: Event): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const arq = input.files?.[0];
    input.value = '';
    if (!arq) return;
    this.foto = await reduzirImagem(arq, 640, true, 0.9);
    this.emoji = undefined;
  }

  escolherEmoji(e: string): void {
    this.emoji = e;
    this.foto = undefined;
  }

  async salvar(): Promise<void> {
    if (!this.conta || !this.nome.trim()) return;
    const redes: Redes = {};
    (Object.keys(this.links) as (keyof Redes)[]).forEach(k => {
      const v = (this.links[k] || '').trim();
      if (v) redes[k] = v;
    });
    this.backend.atualizarConta(this.conta.id, {
      nome: this.nome.trim(),
      handle: this.handle.trim().replace(/^@/, '').replace(/\s+/g, '').toLowerCase(),
      bio: this.bio.trim(),
      foto: this.foto,
      emoji: this.emoji,
      redes,
    });
    this.sessao.contaMudou.next();
    this.editando = false;
    this.envio.enviado('Perfil salvo', { icone: 'person-circle' });
  }

  abrirConfig(): void {
    this.isDarkTheme = document.body.classList.contains('dark');
    this.config = true;
  }

  toggleTheme(): void {
    const tema = this.isDarkTheme ? 'light' : 'dark';
    try { localStorage.setItem('theme', tema); } catch { }
    document.body.classList.remove('dark', 'light');
    document.body.classList.add(tema);
    this.isDarkTheme = tema === 'dark';
  }

  /** LGPD: baixa um arquivo com todos os dados da pessoa. */
  /** Linha "Privacidade e dados" aberta (baixar dados / excluir conta). */
  dadosAberto = false;

  baixarDados(): void {
    this.backend.baixarMeusDados();
  }

  async sair(): Promise<void> {
    await this.sessao.sair();
    this.router.navigateByUrl('/conta/entrar', { replaceUrl: true });
  }
}

/** Duração do vídeo (segundos) lendo só os metadados. */
function duracaoDoVideo(arquivo: File): Promise<number> {
  return new Promise(ok => {
    const v = document.createElement('video');
    const url = URL.createObjectURL(arquivo);
    v.preload = 'metadata';
    v.onloadedmetadata = () => { URL.revokeObjectURL(url); ok(v.duration || 0); };
    v.onerror = () => { URL.revokeObjectURL(url); ok(0); };
    v.src = url;
  });
}
