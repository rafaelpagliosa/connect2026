import { Component, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ToastController } from '@ionic/angular';

import { BackendService } from '../../../core/backend.service';
import { Evento, NOMES_TIPO, dataEvento, diaCurto, situacaoEvento } from '../../../core/modelos';
import { PerfilService } from '../../services/perfil.service';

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
})
export class InicioComponent implements OnInit {

  constructor(
    private router: Router,
    private route: ActivatedRoute,
    private toastController: ToastController,
    private perfilService: PerfilService,
    private backend: BackendService
  ) { }

  /** Evento encontrado pelo código (define se pede mesa, etc.). */
  evento?: Evento;
  readonly nomesTipo = NOMES_TIPO;

  get quando(): string {
    return this.evento ? dataEvento(this.evento) : '';
  }

  /** Mesa só existe no show (bar/casa de show). Palestra e humor não pedem. */
  get pedeMesa(): boolean {
    return this.evento?.tipo === 'show';
  }

  codigo: any;
  isLoading: boolean = false;

  etapa: 'codigo' | 'perfil' = 'codigo';
  nome = '';
  mesaInput = '';           // número que a pessoa digitou (livre)
  nascimento = '';          // 'AAAA-MM-DD'
  erroNascimento = false;
  readonly hojeIso = new Date().toISOString().slice(0, 10);
  aceitouPrivacidade = false;
  erroNome = false;
  erroMesa = false;
  erroAceite = false;

  // TODO: colocar o link da Política de Privacidade quando existir
  politicaPrivacidadeUrl = '';

  ngOnInit() {
    this.route.queryParamMap.subscribe(params => {
      const codigo = params.get('codigo');
      if (codigo) {
        this.codigo = codigo;
        this.evento = this.backend.evento(codigo);
        this.antesDoDia().then(antes => { if (!antes) this.irParaPerfil(); });
      }
    });
  }

  async entrar() {
    this.codigo = String(this.codigo || '').trim();
    this.evento = this.backend.evento(this.codigo);
    if (this.evento && await this.antesDoDia()) return;
    if (this.codigo && !this.evento) {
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

  private irParaPerfil(): void {
    this.evento = this.backend.evento(this.codigo);
    const salvo = this.perfilService.obter(this.codigo);
    this.nome = salvo?.nome || this.nome;
    if (salvo) {
      this.mesaInput = salvo.mesa ? String(salvo.mesa) : '';
      this.aceitouPrivacidade = !!salvo.aceitouPrivacidade;
      this.nascimento = salvo.nascimento || '';
    }
    this.etapa = 'perfil';
  }

  digitouMesa(): void {
    this.mesaInput = (this.mesaInput || '').replace(/\D/g, '');
  }

  async confirmarPerfil() {
    this.erroNome = !this.nome.trim();
    this.erroMesa = this.pedeMesa && !(Number(this.mesaInput) > 0);
    this.erroNascimento = !this.nascimentoValido();
    this.erroAceite = !this.aceitouPrivacidade;

    const faltando = [
      this.erroNome && 'seu nome',
      this.erroMesa && 'o número da mesa',
      this.erroNascimento && 'sua data de nascimento',
      this.erroAceite && 'o aceite da Política de Privacidade',
    ].filter(Boolean);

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
