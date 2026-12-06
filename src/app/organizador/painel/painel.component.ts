import { Component, OnDestroy, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';

import { BackendService } from '../../core/backend.service';
import { Conta, Evento, NOMES_PAPEL, NOMES_TIPO, TipoEvento, dataEvento } from '../../core/modelos';
import { SessaoService } from '../../core/sessao.service';

interface DiaCalendario {
  iso: string;          // 'AAAA-MM-DD'
  numero: number;
  doMes: boolean;       // false = dia do mês anterior/seguinte (aparece apagado)
  hoje: boolean;
  eventos: Evento[];
}

/** 'AAAA-MM-DD' de uma data local. */
function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * /conta — Meus eventos (estilo Instagram).
 * Duas vistas: Lista (próximos / já aconteceram) e Calendário do mês.
 * ＋ no header cria evento; no calendário, cria já com a data do dia escolhido.
 */
@Component({
    selector: 'app-painel',
    templateUrl: './painel.component.html',
    styleUrls: ['./painel.component.scss'],
    standalone: false
})
export class PainelComponent implements OnInit, OnDestroy {

  constructor(
    private backend: BackendService,
    private sessao: SessaoService,
    private router: Router
  ) { }

  readonly nomesTipo = NOMES_TIPO;
  readonly diasSemana = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

  conta?: Conta;
  meus: Evento[] = [];
  comoParceiro: Evento[] = [];

  // vista
  vista: 'lista' | 'calendario' = 'lista';

  // calendário
  mes = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  semanas: DiaCalendario[][] = [];
  diaSel = iso(new Date());

  private sub?: Subscription;

  ngOnInit(): void {
    try {
      const v = localStorage.getItem('cf-painel-vista');
      if (v === 'calendario' || v === 'lista') this.vista = v;
    } catch { }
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
      this.router.navigateByUrl('/conta/entrar');
      return;
    }
    const todos = this.backend.eventosDaConta(this.conta.id);
    this.meus = todos.filter(e => e.donoId === this.conta!.id);
    this.comoParceiro = todos.filter(e => e.donoId !== this.conta!.id);
    this.montarCalendario();
  }

  /** Eventos acontecendo hoje (resumo da tela grande). */
  get hojeCount(): number {
    const hoje = new Date();
    const iso = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
    return this.meus.filter(e => e.data === iso && !e.encerradoEm).length;
  }

  // ------------------------------------------------------------------ vista
  trocarVista(v: 'lista' | 'calendario'): void {
    this.vista = v;
    try { localStorage.setItem('cf-painel-vista', v); } catch { }
  }

  /** Todos os eventos que aparecem pra esta conta (dono ou parceiro). */
  private get todos(): Evento[] {
    return [...this.meus, ...this.comoParceiro];
  }

  private chaveOrdem(e: Evento): string {
    return `${e.data || '9999-99-99'} ${e.hora || '99:99'}`;
  }

  /** Lista: próximos (hoje em diante e sem data), do mais perto pro mais longe. */
  get proximos(): Evento[] {
    const hoje = iso(new Date());
    return this.meus.filter(e => !e.encerradoEm && (!e.data || e.data >= hoje)).sort((a, b) => this.chaveOrdem(a).localeCompare(this.chaveOrdem(b)));
  }

  /** Lista: já aconteceram, do mais recente pro mais antigo. */
  get passados(): Evento[] {
    const hoje = iso(new Date());
    return this.meus.filter(e => !!e.encerradoEm || (!!e.data && e.data < hoje)).sort((a, b) => this.chaveOrdem(b).localeCompare(this.chaveOrdem(a)));
  }

  // ------------------------------------------------------------- calendário
  get tituloMes(): string {
    const t = this.mes.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    return t.charAt(0).toUpperCase() + t.slice(1);
  }

  mudarMes(delta: number): void {
    this.mes = new Date(this.mes.getFullYear(), this.mes.getMonth() + delta, 1);
    this.montarCalendario();
  }

  irParaHoje(): void {
    const hoje = new Date();
    this.mes = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
    this.diaSel = iso(hoje);
    this.montarCalendario();
  }

  private montarCalendario(): void {
    const porDia = new Map<string, Evento[]>();
    for (const e of this.todos) {
      if (!e.data) continue;
      const lista = porDia.get(e.data) || [];
      lista.push(e);
      porDia.set(e.data, lista.sort((a, b) => (a.hora || '').localeCompare(b.hora || '')));
    }

    const hoje = iso(new Date());
    const inicio = new Date(this.mes);
    inicio.setDate(1 - inicio.getDay()); // volta até o domingo
    const semanas: DiaCalendario[][] = [];
    const cursor = new Date(inicio);
    for (let s = 0; s < 6; s++) {
      const semana: DiaCalendario[] = [];
      for (let d = 0; d < 7; d++) {
        const i = iso(cursor);
        semana.push({
          iso: i, numero: cursor.getDate(), doMes: cursor.getMonth() === this.mes.getMonth(),
          hoje: i === hoje, eventos: porDia.get(i) || [],
        });
        cursor.setDate(cursor.getDate() + 1);
      }
      // não mostra uma 6ª semana inteira do mês seguinte
      if (s >= 4 && semana.every(d => !d.doMes)) break;
      semanas.push(semana);
    }
    this.semanas = semanas;
  }

  escolherDia(d: DiaCalendario): void {
    this.diaSel = d.iso;
    if (!d.doMes) {
      const [a, m] = d.iso.split('-').map(Number);
      this.mes = new Date(a, m - 1, 1);
      this.montarCalendario();
    }
  }

  get eventosDoDia(): Evento[] {
    return this.semanas.flat().find(d => d.iso === this.diaSel)?.eventos || [];
  }

  get tituloDia(): string {
    const [a, m, d] = this.diaSel.split('-').map(Number);
    const t = new Date(a, m - 1, d).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
    return t.charAt(0).toUpperCase() + t.slice(1);
  }

  get diaSelPassou(): boolean {
    return this.diaSel < iso(new Date());
  }

  /** Eventos sem data não entram no calendário — avisa quantos são. */
  get semData(): number {
    return this.todos.filter(e => !e.data).length;
  }

  // ------------------------------------------------------------------ util
  get papel(): string {
    return this.conta ? NOMES_PAPEL[this.conta.papel] : '';
  }

  get ehParceiro(): boolean {
    return this.conta?.papel === 'parceiro';
  }

  emoji(tipo: TipoEvento): string {
    return tipo === 'palestra' ? 'mic-outline' : tipo === 'humor' ? 'happy-outline' : 'musical-notes-outline';
  }

  nomeTipo(e: Evento): string {
    return NOMES_TIPO[e.tipo];
  }

  quando(e: Evento): string {
    return dataEvento(e);
  }

  ehParceiroDe(e: Evento): boolean {
    return e.donoId !== this.conta?.id;
  }

  dono(e: Evento): Conta | undefined {
    return this.backend.conta(e.donoId);
  }

  novoEvento(data?: string): void {
    this.router.navigate(['/conta/evento-novo'], data ? { queryParams: { data } } : {});
  }

  gerenciar(e: Evento): void {
    this.router.navigate(['/conta/evento', e.codigo]);
  }
}
