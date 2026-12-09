import { Component, OnInit, OnDestroy, HostListener } from '@angular/core';
import { Router } from '@angular/router';

import { ToastController } from '@ionic/angular';
import { BackendService } from '../../core/backend.service';
import { SupabaseService } from '../../core/supabase.service';
import { SessaoService } from '../../core/sessao.service';

interface Destaque {
  id: string;
  rotulo: string;
  icone: string;
  /** Formato de evento (mostra o logo com o sufixo) — opcional */
  modo?: 'show' | 'palestra' | 'humor';
  titulo: string;
  texto: string;
  itens: { icone: string; titulo?: string; texto: string }[];
  numerado?: boolean;
}

/**
 * Home do CONNECT, no estilo da tela de entrada do Instagram: uma tela só,
 * sem rolagem. "Entrar no evento" leva pro número do evento; "Conhecer o
 * CONNECT" abre um popup com destaques; artista/organizador fica na caixa de baixo.
 */
@Component({
    selector: 'app-home-site',
    templateUrl: './home-site.component.html',
    styleUrls: ['./home-site.component.scss'],
    standalone: false
})
export class HomeSiteComponent implements OnInit, OnDestroy {

  constructor(
    private router: Router,
    private sessao: SessaoService,
    private supabase: SupabaseService,
    private backend: BackendService,
    private toast: ToastController
  ) { }

  /** Conta do PÚBLICO logada (e-mail e senha), sem ser organizador. */
  get contaPublico(): string {
    return this.supabase.temConta && !this.sessao.conta ? this.supabase.emailConta : '';
  }

  entrarPublico(): void {
    this.backend.abrirConta('entrar');
  }

  criarPublico(): void {
    this.backend.abrirConta('criar');
  }

  /** Perfil salvo da conta (foto, @) pra mostrar na tela inicial. */
  get meuPerfil() {
    return this.backend.perfilSalvoAtual;
  }

  /** Nome no selo "Conectado" (o @, o nome ou o começo do e-mail). */
  get nomePublico(): string {
    const p = this.meuPerfil;
    return p?.handle ? '@' + p.handle : (p?.nome || this.contaPublico.split('@')[0]);
  }

  get iniciais(): string {
    return ((this.meuPerfil?.nome || this.contaPublico || '?').trim().charAt(0) || '?').toUpperCase();
  }

  /** Artista / palestrante / comediante / parceiro logado: vai direto pros seus eventos. */
  ngOnInit(): void {
    if (this.sessao.conta) this.router.navigateByUrl('/conta/dashboard', { replaceUrl: true });
  }

  /** Carrega o perfil salvo assim que a conta aparece (entrou agora ou já estava logado). */
  private carregarPerfil = setInterval(() => {
    if (this.supabase.temConta && !this.meuPerfil) this.backend.meuPerfilSalvo();
  }, 1500);

  ngOnDestroy(): void {
    clearInterval(this.carregarPerfil);
  }

  async sairPublico(): Promise<void> {
    await this.supabase.sairConta();
    (await this.toast.create({ message: 'Você saiu da sua conta.', duration: 2000 })).present();
  }

  aberto?: Destaque;
  readonly ano = new Date().getFullYear();

  /** Tema atual (o mesmo usado no resto do app). */
  escuro = document.body.classList.contains('dark');

  trocarTema(): void {
    const tema = this.escuro ? 'light' : 'dark';
    try { localStorage.setItem('theme', tema); } catch { }
    document.body.classList.remove('dark', 'light');
    document.body.classList.add(tema);
    this.escuro = tema === 'dark';
  }

  get logado(): boolean {
    return !!this.sessao.conta;
  }

  /** Conta logada (artista/organizador/parceiro), pra mostrar quem está conectado. */
  get conta() {
    return this.sessao.conta;
  }

  async sair(): Promise<void> {
    await this.sessao.sair();
  }

