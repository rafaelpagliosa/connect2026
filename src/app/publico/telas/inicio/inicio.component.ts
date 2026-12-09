import { AvisosSeguindoService } from '../../../core/avisos-seguindo.service';
import { filter, firstValueFrom, map, race, startWith, timer } from 'rxjs';
import { Component, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ToastController } from '@ionic/angular';

import { BackendService } from '../../../core/backend.service';
import { Evento, IDADE_MINIMA, PerfilSalvo, Semaforo, recursoLigado, NOMES_TIPO, dataEvento, diaCurto, nascimentoMaximo, situacaoEvento } from '../../../core/modelos';
import { PerfilService } from '../../services/perfil.service';
import { registrarErroCodigo, travadoAte, zerarErrosCodigo } from '../../tentativas-codigo';

/**
 * Entrada no evento em 2 passos:
 *  1. código do evento
 *  2. "Quem é você?" — nome + mesa (fica salvo no aparelho)
 *
 * Quem chega por link/QR direto na home sem perfil é mandado pra cá com
 * ?codigo=ID, e cai direto no passo 2.
 */
@Component({
    selector: 'app-inicio',
    templateUrl: './inicio.component.html',
    styleUrls: ['./inicio.component.scss'],
    standalone: false
})
export class InicioComponent implements OnInit {

  constructor(
    private router: Router,
    private route: ActivatedRoute,
    private toastController: ToastController,
    private perfilService: PerfilService,
    private backend: BackendService,
    private avisosSeguindo: AvisosSeguindoService,
  ) { }

  /** Conta do público logada (mostra o menu de baixo e tira o voltar). */
  get logado(): boolean {
    return this.avisosSeguindo.contaPublica;
  }

  /** Evento encontrado pelo código (define se pede mesa, etc.). */
  evento?: Evento;
  readonly nomesTipo = NOMES_TIPO;

  get quando(): string {
    return this.evento ? dataEvento(this.evento) : '';
  }

  /** Mesa só existe no show (bar/casa de show). Palestra e humor não pedem. */
  get pedeMesa(): boolean {
    return this.evento?.tipo === 'show' && recursoLigado(this.evento, 'mesas');
  }

  codigo: any;
  isLoading: boolean = false;

  etapa: 'codigo' | 'perfil' = 'codigo';

  /** Errou o número muitas vezes: entrada travada até esse momento (0 = livre). Mostra o joguinho. */
  travado = travadoAte();

  /** Acabou a espera do joguinho. */
  destravar(): void {
    this.travado = travadoAte();
    if (!this.travado) setTimeout(() => document.getElementById('grid-codigo')?.focus(), 50);
  }
  nome = '';
  mesaInput = '';           // número que a pessoa digitou (livre)
  nascimento = '';          // 'AAAA-MM-DD'
  erroNascimento = false;
  readonly hojeIso = new Date().toISOString().slice(0, 10);
  /** Quem nasceu depois disso ainda não tem 18 anos. */
  readonly maxNascimento = nascimentoMaximo();
  readonly idadeMinima = IDADE_MINIMA;
  /** Data preenchida, mas a pessoa é menor de idade. */
  menorDeIdade = false;
  aceitouPrivacidade = false;
  erroNome = false;
  erroMesa = false;
  erroAceite = false;

  politicaPrivacidadeUrl = '/privacidade';

  /** Semáforo escolhido na entrada (só se o artista ligou). */
  semaforo: Semaforo | null = null;

  get temSemaforo(): boolean {
    return recursoLigado(this.evento, 'semaforo');
  }

  /** Leitor de QR code aberto. */
  lendoQr = false;

