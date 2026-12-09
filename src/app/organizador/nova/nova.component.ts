import { Component, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ToastController } from '@ionic/angular';

import { BackendService } from '../../core/backend.service';
import { reduzirImagem } from '../../core/imagem';
import {
  AdesivoStory, CORES_TEXTO_STORY, EMOJIS_STORY, PosStory, Conta, EstiloStory, Evento, FILTROS_STORY, FONTES_STORY, FUNDOS_STORY, FiltroStory, FonteStory,
} from '../../core/modelos';
import { EnvioService } from '../../core/envio.service';
import { SessaoService } from '../../core/sessao.service';

/**
 * /conta/nova — nova publicação (estilo Instagram).
 * A publicação é do perfil: aparece no feed de todos os eventos (dá pra ocultar no perfil).
 */
@Component({
    selector: 'app-nova',
    templateUrl: './nova.component.html',
    styleUrls: ['./nova.component.scss'],
    standalone: false
})
export class NovaComponent implements OnInit {

  constructor(
    private envio: EnvioService,
    private backend: BackendService,
    private sessao: SessaoService,
    private router: Router,
    private route: ActivatedRoute,
    private toast: ToastController
  ) { }

  /** O que está criando: publicação (feed/perfil) ou story (24h). */
  modo: 'publicacao' | 'story' = 'publicacao';


  conta?: Conta;
  imagem?: string;
  texto = '';

  // ---------------------------------------------------------- editor do story
  aba: 'fundo' | 'texto' | 'filtro' | 'adesivos' = 'fundo';
  estilo: EstiloStory = this.estiloPadrao();
  readonly fundos = Object.entries(FUNDOS_STORY).map(([id, f]) => ({ id, ...f }));
  readonly fontes = Object.entries(FONTES_STORY).map(([id, nome]) => ({ id: id as FonteStory, nome }));
  readonly filtros = Object.entries(FILTROS_STORY).map(([id, f]) => ({ id: id as FiltroStory, ...f }));
  readonly coresTexto = CORES_TEXTO_STORY;
  readonly adesivos: { id: AdesivoStory; nome: string; icone: string }[] = [
    { id: 'evento', nome: 'Nº do evento', icone: 'pricetag-outline' },
    { id: 'hora', nome: 'Data e hora', icone: 'time-outline' },
    { id: 'local', nome: 'Local', icone: 'location-outline' },
    { id: 'aovivo', nome: 'AO VIVO', icone: 'radio-outline' },
  ];

  private estiloPadrao(): EstiloStory {
    return { fonte: 'moderna', cor: '#FFFFFF', destaque: 'sombra', posicao: 'meio', tamanho: 'm', filtro: 'normal', adesivos: [] };
  }

  /** Próximo evento da conta: os adesivos da prévia mostram ele (no ar, mostram o evento onde o story é visto). */
  get eventoPrevia(): Evento | undefined {
    if (!this.conta) return undefined;
    const evs = this.backend.eventosDaConta(this.conta.id).filter(e => !e.encerradoEm);
    return evs.find(e => e.aoVivo) || evs[0];
  }

  /** Fundo colorido (story só de texto) ou foto. */
  get soTexto(): boolean {
    return !this.imagem;
  }

  usarFundo(id: string): void {
    this.imagem = undefined;
    this.estilo = { ...this.estilo, fundo: id, cor: id === 'branco' ? '#0B0B0F' : (this.estilo.cor === '#0B0B0F' ? '#FFFFFF' : this.estilo.cor) };
    if (!this.texto.trim()) this.aba = 'texto';
  }

  usarImagem(url: string): void {
    this.imagem = url;
  }

  mudar(p: Partial<EstiloStory>): void {
    this.estilo = { ...this.estilo, ...p };
    // escolheu Topo/Meio/Base: o texto volta pro lugar padrão
    if (p.posicao) { delete this.estilo.tx; if (this.sel === 'texto') this.sel = undefined; }
  }

  // ------------------------------------------------ elementos arrastáveis
  readonly emojis = EMOJIS_STORY;
  /** Elemento selecionado na prévia ('texto' | 'a:<adesivo>' | 'e:<índice>'). */
  sel?: string;

  get posSel(): PosStory | undefined {
    const k = this.sel;
    if (!k) return undefined;
    if (k === 'texto') return this.estilo.tx;
    if (k.startsWith('a:')) return this.estilo.ap?.[k.slice(2) as AdesivoStory];
    return this.estilo.em?.[+k.slice(2)];
  }

  get nomeSel(): string {
    const k = this.sel || '';
    if (k === 'texto') return 'Texto';
    if (k.startsWith('e:')) return this.estilo.em?.[+k.slice(2)]?.e || 'Emoji';
    return this.adesivos.find(a => 'a:' + a.id === k)?.nome || 'Adesivo';
  }

