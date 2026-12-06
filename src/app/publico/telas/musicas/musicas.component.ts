import { AlvoModeracao } from '../../../compartilhado/moderar/moderar.component';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { timeout } from 'rxjs/operators';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { ToastController } from '@ionic/angular';


import { BackendService } from '../../../core/backend.service';
import { StatusPedido, tempoRelativo } from '../../../core/modelos';
import { EnvioService } from '../../../core/envio.service';
import { PerfilService } from '../../services/perfil.service';
import { ServicoMusicService } from '../../services/servico-music.service';

interface PedidoVisao {
  id: string;
  autorId: string;
  nome: string;
  foto?: string;
  emoji?: string;
  meu: boolean;
  tempo: string;
  musica: string;
  artista: string;
  status: StatusPedido;
  motivo?: string;
  hypes: number;
  hypado: boolean;
}

@Component({
    selector: 'app-musicas',
    templateUrl: './musicas.component.html',
    styleUrls: ['./musicas.component.scss'],
    standalone: false
})
export class MusicasComponent implements OnInit, OnDestroy {

  /** Os dados já chegaram do banco? (enquanto não, mostra o skeleton) */
  get pronto(): boolean {
    return this.backend.pronto('pedidos', String(this.codigo));
  }

  constructor(
    private router: Router,
    private route: ActivatedRoute,
    private musicService: ServicoMusicService,
    private toastController: ToastController,
    private envio: EnvioService,
    private backend: BackendService,
    private perfilService: PerfilService
  ) { }

  codigo = '';
  /** Pedido aberto nas ações de moderação. */
  moderando: AlvoModeracao | null = null;

  get souModerador(): boolean {
    return this.backend.souModerador(String(this.codigo));
  }

  moderarPedido(p: { id: string; autorId: string; nome: string; musica: string; artista?: string }): void {
    this.moderando = { tipo: 'pedido', id: p.id, autorId: p.autorId, autorNome: p.nome, texto: p.musica + (p.artista ? ' — ' + p.artista : '') };
  }
  /** Nome de quem se apresenta (DJ, cantor, banda…). */
  artista = 'o artista';
  private sub?: Subscription;

  consulta: string = '';
  ultimaConsulta: string = '';
  faixas: any[] = [];
  artistas: any[] = [];
  listaSelecionada: any[] = [];
  tipoBusca: string = 'musica';
  modalAberto: boolean = false;
  buscando: boolean = false;
  buscou: boolean = false;

  // Feed de pedidos da galera (ao vivo)
  pedidosGalera: PedidoVisao[] = [];

  /** Perfil rápido aberto (tocou no nome/foto de alguém). */
  pessoaAberta: { id: string; nome: string } | null = null;

  ionViewWillEnter() {
    this.limparBusca();
  }

  ngOnInit() {
    this.limparBusca();
    this.codigo = this.route.snapshot.paramMap.get('id') || '';
    this.artista = this.backend.conta(this.backend.evento(this.codigo)?.donoId)?.nome || 'o artista';
    const eu = this.perfilService.pessoaId;

    this.sub = this.backend.aoVivo(() => this.backend.pedidos(this.codigo)).subscribe(lista => {
      this.pedidosGalera = lista.map(p => {
        const autor = this.backend.participante(p.participanteId, this.codigo);
        return {
          id: p.id, autorId: p.participanteId, nome: p.nome, foto: autor?.foto, emoji: autor?.emoji, meu: p.participanteId === eu,
          tempo: tempoRelativo(p.criadoEm), musica: p.musica, artista: p.artista, status: p.status, motivo: p.motivo,
          hypes: p.hypes.length, hypado: p.hypes.includes(eu),
        };
      });
    });
  }

  ngOnDestroy(): void {
    this.pararPrevia();
    this.sub?.unsubscribe();
  }

  trackPedido(_: number, p: PedidoVisao) {
    return p.id;
  }

  hype(id: string): void {
    this.backend.hypePedido(id, this.perfilService.pessoaId);
  }

  // ------------------------------------------------ pedir digitando o nome
  /** A música pode não estar na busca: a pessoa escreve o nome (e o artista, se souber). */
  digitarAberto = false;
  digMusica = '';
  digArtista = '';
  erroDig = false;

  /** Abre o "Pedir digitando", já preenchido com o que a pessoa buscou. */
  abrirDigitar(texto = this.consulta || this.ultimaConsulta || ''): void {
    const [musica, artista] = texto.trim().split(/\s+-\s+/);
    this.digMusica = (musica || '').slice(0, 80);
    this.digArtista = (artista || '').slice(0, 60);
    this.erroDig = false;
    this.digitarAberto = true;
  }

  /** Busca falhou/não achou: pede com o texto digitado. */
  pedirDigitado(): void {
    this.abrirDigitar(this.ultimaConsulta);
  }

  confirmarDigitado(): void {
    const musica = this.digMusica.trim();
    if (!musica) {
      this.erroDig = true;
      return;
    }
    const artista = this.digArtista.trim();
    this.digitarAberto = false;
    this.limparBusca();
    // pedido digitado vai direto, igual ao da busca
    this.pedirAgora({ title: musica, 'artist-credit': artista ? [{ artist: { name: artista } }] : [] });
  }

  // ------------------------------------------------ pedir com um toque
  /** Músicas que pedi agora (pra trocar o botão por "Pedida"). */
  private pedidas = new Set<string>();
  private timerBusca: any;

  private chave(faixa: any): string {
    return (faixa?.title + '|' + this.nomeArtistaDe(faixa)).toLowerCase();
  }

  jaPedi(faixa: any): boolean {
    return this.pedidas.has(this.chave(faixa));
  }

