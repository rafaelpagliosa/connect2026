import { Component, OnDestroy, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';

import { BackendService } from '../../core/backend.service';
import { Conta, Evento, NOMES_TIPO, dataEvento, situacaoEvento } from '../../core/modelos';
import { SessaoService } from '../../core/sessao.service';

interface LinhaEvento {
  e: Evento;
  publico: number;
  interacoes: number;
  noAr: boolean;
  quando: string;
}

interface Fa {
  id: string;
  nome: string;
  total: number;
  eventos: number;
  melhorEvento: string;
  melhorQtd: number;
}

interface Barra { rotulo: string; valor: number; icone?: string; sub?: string; }

type Periodo = '30' | '90' | 'tudo';

/**
 * /conta/dashboard — números do artista: público, interações, fãs mais
 * engajados, músicas mais pedidas e o desempenho de cada evento.
 */
@Component({
    selector: 'app-dashboard',
    templateUrl: './dashboard.component.html',
    styleUrls: ['./dashboard.component.scss'],
    standalone: false
})
export class DashboardComponent implements OnInit, OnDestroy {

  constructor(
    private backend: BackendService,
    private sessao: SessaoService,
    private router: Router
  ) { }

  readonly nomesTipo = NOMES_TIPO;
  readonly periodos: { id: Periodo; rotulo: string }[] = [
    { id: '30', rotulo: '30 dias' },
    { id: '90', rotulo: '90 dias' },
    { id: 'tudo', rotulo: 'Tudo' },
  ];
  periodo: Periodo = 'tudo';

  conta?: Conta;
  linhas: LinhaEvento[] = [];
  /** Últimos eventos em ordem de data (pro gráfico). */
  grafico: LinhaEvento[] = [];
  maxGrafico = 1;

  totalEventos = 0;
  aoVivo = 0;
  publico = 0;
  interacoes = 0;
  curtidasPerfil = 0;
  publicacoesPerfil = 0;
  vistosStories = 0;
  storiesAtivos = 0;

  origens: Barra[] = [];
  maxOrigem = 1;
  fas: Fa[] = [];
  musicas: Barra[] = [];
  maxMusica = 1;

  private sub?: Subscription;

  ngOnInit(): void {
    this.sub = this.backend.aoVivo(() => null).subscribe(() => this.calcular());
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  get media(): string {
    if (!this.publico) return '0';
    return (this.interacoes / this.publico).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  }

  escolherPeriodo(p: Periodo): void {
    this.periodo = p;
    this.calcular();
  }

  abrir(e: Evento): void {
    this.router.navigate(['/conta/evento', e.codigo]);
  }

  criar(): void {
    this.router.navigate(['/conta/evento-novo']);
  }

  /** Altura (%) da barra no gráfico; nunca some de vez. */
  altura(v: number): number {
    return v ? Math.max(4, Math.round((v / this.maxGrafico) * 100)) : 0;
  }

  largura(v: number, max: number): number {
    return v ? Math.max(3, Math.round((v / max) * 100)) : 0;
  }

  rotuloCurto(e: Evento): string {
    if (e.data) {
      const [, m, d] = e.data.split('-');
      return `${d}/${m}`;
    }
    return '#' + e.codigo;
  }

  inicial(nome: string): string {
    return (nome || '?').trim().charAt(0).toUpperCase();
  }

  private noPeriodo(e: Evento): boolean {
    if (this.periodo === 'tudo') return true;
    const dias = Number(this.periodo);
    const quando = e.data ? new Date(e.data + 'T12:00:00').getTime() : e.criadoEm;
    return Date.now() - quando <= dias * 86400000 && quando - Date.now() <= 365 * 86400000;
  }

  private calcular(): void {
    this.conta = this.sessao.conta || undefined;
    if (!this.conta) return;
    const contaId = this.conta.id;

    const eventos = this.backend.eventosDaConta(contaId).filter(e => e.donoId === contaId && this.noPeriodo(e));
    const fas = new Map<string, Fa>();
    const origens = new Map<string, Barra>();
    const musicas = new Map<string, Barra>();

    this.linhas = eventos.map(e => {
      const porPessoa = this.backend.interacoesDoEvento(e.codigo);
      // nome de quem interagiu (a lista de participantes pode ainda não ter chegado)
      const nomes = new Map<string, string>();
      for (const x of [...this.backend.pedidos(e.codigo), ...this.backend.recados(e.codigo), ...this.backend.presentes(e.codigo)]) {
        if (x.nome) nomes.set(x.participanteId, x.nome);
      }
      let interacoes = 0;
      porPessoa.forEach((n, id) => {
        interacoes += n;
        const p = this.backend.participante(id, e.codigo);
        const nome = p?.nome || nomes.get(id);
        const fa = fas.get(id) || { id, nome: nome || 'Alguém', total: 0, eventos: 0, melhorEvento: e.codigo, melhorQtd: 0 };
        if (n > fa.melhorQtd) { fa.melhorEvento = e.codigo; fa.melhorQtd = n; }
        fa.total += n;
        fa.eventos += 1;
        if (nome) fa.nome = nome;
        fas.set(id, fa);
      });

      for (const r of this.backend.resumoEvento(e.codigo)) {
        const o = origens.get(r.rotulo) || { rotulo: r.rotulo, valor: 0, icone: r.icone };
        o.valor += r.valor;
        origens.set(r.rotulo, o);
      }

      if (e.tipo === 'show') {
        for (const p of this.backend.pedidos(e.codigo)) {
          const chave = (p.musica + '|' + p.artista).toLowerCase().trim();
          const m = musicas.get(chave) || { rotulo: p.musica, sub: p.artista, valor: 0 };
          m.valor += 1 + p.hypes.length;
          musicas.set(chave, m);
        }
      }

      return {
        e,
        publico: this.backend.participantes(e.codigo).length,
        interacoes,
        noAr: e.aoVivo && situacaoEvento(e) === 'aberto',
        quando: dataEvento(e) || 'Sem data',
      };
    });

    this.totalEventos = this.linhas.length;
    this.aoVivo = this.linhas.filter(l => l.noAr).length;
    this.publico = this.linhas.reduce((a, l) => a + l.publico, 0);
    this.interacoes = this.linhas.reduce((a, l) => a + l.interacoes, 0);

    // gráfico: até 10 eventos, do mais antigo pro mais novo
    const chave = (l: LinhaEvento) => l.e.data || new Date(l.e.criadoEm).toISOString().slice(0, 10);
    this.grafico = [...this.linhas].sort((a, b) => chave(a).localeCompare(chave(b))).slice(-10);
    this.maxGrafico = Math.max(1, ...this.grafico.map(l => l.interacoes));

    this.origens = [...origens.values()].filter(o => o.valor > 0).sort((a, b) => b.valor - a.valor);
    this.maxOrigem = Math.max(1, ...this.origens.map(o => o.valor));

    this.fas = [...fas.values()].sort((a, b) => b.total - a.total).slice(0, 5);

    this.musicas = [...musicas.values()].sort((a, b) => b.valor - a.valor).slice(0, 5);
    this.maxMusica = Math.max(1, ...this.musicas.map(m => m.valor));

    // perfil (vale pra todos os eventos)
    const pubs = this.backend.publicacoesDoPerfil(contaId);
    this.publicacoesPerfil = pubs.length;
    this.curtidasPerfil = pubs.reduce((a, p) => a + p.curtidas.length, 0);
    const stories = this.backend.stories(contaId);
    this.storiesAtivos = stories.length;
    this.vistosStories = stories.reduce((a, s) => a + s.vistos.length, 0);
  }
}
