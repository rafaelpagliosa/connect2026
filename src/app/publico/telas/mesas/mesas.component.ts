import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { ToastController } from '@ionic/angular';

import { BackendService } from '../../../core/backend.service';
import { ChamadoGarcom, Participante } from '../../../core/modelos';
import { ActivatedRoute, Router } from '@angular/router';

import { Mesa, Perfil, PerfilService, Pessoa } from '../../services/perfil.service';

/**
 * Mapa ILUSTRATIVO das mesas: não representa o salão de verdade.
 * Cada "bolha" é um número de mesa que alguém informou, com a galera em volta.
 */
@Component({
    selector: 'app-mesas',
    templateUrl: './mesas.component.html',
    styleUrls: ['./mesas.component.scss'],
    standalone: false
})
export class MesasComponent implements OnInit, OnDestroy {

  constructor(
    private router: Router,
    private route: ActivatedRoute,
    private perfilService: PerfilService,
    private backend: BackendService,
    private toast: ToastController
  ) { }

  readonly maxVisiveis = 8; // avatares em volta da mesa; o resto vira "+N"

  idEvento: any;

  /** Perfil rápido aberto (tocou no nome/foto de alguém). */
  pessoaAberta: { id: string; nome: string } | null = null;
  perfil: Perfil | null = null;
  mesas: Mesa[] = [];
  mesaAberta: Mesa | null = null;

  private cachePosicoes = new Map<number, { x: number; y: number }[]>();

  private sub?: Subscription;

  ngOnInit(): void {
    this.idEvento = this.route.snapshot.paramMap.get('id');
    // a lista de quem está no evento vem do banco e muda ao vivo (gente entrando/trocando de mesa)
    this.sub = this.backend.aoVivo(() => 0).subscribe(() => this.carregar());
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  /** A lista do evento já chegou do banco? (enquanto não, skeleton) */
  get pronto(): boolean {
    return this.backend.pronto('participantes', String(this.idEvento));
  }

  ionViewWillEnter() {
    this.carregar();
  }

  private carregar(): void {
    this.perfil = this.perfilService.obter(this.idEvento);
    // sua mesa aparece primeiro
    this.mesas = this.perfilService.mesas(this.idEvento)
      .sort((a, b) => Number(this.ehMinha(b)) - Number(this.ehMinha(a)));
  }

  get pessoasNoEvento(): number {
    return this.mesas.reduce((t, m) => t + m.pessoas.length, 0);
  }

  /** Pessoas mostradas em volta da mesa (se passar do limite, guarda 1 lugar pro "+N"). */
  visiveis(m: Mesa): Pessoa[] {
    return m.pessoas.length > this.maxVisiveis ? m.pessoas.slice(0, this.maxVisiveis - 1) : m.pessoas;
  }

  restantes(m: Mesa): number {
    return m.pessoas.length - this.visiveis(m).length;
  }

  /** Posições (em % da mesa) distribuídas em círculo, conforme a quantidade. */
  posicoes(m: Mesa): { x: number; y: number }[] {
    const n = this.visiveis(m).length + (this.restantes(m) > 0 ? 1 : 0);
    if (!this.cachePosicoes.has(n)) {
      this.cachePosicoes.set(n, Array.from({ length: n }, (_, k) => {
        const ang = (k * 360 / n - 90) * Math.PI / 180;
        return { x: 50 + 50 * Math.cos(ang), y: 50 + 50 * Math.sin(ang) };
      }));
    }
    return this.cachePosicoes.get(n)!;
  }

  inicial(nome: string | undefined): string {
    return (nome || '').trim().charAt(0) || '?';
  }

  ehMinha(mesa: Mesa | null): boolean {
    return !!mesa && this.perfil?.mesa === mesa.numero;
  }

  abrir(mesa: Mesa): void {
    this.mesaAberta = mesa;
  }

  fechar(): void {
    this.mesaAberta = null;
  }

  trocarMesa(): void {
    this.router.navigate([`evento/${this.idEvento}/perfil`], { queryParams: { editar: 1 } });
  }

  mandarSalve(mesa: Mesa): void {
    this.router.navigate([`evento/${this.idEvento}/comentarios`], { queryParams: { para: `Mesa ${mesa.numero}` } });
  }

  // ------------------------------------------------------------ garçom
  /** Algum parceiro do evento ligou o garçom? */
  get garcomAtivo(): boolean {
    return this.backend.garcomAtivo(String(this.idEvento));
  }

  /** Meu chamado em andamento (aberto / a caminho). */
  get meuChamado(): ChamadoGarcom | undefined {
    return this.backend.meuChamadoAberto(String(this.idEvento), this.perfilService.pessoaId);
  }

  readonly motivosGarcom = ['Fazer um pedido', 'Trazer o cardápio', 'Fechar a conta', 'Água, por favor'];
  chamandoGarcom = false;
  pedidoGarcom = '';
  enviandoGarcom = false;

  abrirGarcom(): void {
    if (!this.perfil?.mesa) { this.trocarMesa(); return; }
    this.pedidoGarcom = '';
    this.chamandoGarcom = true;
  }

  async chamarGarcom(): Promise<void> {
    if (!this.perfil?.mesa || this.enviandoGarcom) return;
    this.enviandoGarcom = true;
    try {
      const eu = { id: this.perfilService.pessoaId, nome: this.perfil.nome, mesa: this.perfil.mesa } as Participante;
      await this.backend.chamarGarcom(String(this.idEvento), eu, this.pedidoGarcom);
      this.chamandoGarcom = false;
      if (this.meuChamado) this.avisar(`Garçom chamado na Mesa ${this.perfil.mesa}! Já já ele chega.`);
    } catch (e: any) {
      this.avisar(e?.message || 'Não deu para chamar agora.');
    } finally {
      this.enviandoGarcom = false;
    }
  }

  async cancelarGarcom(c: ChamadoGarcom): Promise<void> {
    try {
      await this.backend.mudarChamado(String(this.idEvento), c.id, 'cancelado');
      this.avisar('Chamado cancelado.');
    } catch (e: any) {
      this.avisar(e?.message || 'Não deu para cancelar.');
    }
  }

  private async avisar(message: string): Promise<void> {
    (await this.toast.create({ message, duration: 2600 })).present();
  }

  trackMesa(_: number, m: Mesa) {
    return m.numero;
  }
}
