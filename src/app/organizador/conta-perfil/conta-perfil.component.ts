import { Component, OnDestroy, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { ToastController } from '@ionic/angular';
import { Subscription } from 'rxjs';

import { BackendService } from '../../core/backend.service';
import { REDES } from '../../core/exemplos';
import { reduzirImagem } from '../../core/imagem';
import { Conta, Evento, NOMES_PAPEL, Publicacao, Redes, Story } from '../../core/modelos';
import { StoryItem } from '../../publico/estruturais/modal-stories/modal-stories.component';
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
})
export class ContaPerfilComponent implements OnInit, OnDestroy {

  constructor(
    private backend: BackendService,
    private sessao: SessaoService,
    private router: Router,
    private toast: ToastController
  ) { }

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
      id: s.id, title: this.conta!.nome, img: s.imagem, texto: s.texto,
      avatar: this.conta!.foto, emoji: this.conta!.emoji, criadoEm: s.criadoEm,
      meu: true, // são os stories da própria conta
    }));
    this.inicioStories = inicio;
  }

  apagarStory(s: Story): void {
    if (confirm('Apagar esse story?')) this.backend.apagarStory(s.id);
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

  async publicarEm(ev: Evento): Promise<void> {
    if (!this.conta || !this.aberta) return;
    try {
      this.backend.publicarPronta(ev.codigo, this.conta.id, this.aberta.id);
      (await this.toast.create({ message: `Publicado no evento #${ev.codigo}`, duration: 1800, position: 'top' })).present();
      this.aberta = undefined;
    } catch (e: any) {
      (await this.toast.create({ message: e.message, duration: 2500, position: 'top' })).present();
    }
  }

  apagar(): void {
    if (this.aberta && confirm('Apagar essa publicação pronta?')) {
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
    this.foto = await reduzirImagem(arq, 320, true, 0.82);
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
    (await this.toast.create({ message: 'Perfil salvo', duration: 1600, position: 'top' })).present();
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

  async sair(): Promise<void> {
    await this.sessao.sair();
    this.router.navigateByUrl('/conta/entrar', { replaceUrl: true });
  }
}