  /** Um toque em "Pedir": manda na hora pra fila do artista. */
  async pedirAgora(faixa: any): Promise<void> {
    if (!this.backend.exigirConta()) return; // sem conta: abre "Crie sua conta" (o texto digitado fica)
    const p = this.perfilService.participante(this.codigo);
    if (!p) {
      this.router.navigate(['evento/inicio'], { queryParams: { codigo: this.codigo }, replaceUrl: true });
      return;
    }
    if (this.jaPedi(faixa)) return;
    this.backend.pedir(this.codigo, p, faixa.title, this.nomeArtistaDe(faixa));
    this.pedidas.add(this.chave(faixa));
    this.envio.enviado('Pedido enviado!', { sub: `“${faixa.title}” foi pro ${this.artista}`, icone: 'musical-notes', img: faixa.capa });
  }

  /** Busca enquanto digita (com uma pausinha, pra não buscar a cada letra). */
  digitouBusca(): void {
    clearTimeout(this.timerBusca);
    const q = (this.consulta || '').trim();
    if (q.length < 3) return;
    this.timerBusca = setTimeout(() => this.buscar(), 500);
  }

  /** Manda todos os pedidos da lista pra fila do artista. */
  async enviarPedido(): Promise<void> {
    if (!this.backend.exigirConta()) return; // sem conta: abre "Crie sua conta" (a lista fica)
    const p = this.perfilService.participante(this.codigo);
    if (!p) {
      this.router.navigate(['evento/inicio'], { queryParams: { codigo: this.codigo }, replaceUrl: true });
      return;
    }
    for (const faixa of this.listaSelecionada) {
      this.backend.pedir(this.codigo, p, faixa.title, this.nomeArtistaDe(faixa));
    }
    const n = this.listaSelecionada.length;
    this.listaSelecionada = [];
    this.modalAberto = false;
    this.envio.enviado(n === 1 ? 'Pedido enviado!' : `${n} pedidos enviados!`, { sub: `Já estão na fila do ${this.artista}`, icone: 'musical-notes' });
  }

  selecionarTipoBusca(tipo: string): void {
    this.tipoBusca = tipo;
    this.faixas = [];
    this.artistas = [];
    this.consulta = '';
  }

  buscar(): void {
    if (!this.consulta?.trim()) {
      return;
    }
    this.ultimaConsulta = this.consulta.trim();

    if (this.tipoBusca === 'musica') {
      this.buscando = true;
      // a busca não pode travar a tela: em 7 s sem resposta, cai no "pedir digitando"
      this.pararPrevia();
      this.musicService.buscarMusicas(this.consulta).pipe(timeout(13000)).subscribe({
        next: (lista) => {
          this.faixas = lista;
          this.buscando = false;
          this.buscou = true;
        },
        error: async (err) => {
          console.warn('[busca de músicas]', err?.message || err);
          this.buscando = false;
          this.buscou = true;
          this.faixas = [];
          const toast = await this.toastController.create({
            message: 'A busca de músicas não respondeu. Pede digitando o nome!',
            duration: 3000,
            position: 'top',
          });
          toast.present();
          this.abrirDigitar(this.ultimaConsulta);
        }
      });
    } else if (this.tipoBusca === 'artista') {
      this.musicService.buscarArtistas(this.consulta).subscribe({
        next: (response) => {
          this.artistas = response.artists || [];
        },
        error: (err) => {
          console.error(err);
        }
      });
    }
  }

  /** Duração em segundos -> m:ss. */
  minutos(seg: number): string {
    const s = Math.round(seg || 0);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  nomeArtistaDe(faixa: any): string {
    return faixa?.artist || faixa?.['artist-credit']?.[0]?.artist?.name || 'Artista desconhecido';
  }

  // ---------------------------------------------------------------- prévia de 30 s
  tocandoId?: string;
  private audio?: HTMLAudioElement;

  alternarPrevia(faixa: any): void {
    if (this.tocandoId === faixa.id) { this.pararPrevia(); return; }
    this.pararPrevia();
    if (!faixa.previa) return;
    this.audio = new Audio(faixa.previa);
    this.audio.volume = .8;
    this.audio.onended = () => this.pararPrevia();
    this.audio.play().then(() => this.tocandoId = faixa.id).catch(() => this.pararPrevia());
  }

  pararPrevia(): void {
    this.audio?.pause();
    this.audio = undefined;
    this.tocandoId = undefined;
  }

  private mesmaFaixa(a: any, b: any): boolean {
    return a.title === b.title && this.nomeArtistaDe(a) === this.nomeArtistaDe(b);
  }

  isSelecionada(faixa: any): boolean {
    return this.listaSelecionada.some(i => this.mesmaFaixa(i, faixa));
  }

  toggleFaixa(faixa: any): void {
    if (this.isSelecionada(faixa)) {
      this.listaSelecionada = this.listaSelecionada.filter(i => !this.mesmaFaixa(i, faixa));
    } else {
      this.listaSelecionada = [...this.listaSelecionada, faixa];
    }
  }

  removerLista(item: any): void {
    this.listaSelecionada = this.listaSelecionada.filter(i => i !== item);
  }

  abrirModal() {
    this.modalAberto = true;
  }

  fecharModal(event?: MouseEvent): void {
    if (event) {
      // Clique fora do painel (no fundo escuro)
      const target = event.target as HTMLElement;
      if (target.classList.contains('modal-overlay')) {
        this.modalAberto = false;
      }
    } else {
      // Botão de fechar
      this.modalAberto = false;
    }
  }

  limparBusca(): void {
    this.consulta = '';
    this.faixas = [];
    this.buscou = false;
  }

}