  readonly destaques: Destaque[] = [
    {
      id: 'show', rotulo: 'Shows', icone: 'musical-notes', modo: 'show', titulo: 'Shows e festas',
      texto: 'O público pede música, manda recado pras mesas e presentes pro artista. Você decide o que toca.',
      itens: [
        { icone: 'musical-notes-outline', texto: 'Pedidos de música com votação' },
        { icone: 'chatbubbles-outline', texto: 'Recados para as mesas' },
        { icone: 'gift-outline', texto: 'Presentes para o artista' },
        { icone: 'camera-outline', texto: 'Fotos da galera na capa e no telão' },
      ],
    },
    {
      id: 'palestra', rotulo: 'Palestras', icone: 'mic', modo: 'palestra', titulo: 'Palestras e eventos',
      texto: 'Perguntas no chat em tempo real, enquetes e respostas rápidas de sim ou não com a plateia.',
      itens: [
        { icone: 'chatbox-ellipses-outline', texto: 'Chat ao vivo com destaque do palestrante' },
        { icone: 'bar-chart-outline', texto: 'Enquetes com resultado na hora' },
        { icone: 'flash-outline', texto: 'Pergunta rápida de sim ou não' },
        { icone: 'ticket-outline', texto: 'Sorteio de brindes' },
      ],
    },
    {
      id: 'humor', rotulo: 'Stand-up', icone: 'happy', modo: 'humor', titulo: 'Stand-up comedy',
      texto: 'A plateia reage em tempo real e sugere temas. O termômetro mostra como está a sala.',
      itens: [
        { icone: 'pulse-outline', texto: 'Termômetro de risadas ao vivo' },
        { icone: 'bulb-outline', texto: 'Temas sugeridos e votados' },
        { icone: 'ticket-outline', texto: 'Sorteio de brindes' },
      ],
    },
    {
      id: 'como', rotulo: 'Como usar', icone: 'help', titulo: 'Como funciona',
      texto: 'Do cadastro ao palco em poucos minutos.', numerado: true,
      itens: [
        { icone: '', titulo: 'Crie o evento', texto: 'Escolha o tipo, a data e a capa. O evento ganha um número.' },
        { icone: '', titulo: 'Compartilhe o número', texto: 'A plateia entra pelo celular, sem baixar nada.' },
        { icone: '', titulo: 'Interaja ao vivo', texto: 'Acompanhe pelo painel e projete no telão.' },
      ],
    },
    {
      id: 'recursos', rotulo: 'Recursos', icone: 'sparkles', titulo: 'Para quem organiza',
      texto: 'Tudo o que você precisa no dia do evento.',
      itens: [
        { icone: 'tv-outline', titulo: 'Telão', texto: 'Pedidos, fotos, enquetes e sorteio projetados no palco.' },
        { icone: 'speedometer-outline', titulo: 'Painel ao vivo', texto: 'Tudo o que a plateia faz, em tempo real.' },
        { icone: 'pricetags-outline', titulo: 'Parceiros', texto: 'Bares e patrocinadores publicam promoções.' },
        { icone: 'shield-checkmark-outline', titulo: 'Moderação', texto: 'Tire do ar qualquer foto da plateia.' },
      ],
    },
  ];

  /** Abre o "Conhecer o CONNECT" (no primeiro destaque, ou no escolhido). */
  // ------------------------------------------------- easter egg (3 toques)
  jogando = false;
  private toques: number[] = [];

  toqueNoLogo(): void {
    const agora = Date.now();
    this.toques = [...this.toques.filter(t => agora - t < 1500), agora];
    if (this.toques.length >= 3) {
      this.toques = [];
      this.jogando = true;
    }
  }

  abrir(d: Destaque = this.destaques[0]): void {
    this.aberto = d;
  }

  entrarNoEventoBotao(): void {
    this.router.navigateByUrl('/evento');
  }

  fechar(): void {
    this.aberto = undefined;
  }

  @HostListener('document:keydown.escape')
  esc(): void {
    this.fechar();
  }

  irOrganizador(cadastro = false): void {
    this.fechar();
    if (this.logado) this.router.navigateByUrl('/conta/dashboard');
    else this.router.navigate(['/conta/entrar'], cadastro ? { queryParams: { modo: 'cadastro' } } : {});
  }
}