  /**
   * QR lido: aceita o link do convite (…/evento/inicio?codigo=10, …/evento/10/…)
   * ou só o número. Achou o número → segue como se tivesse digitado.
   */
  async lerQr(texto: string): Promise<void> {
    this.lendoQr = false;
    const t = (texto || '').trim();
    let codigo = '';
    try {
      const u = new URL(t);
      codigo = u.searchParams.get('codigo') || (u.pathname.match(/\/evento\/(\d+)/)?.[1] ?? '');
    } catch {
      codigo = /^\d{1,10}$/.test(t) ? t : (t.match(/codigo=(\d+)/)?.[1] ?? '');
    }
    if (!codigo) {
      (await this.toastController.create({ message: 'Esse QR code não é de um evento do CONNECT.', duration: 3000 })).present();
      return;
    }
    this.codigo = codigo;
    this.entrar();
  }

  ngOnInit() {
    this.route.queryParamMap.subscribe(params => {
      const codigo = params.get('codigo');
      if (codigo) {
        this.codigo = codigo;
        this.evento = this.backend.evento(codigo);
        if (!this.evento) {             // link com número que não existe
          this.travado = registrarErroCodigo();
          this.codigo = '';
          return;
        }
        this.antesDoDia().then(async antes => {
          if (antes) return;
          // quem já entrou nesse evento (link, QR, histórico) não preenche tudo de novo
          if (await this.jaEntrou(codigo)) this.irParaEvento();
          else this.irParaPerfil();
        });
      }
    });
  }

  async entrar() {
    this.travado = travadoAte();
    if (this.travado) return;           // errou demais: espera o joguinho acabar
    this.codigo = String(this.codigo || '').trim();
    this.evento = this.backend.evento(this.codigo);
    if (this.evento) zerarErrosCodigo();
    if (this.evento && await this.antesDoDia()) return;
    if (this.codigo && !this.evento) {
      this.travado = registrarErroCodigo();
      if (this.travado) { this.codigo = ''; return; }
      const toast = await this.toastController.create({
        message: `Não achamos o evento #${this.codigo}. Confere o número?`,
        duration: 3000,
        position: 'top',
      });
      toast.present();
      return;
    }
    if (this.codigo) {
      if (this.perfilService.obter(this.codigo)?.aceitouPrivacidade) {
        this.irParaEvento();
      } else {
        this.irParaPerfil();
      }
    } else {
      this.isLoading = false;
      const toast = await this.toastController.create({
        message: 'Código Inválido!',
        duration: 3000,
        position: 'top',
        buttons: [{ text: 'Fechar', role: 'cancel' }]
      });
      toast.present();
    }
  }

  /** Já passou pela entrada desse evento? Espera a lista do banco chegar (até 4s). */
  private async jaEntrou(codigo: string): Promise<boolean> {
    const entrou = () => !!this.perfilService.obter(codigo)?.aceitouPrivacidade;
    if (entrou() || this.backend.pronto('participantes', codigo)) return entrou();
    return firstValueFrom(race(
      this.backend.mudou$.pipe(startWith(null), filter(() => entrou() || this.backend.pronto('participantes', codigo)), map(() => entrou())),
      timer(4000).pipe(map(() => entrou())),
    ));
  }

  private irParaPerfil(): void {
    this.evento = this.backend.evento(this.codigo);
    const salvo = this.perfilService.obter(this.codigo);
    this.nome = salvo?.nome || this.nome;
    if (salvo) {
      this.mesaInput = salvo.mesa ? String(salvo.mesa) : '';
      this.aceitouPrivacidade = !!salvo.aceitouPrivacidade;
      this.nascimento = salvo.nascimento || '';
    } else {
      // conta já conhecida e evento sem mesa: entra direto, sem formulário
      this.preencherDaConta().then(() => { if (this.rapido && !this.pedeMesa) this.confirmarPerfil(); });
    }
    this.etapa = 'perfil';
  }

  /** Perfil salvo na conta (foto, avatar e redes vão junto pro evento). */
  daConta: PerfilSalvo | null = null;
  /** Pediu pra conferir/trocar nome e data (sai do modo rápido). */
  mostrarTudo = false;