  mudarSel(m: Partial<PosStory>): void {
    const k = this.sel;
    if (!k) return;
    const e: EstiloStory = { ...this.estilo };
    if (k === 'texto') e.tx = { ...(e.tx || { x: 50, y: 50 }), ...m };
    else if (k.startsWith('a:')) {
      const a = k.slice(2) as AdesivoStory;
      e.ap = { ...(e.ap || {}), [a]: { ...(e.ap?.[a] || { x: 50, y: 70 }), ...m } };
    } else e.em = (e.em || []).map((x, i) => i === +k.slice(2) ? { ...x, ...m } : x);
    this.estilo = e;
  }

  tirarSel(): void {
    const k = this.sel;
    if (!k) return;
    if (k === 'texto') this.texto = '';
    else if (k.startsWith('a:')) this.alternarAdesivo(k.slice(2) as AdesivoStory);
    else this.estilo = { ...this.estilo, em: (this.estilo.em || []).filter((_, i) => i !== +k.slice(2)) };
    this.sel = undefined;
  }

  adicionarEmoji(e: string): void {
    const em = this.estilo.em || [];
    if (em.length >= 10) return; // cabe no limite do banco
    const r = (a: number, b: number) => Math.round((a + Math.random() * (b - a)) * 10) / 10;
    this.estilo = { ...this.estilo, em: [...em, { e, x: r(20, 80), y: r(20, 75), r: Math.round(r(-15, 15)) }] };
    this.sel = 'e:' + em.length;
  }

  alternarAdesivo(a: AdesivoStory): void {
    const lista = this.estilo.adesivos || [];
    this.mudar({ adesivos: lista.includes(a) ? lista.filter(x => x !== a) : [...lista, a] });
  }

  temAdesivo(a: AdesivoStory): boolean {
    return !!this.estilo.adesivos?.includes(a);
  }

  /** Só guarda o que mudou do padrão (estilo pequeno no banco). */
  private estiloFinal(): EstiloStory | undefined {
    const e: EstiloStory = { ...this.estilo };
    if (this.imagem) delete e.fundo; else e.fundo = e.fundo || 'noite';
    if (e.fonte === 'moderna') delete e.fonte;
    if (e.destaque === 'sombra') delete e.destaque;
    if (e.posicao === 'meio') delete e.posicao;
    if (e.tamanho === 'm') delete e.tamanho;
    if (e.filtro === 'normal' || !this.imagem) delete e.filtro;
    if (e.cor === '#FFFFFF') delete e.cor;
    if (!e.adesivos?.length) { delete e.adesivos; delete e.ap; }
    if (!e.em?.length) delete e.em;
    if (!this.texto.trim()) delete e.tx;
    return Object.keys(e).length ? e : undefined;
  }

  ngOnInit(): void {
    this.conta = this.sessao.conta;
    if (!this.conta) {
      this.router.navigateByUrl('/conta/entrar');
      return;
    }
  }

  /** O Ionic reaproveita a tela: relê ?tipo=story e limpa o formulário a cada entrada. */
  ionViewWillEnter(): void {
    this.modo = this.route.snapshot.queryParamMap.get('tipo') === 'story' ? 'story' : 'publicacao';
    this.texto = '';
    this.imagem = undefined; // story começa no fundo colorido (sem imagem pronta)
    this.estilo = this.estiloPadrao();
    this.sel = undefined;
    this.aba = 'fundo';
    this.ngOnInit();
  }

  trocarModo(m: 'publicacao' | 'story'): void {
    this.modo = m;
  }

  async publicarStory(): Promise<void> {
    if (!this.conta) return;
    if (!this.imagem && !this.texto.trim()) {
      this.aba = 'texto';
      (await this.toast.create({ message: 'No fundo colorido, escreve um texto pro story.', duration: 2000, position: 'top' })).present();
      return;
    }
    try {
      this.backend.criarStory(this.conta.id, this.imagem || '', this.texto, this.estiloFinal());
    } catch (e: any) {
      (await this.toast.create({ message: e.message, duration: 2200, position: 'top' })).present();
      return;
    }
    this.envio.enviado('Story no ar por 24h', { sub: 'Aparece nos stories dos seus eventos', icone: 'add-circle' });
    // veio de dentro de um evento (início do parceiro): volta pra lá
    const volta = this.route.snapshot.queryParamMap.get('volta');
    this.router.navigateByUrl(volta && /^\/conta\/evento\/[\w-]+$/.test(volta) ? volta : '/conta/perfil');
  }

  get ehParceiro(): boolean {
    return this.conta?.papel === 'parceiro';
  }

  async escolheuFoto(ev: Event): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const arq = input.files?.[0];
    input.value = '';
    if (arq) this.imagem = await reduzirImagem(arq, 900);
  }

  async compartilhar(): Promise<void> {
    if (!this.conta) return;
    if (!this.texto.trim()) {
      (await this.toast.create({ message: 'Escreve uma legenda.', duration: 1800, position: 'top' })).present();
      return;
    }
    // a publicação é do perfil: vale pra todos os eventos (dá pra ocultar depois)
    this.backend.salvarNoPerfil(this.conta.id, this.texto, this.imagem);
    this.envio.enviado('Publicado!', { sub: 'Aparece no feed dos seus eventos', icone: 'grid' });
    this.router.navigateByUrl('/conta/perfil');
  }
}
