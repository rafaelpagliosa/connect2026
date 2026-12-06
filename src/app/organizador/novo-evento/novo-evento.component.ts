import { Component, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ToastController } from '@ionic/angular';

import { BackendService } from '../../core/backend.service';
import { IMAGENS_EXEMPLO } from '../../core/exemplos';
import { reduzirImagem } from '../../core/imagem';
import { Conta, NOMES_TIPO, TIPO_DO_PAPEL, TipoEvento, dataEvento } from '../../core/modelos';
import { SessaoService } from '../../core/sessao.service';

/** /conta/evento-novo — criar evento: capa, tipo, nome, data, hora, local, descrição. */
@Component({
    selector: 'app-novo-evento',
    templateUrl: './novo-evento.component.html',
    styleUrls: ['./novo-evento.component.scss'],
    standalone: false
})
export class NovoEventoComponent implements OnInit {

  constructor(
    private backend: BackendService,
    private sessao: SessaoService,
    private router: Router,
    private route: ActivatedRoute,
    private toast: ToastController
  ) { }

  readonly nomesTipo = NOMES_TIPO;
  readonly capas = IMAGENS_EXEMPLO.slice(0, 6);
  readonly tipos: { id: TipoEvento; icone: string; desc: string }[] = [
    { id: 'show', icone: 'musical-notes-outline', desc: 'Pedidos de música, recados, presentes' },
    { id: 'palestra', icone: 'mic-outline', desc: 'Chat ao vivo, enquetes e sorteio' },
    { id: 'humor', icone: 'happy-outline', desc: 'Reações, temas e sorteio' },
  ];

  conta?: Conta;
  tipo: TipoEvento = 'show';
  capa?: string;
  titulo = '';
  data = '';
  hora = '';
  local = '';
  descricao = '';
  lat?: number;
  lng?: number;
  /** recria o mapa quando a tela é reaberta (o Ionic reaproveita a tela) */
  mapaPronto = true;
  erro = '';

  ngOnInit(): void {
    this.conta = this.sessao.conta;
    if (!this.conta) {
      this.router.navigateByUrl('/conta/entrar');
      return;
    }
    this.tipo = TIPO_DO_PAPEL[this.conta.papel] || 'show';
    const hoje = new Date();
    this.data = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
    const dataPedida = this.route.snapshot.queryParamMap.get('data');
    if (dataPedida && /^\d{4}-\d{2}-\d{2}$/.test(dataPedida)) this.data = dataPedida;
    this.hora = '21:00';
    this.capa = this.capaPadrao();
  }

  /** O Ionic reaproveita a tela: reinicia o formulário a cada entrada (ex.: outro dia do calendário). */
  ionViewWillEnter(): void {
    this.titulo = '';
    this.local = '';
    this.descricao = '';
    this.erro = '';
    this.lat = this.lng = undefined;
    this.mapaPronto = false;
    setTimeout(() => this.mapaPronto = true);
    this.ngOnInit();
  }

  /** Capa sugerida conforme o tipo (até a pessoa escolher outra). */
  private capaPadrao(): string {
    return this.tipo === 'palestra' ? 'assets/exemplos/microfone.svg'
      : this.tipo === 'humor' ? 'assets/exemplos/risada.svg' : 'assets/exemplos/palco.svg';
  }

  escolherTipo(t: TipoEvento): void {
    const capaEraPadrao = this.capa === this.capaPadrao();
    this.tipo = t;
    if (capaEraPadrao) this.capa = this.capaPadrao();
  }

  async escolheuCapa(ev: Event): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const arq = input.files?.[0];
    input.value = '';
    if (arq) this.capa = await reduzirImagem(arq, 1000);
  }

  get quando(): string {
    return dataEvento({ data: this.data, hora: this.hora });
  }

  criando = false;

  /** Semáforo (solteiro/comprometido) ligado no evento. Vem desligado. */
  semaforo = false;

  async criar(): Promise<void> {
    this.erro = '';
    if (!this.conta) return;
    if (!this.titulo.trim()) {
      this.erro = 'Dá um nome pro evento.';
      return;
    }
    if (this.criando) return;
    this.criando = true;
    let ev;
    try {
      ev = await this.backend.criarEventoAsync(this.conta.id, {
        tipo: this.tipo, titulo: this.titulo, local: this.local.trim() || 'A definir',
        capa: this.capa, data: this.data, hora: this.hora, descricao: this.descricao, lat: this.lat, lng: this.lng,
        recursos: this.semaforo ? { semaforo: true } : undefined,
      });
    } catch (e: any) {
      this.erro = e.message;
      return;
    } finally {
      this.criando = false;
    }
    (await this.toast.create({ message: `Evento criado! O número é #${ev.codigo}`, duration: 2500, position: 'top' })).present();
    this.router.navigate(['/conta/evento', ev.codigo], { replaceUrl: true });
  }
}