  /** Logado com nome e nascimento na conta: só pede o que muda por evento (a mesa). */
  get rapido(): boolean {
    return !this.mostrarTudo && !!this.daConta?.nome && !!this.daConta?.nascimento && this.aceitouPrivacidade;
  }

  /** Com conta: o formulário já vem preenchido com o perfil salvo. */
  private async preencherDaConta(): Promise<void> {
    const d = await this.backend.meuPerfilSalvo();
    if (!d) return;
    this.daConta = d;
    this.nome = this.nome || d.nome || '';
    this.nascimento = this.nascimento || d.nascimento || '';
    if (d.semaforo && this.temSemaforo) this.semaforo = d.semaforo;
    if (d.nome && d.nascimento) this.aceitouPrivacidade = true;  // aceitou ao criar a conta
  }

  digitouMesa(): void {
    this.mesaInput = (this.mesaInput || '').replace(/\D/g, '');
  }

  async confirmarPerfil() {
    this.erroNome = !this.nome.trim();
    this.erroMesa = this.pedeMesa && !(Number(this.mesaInput) > 0);
    this.erroNascimento = !this.nascimentoValido();
    this.menorDeIdade = !this.erroNascimento && this.nascimento > this.maxNascimento;
    this.erroAceite = !this.aceitouPrivacidade;

    if (this.menorDeIdade) {
      this.erroNascimento = true;
      (await this.toastController.create({
        message: `Desculpa! Só pode entrar no evento quem tem ${IDADE_MINIMA} anos ou mais.`, duration: 4000,
      })).present();
      return;
    }

    const faltando = [
      this.erroNome && 'seu nome',
      this.erroMesa && 'o número da mesa',
      this.erroNascimento && 'sua data de nascimento',
      this.erroAceite && 'o aceite da Política de Privacidade',
    ].filter(Boolean);

    if (faltando.length && this.rapido && (this.erroNome || this.erroNascimento || this.erroAceite)) this.mostrarTudo = true;
    if (faltando.length) {
      const toast = await this.toastController.create({
        message: `Falta ${faltando.join(', ')}.`,
        duration: 2500,
        position: 'top',
      });
      toast.present();
      return;
    }

    this.perfilService.salvar(this.codigo, {
      nome: this.nome.trim(),
      mesa: this.pedeMesa ? Number(this.mesaInput) : null,
      nascimento: this.nascimento,
      aceitouPrivacidade: true,
      aceitouEm: new Date().toISOString(),
      ...(this.temSemaforo && this.semaforo ? { semaforo: this.semaforo } : {}),
      // foto, avatar e redes vêm do perfil da conta
      ...(this.daConta ? { foto: this.daConta.foto, emoji: this.daConta.emoji, redes: this.daConta.redes, bio: this.daConta.bio } : {}),
    });
    this.irParaEvento();
  }

  /** Evento com data no futuro: ainda não deixa entrar (avisa o dia). */
  private async antesDoDia(): Promise<boolean> {
    if (situacaoEvento(this.evento) !== 'antes') return false;
    this.etapa = 'codigo';
    this.isLoading = false;
    const toast = await this.toastController.create({
      message: `O evento "${this.evento!.titulo}" é ${diaCurto(this.evento!.data)}. A entrada abre no dia!`,
      duration: 3500,
      position: 'top',
    });
    toast.present();
    return true;
  }

  /** Data real, no passado e depois de 1900. */
  nascimentoValido(): boolean {
    const d = this.nascimento;
    return /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= '1900-01-01' && d <= this.hojeIso;
  }

  voltar(): void {
    this.etapa = 'codigo';
    this.router.navigate(['evento/inicio'], { replaceUrl: true });
  }

  private irParaEvento(): void {
    this.isLoading = true;
    // a entrada (número / quem é você) não fica no histórico: o voltar da Home vai pra home do CONNECT
    this.router.navigate([`evento/${this.codigo}/home`], { replaceUrl: true });
  }

}
