import { AfterViewChecked, Component, ElementRef, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';

import { BackendService } from '../../../core/backend.service';
import { Conta, MensagemArtista, MensagemPrivada, Participante } from '../../../core/modelos';
import { NavegacaoService } from '../../../core/navegacao.service';
import { DialogoService } from '../../../core/dialogo.service';
import { ToastController } from '@ionic/angular';
import { PerfilService } from '../../services/perfil.service';

/** Uma conversa da lista (com quem, última mensagem, não lidas). */
interface Conversa {
  pessoaId: string;
  nome: string;
  foto?: string;
  emoji?: string;
  ultima: MensagemPrivada;
  naoLidas: number;
}

/**
 * Mensagens privadas do evento (estilo Direct do Instagram):
 *  - /evento/:id/mensagens          → lista de conversas + "nova conversa" com quem está no evento
 *  - /evento/:id/mensagens/:pessoa  → a conversa com uma pessoa
 */
@Component({
    selector: 'app-mensagens',
    templateUrl: './mensagens.component.html',
    styleUrls: ['./mensagens.component.scss'],
    standalone: false
})
export class MensagensComponent implements OnInit, OnDestroy, AfterViewChecked {

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private backend: BackendService,
    private perfilService: PerfilService,
    private nav: NavegacaoService,
    private dialogo: DialogoService,
    private toast: ToastController
  ) { }

  @ViewChild('fimConversa') fimConversa?: ElementRef<HTMLElement>;

  codigo = '';
  /** Pessoa da conversa aberta (vazio = lista). */
  pessoaId = '';
  eu = '';

  conversas: Conversa[] = [];
  /** Pessoas do evento (pra começar conversa nova). */
  pessoas: Participante[] = [];
  buscaPessoa = '';
  novaAberta = false;

  outra?: Participante;
  outraNome = '';
  mensagens: MensagemPrivada[] = [];
  texto = '';

  /** Mensagens que o artista (dono do evento) me mandou — só de ida. */
  doArtista: MensagemArtista[] = [];
  artista?: Conta;

  get naConversaDoArtista(): boolean {
    return this.pessoaId === 'artista';
  }

  get artistaNaoLidas(): number {
    return this.doArtista.filter(m => !m.lida).length;
  }

  get ultimaDoArtista(): MensagemArtista | undefined {
    return this.doArtista[this.doArtista.length - 1];
  }

  /** Parceiros do evento (o bar/a casa): conversa fixa no topo da lista. */
  parceiros: Conta[] = [];
  /** A conversa aberta é com um parceiro (não está na lista de participantes). */
  parceiroAberto?: Conta;

  conversaCom(id: string): Conversa | undefined {
    return this.conversasTodas.find(c => c.pessoaId === id);
  }

  private conversasTodas: Conversa[] = [];

  /** Eu bloqueei a pessoa da conversa aberta? */
  bloqueada = false;
  menuAberto = false;

  private qtdAnterior = 0;
  private sub?: Subscription;
  private subRota?: Subscription;

  ngOnInit(): void {
    this.codigo = this.route.snapshot.paramMap.get('id') || '';
    this.subRota = this.route.paramMap.subscribe(p => {
      this.pessoaId = p.get('pessoa') || '';
      this.qtdAnterior = 0;
      this.carregar();
    });
    this.sub = this.backend.aoVivo(() => 0).subscribe(() => this.carregar());
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
    this.subRota?.unsubscribe();
  }

  /** Mensagem nova na conversa: rola até o fim. */
  ngAfterViewChecked(): void {
    const qtd = this.naConversaDoArtista ? this.doArtista.length : this.mensagens.length;
    if (this.pessoaId && qtd !== this.qtdAnterior) {
      this.qtdAnterior = qtd;
      this.fimConversa?.nativeElement.scrollIntoView({ block: 'end' });
    }
  }

  private carregar(): void {
    this.eu = this.perfilService.pessoaId;
    const todas = this.backend.privadas(this.codigo);
    this.pessoas = this.backend.participantes(this.codigo).filter(p => p.id !== this.eu);
    this.artista = this.backend.conta(this.backend.evento(this.codigo)?.donoId);
    this.doArtista = this.backend.mensagensArtista(this.codigo).filter(m => m.para === this.eu);
    this.parceiros = (this.backend.evento(this.codigo)?.parceiros || [])
      .map(id => this.backend.conta(id)).filter((c): c is Conta => !!c && c.aceitaMensagens !== false);

    if (this.naConversaDoArtista) {
      this.outra = undefined;
      this.outraNome = this.artista?.nome || 'Artista';
      this.bloqueada = false;
      this.mensagens = [];
      if (this.artistaNaoLidas) this.backend.marcarArtistaLidas(this.codigo, this.eu);
      return;
    }

    if (this.pessoaId) {
      this.outra = this.backend.participante(this.pessoaId, this.codigo);
      const ev = this.backend.evento(this.codigo);
      this.parceiroAberto = ev?.parceiros.includes(this.pessoaId) ? this.backend.conta(this.pessoaId) : undefined;
      const ultimaDela = [...todas].reverse().find(m => m.de === this.pessoaId);
      this.outraNome = this.outra?.nome || this.parceiroAberto?.nome || ultimaDela?.deNome || 'Pessoa do evento';
      this.bloqueada = this.backend.bloqueei(this.pessoaId);
      this.mensagens = todas.filter(m =>
        (m.de === this.eu && m.para === this.pessoaId) || (m.de === this.pessoaId && m.para === this.eu));
      if (this.mensagens.some(m => m.para === this.eu && !m.lida)) {
        this.backend.marcarPrivadasLidas(this.codigo, this.eu, this.pessoaId);
      }
      return;
    }

    // lista: uma conversa por pessoa, a mais recente primeiro
    const porPessoa = new Map<string, Conversa>();
    for (const m of todas) {
      const outro = m.de === this.eu ? m.para : m.de;
      if (this.backend.bloqueei(outro)) continue;   // conversa com quem eu bloqueei some da lista
      const c = porPessoa.get(outro);
      const naoLida = m.para === this.eu && !m.lida ? 1 : 0;
      if (!c) {
        const p = this.backend.participante(outro, this.codigo);
        porPessoa.set(outro, {
          pessoaId: outro, nome: p?.nome || (m.de === outro ? m.deNome : 'Pessoa do evento'),
          foto: p?.foto, emoji: p?.emoji, ultima: m, naoLidas: naoLida,
        });
      } else {
        c.ultima = m;
        c.naoLidas += naoLida;
      }
    }
    this.conversasTodas = [...porPessoa.values()].sort((a, b) => b.ultima.criadoEm - a.ultima.criadoEm);
    // a conversa com o parceiro fica fixa no topo (fora da lista comum)
    const ids = new Set(this.parceiros.map(c => c.id));
    this.conversas = this.conversasTodas.filter(c => !ids.has(c.pessoaId));
  }

  get pessoasFiltradas(): Participante[] {
    const b = this.buscaPessoa.trim().toLowerCase();
    return b ? this.pessoas.filter(p => p.nome.toLowerCase().includes(b)) : this.pessoas;
  }

  abrir(pessoaId: string): void {
    this.novaAberta = false;
    this.router.navigate([`evento/${this.codigo}/mensagens/${pessoaId}`]);
  }

  voltar(): void {
    if (this.pessoaId) this.nav.voltar(`/evento/${this.codigo}/mensagens`);
    else this.nav.voltar(`/evento/${this.codigo}/home`);
  }

  enviar(): void {
    if (!this.backend.exigirConta()) return; // sem conta: abre "Crie sua conta" (o texto digitado fica)
    const t = this.texto.trim();
    if (!t || !this.pessoaId || this.bloqueada) return;
    const eu = this.perfilService.participante(this.codigo);
    if (!eu) {
      this.router.navigate(['evento/inicio'], { queryParams: { codigo: this.codigo }, replaceUrl: true });
      return;
    }
    this.backend.enviarPrivada(this.codigo, eu, this.pessoaId, t);
    this.texto = '';
  }

  // -------------------------------------------------------- bloqueio
  async bloquear(): Promise<void> {
    this.menuAberto = false;
    const ok = await this.dialogo.confirmar({
      titulo: `Bloquear ${this.outraNome}?`,
      texto: 'A pessoa não vai conseguir mais te mandar mensagem no privado, em nenhum evento. Ela não é avisada. Dá pra desbloquear quando quiser.',
      botao: 'Bloquear', perigo: true,
    });
    if (!ok) return;
    try {
      await this.backend.bloquearNoPrivado(this.codigo, this.pessoaId, true);
      (await this.toast.create({ message: `${this.outraNome} foi bloqueado(a).`, duration: 2200 })).present();
    } catch (e: any) {
      (await this.toast.create({ message: e.message, duration: 3500 })).present();
    }
  }

  async desbloquear(): Promise<void> {
    this.menuAberto = false;
    try {
      await this.backend.bloquearNoPrivado(this.codigo, this.pessoaId, false);
      (await this.toast.create({ message: `${this.outraNome} foi desbloqueado(a).`, duration: 2000 })).present();
    } catch (e: any) {
      (await this.toast.create({ message: e.message, duration: 3500 })).present();
    }
  }

  inicial(nome?: string): string {
    return (nome || '').trim().charAt(0).toUpperCase() || '?';
  }

  /** Mostra a hora só quando muda de "bloco" (mais de 5 min entre mensagens). */
  mostraHora(i: number): boolean {
    return i === 0 || this.mensagens[i].criadoEm - this.mensagens[i - 1].criadoEm > 5 * 60 * 1000;
  }
}
