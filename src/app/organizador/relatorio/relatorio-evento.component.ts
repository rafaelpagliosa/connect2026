import { Component, EventEmitter, Input, OnChanges, OnDestroy, Output } from '@angular/core';
import { Subscription } from 'rxjs';
import { debounceTime } from 'rxjs/operators';

import { BackendService } from '../../core/backend.service';
import { EnvioService } from '../../core/envio.service';
import { Evento, NOMES_TIPO, situacaoEvento } from '../../core/modelos';

interface Barra { inicio: number; qtd: number; entradas: number; altura: number; rotulo: string }

/**
 * Relatório do evento pro artista / dono do bar: público, pico, atividade ao longo
 * da noite, músicas mais pedidas, quem mais participou e presentes.
 * Tudo calculado com os dados que o painel já tem (sem tabela nova).
 */
@Component({
    selector: 'app-relatorio-evento',
    templateUrl: './relatorio-evento.component.html',
    styleUrls: ['./relatorio-evento.component.scss'],
    standalone: false
})
export class RelatorioEventoComponent implements OnChanges, OnDestroy {
  @Input() codigo = '';
  /** Relatório do PARCEIRO: soma a seção "seu estabelecimento no evento" (publicações, stories, mesas, garçom). */
  @Input() parceiroId?: string | null;
  @Output() fechar = new EventEmitter<void>();

  constructor(private backend: BackendService, private envio: EnvioService) { }

  evento?: Evento;
  nomeTipo = '';
  /** Ainda rolando (números parciais). */
  aoVivo = false;
  publico = 0;
  interacoes = 0;
  /** Quem fez pelo menos 1 interação (% do público). */
  engajados = 0;
  duracao = '';
  pico?: Barra;
  barras: Barra[] = [];
  /** Tamanho de cada barra (min). */
  passoMin = 15;
  eixo: string[] = [];
  barraSel: Barra | null = null;
  readonly Math = Math;

  numeros: { icone: string; rotulo: string; valor: number }[] = [];
  musicas: { musica: string; artista: string; pedidos: number; hypes: number; tocada: boolean }[] = [];
  pessoas: { nome: string; qtd: number; foto?: string; emoji?: string }[] = [];
  presentes: { emoji: string; nome: string; qtd: number }[] = [];
  recadoTop?: { nome: string; texto: string; curtidas: number };
  /** Números do parceiro neste evento. */
  marca?: { nome: string; publicacoes: number; vistas: number; curtidas: number; vistasStories: number; mesas: number; chamados: number; atendidos: number };

  private sub?: Subscription;

  ngOnChanges(): void {
    // os dados chegam aos poucos (pedidos, recados, presentes…): recalcula quando mudam
    this.sub?.unsubscribe();
    this.sub = this.backend.mudou$.pipe(debounceTime(250)).subscribe(() => this.calcular());
    this.calcular();
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  private calcular(): void {
    const c = String(this.codigo);
    const ev = this.backend.evento(c);
    this.evento = ev;
    if (!ev) return;
    this.nomeTipo = NOMES_TIPO[ev.tipo] || '';
    this.aoVivo = situacaoEvento(ev) === 'aberto';
    const participantes = this.backend.participantes(c);
    this.publico = participantes.length;
    this.numeros = this.backend.resumoEvento(c).filter(n => n.valor > 0);

    // ------------------------------------------------ linha do tempo
    const marcas: number[] = [];
    if (ev.tipo === 'show') {
      this.backend.pedidos(c).forEach(p => marcas.push(p.criadoEm));
      this.backend.recados(c).forEach(r => marcas.push(r.criadoEm));
      this.backend.presentes(c).forEach(p => marcas.push(p.criadoEm));
    }
    if (ev.tipo === 'palestra') this.backend.mensagens(c).filter(m => !m.organizador).forEach(m => marcas.push(m.criadoEm));
    if (ev.tipo === 'humor') this.backend.temas(c).forEach((t: any) => t.criadoEm && marcas.push(t.criadoEm));
    this.backend.fotos(c).forEach(f => marcas.push(f.criadoEm));
    const entradas = participantes.map(p => p.criadoEm).filter(Boolean);

    const porPessoa = this.backend.interacoesDoEvento(c);
    this.interacoes = [...porPessoa.values()].reduce((a, b) => a + b, 0);
    this.engajados = this.publico ? Math.min(100, Math.round(porPessoa.size * 100 / this.publico)) : 0;

    let todas = [...marcas, ...entradas].filter(t => t > 0);
    const janela = this.janela(ev, todas);
    if (janela) {
      const dentro = (t: number) => t >= janela[0] && t <= janela[1];
      marcas.splice(0, marcas.length, ...marcas.filter(dentro));
      entradas.splice(0, entradas.length, ...entradas.filter(dentro));
      todas = todas.filter(dentro);
    }
    this.barras = [];
    this.pico = undefined;
    this.eixo = [];
    if (todas.length) {
      const ini = Math.min(...todas);
      const fim = Math.max(...todas);
      const span = Math.max(1, fim - ini);
      this.passoMin = span <= 3 * 3600_000 ? 15 : span <= 8 * 3600_000 ? 30 : span <= 24 * 3600_000 ? 60 : 180;
      const passo = this.passoMin * 60_000;
      const base = Math.floor(ini / passo) * passo;
      const n = Math.min(48, Math.floor((fim - base) / passo) + 1);
      const qtd = new Array(n).fill(0), ent = new Array(n).fill(0);
      for (const t of marcas) { const i = Math.floor((t - base) / passo); if (i >= 0 && i < n) qtd[i]++; }
      for (const t of entradas) { const i = Math.floor((t - base) / passo); if (i >= 0 && i < n) ent[i]++; }
      const maior = Math.max(1, ...qtd);
      this.barras = qtd.map((q, i) => ({ inicio: base + i * passo, qtd: q, entradas: ent[i], altura: Math.round(q * 100 / maior), rotulo: hora(base + i * passo) }));
      const p = this.barras.reduce((a, b) => b.qtd > a.qtd ? b : a, this.barras[0]);
      this.pico = p.qtd ? p : undefined;
      const ultimo = this.barras[this.barras.length - 1];
      this.eixo = this.barras.length > 2 ? [this.barras[0].rotulo, this.barras[Math.floor(this.barras.length / 2)].rotulo, ultimo.rotulo] : this.barras.map(b => b.rotulo);
      this.duracao = duracao(span);
    }

    // ------------------------------------------------ músicas
    const mus = new Map<string, { musica: string; artista: string; pedidos: number; hypes: number; tocada: boolean }>();
    if (ev.tipo === 'show') {
      for (const p of this.backend.pedidos(c)) {
        const k = (p.musica + '|' + p.artista).toLowerCase().trim();
        const m = mus.get(k) || { musica: p.musica, artista: p.artista, pedidos: 0, hypes: 0, tocada: false };
        m.pedidos++;
        m.hypes += p.hypes.length;
        m.tocada = m.tocada || p.status === 'tocada' || p.status === 'tocando';
        mus.set(k, m);
      }
    }
    this.musicas = [...mus.values()].sort((a, b) => (b.pedidos - a.pedidos) || (b.hypes - a.hypes)).slice(0, 5);

    // ------------------------------------------------ quem mais participou
    const nomes = new Map<string, string>();
    const anota = (id: string, nome: string) => { if (id && nome && !nomes.has(id)) nomes.set(id, nome); };
    if (ev.tipo === 'show') {
      this.backend.pedidos(c).forEach(x => anota(x.participanteId, x.nome));
      this.backend.recados(c).forEach(x => anota(x.participanteId, x.nome));
      this.backend.presentes(c).forEach(x => anota(x.participanteId, x.nome));
    }
    if (ev.tipo === 'palestra') this.backend.mensagens(c).forEach(x => anota(x.autorId, x.nome));
    this.backend.fotos(c).forEach(x => anota(x.participanteId, x.nome));
    this.pessoas = [...porPessoa.entries()]
      .sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([id, qtd]) => {
        const p = this.backend.participante(id, c);
        return { nome: p?.nome || nomes.get(id) || 'Alguém da galera', qtd, foto: p?.foto, emoji: p?.emoji };
      });

    // ------------------------------------------------ presentes
    const pres = new Map<string, { emoji: string; nome: string; qtd: number }>();
    if (ev.tipo === 'show') {
      for (const g of this.backend.presentes(c)) {
        const x = pres.get(g.emoji) || { emoji: g.emoji, nome: g.tipoNome, qtd: 0 };
        x.qtd++;
        pres.set(g.emoji, x);
      }
    }
    this.presentes = [...pres.values()].sort((a, b) => b.qtd - a.qtd);

    // ------------------------------------------------ parceiro: o estabelecimento no evento
    this.marca = undefined;
    if (this.parceiroId) {
      const pid = this.parceiroId;
      const galera = new Set(participantes.map(p => p.id));
      const doEvento = this.backend.publicacoes(c).filter(p => p.autorId === pid);
      const doPerfil = this.backend.publicacoesDoPerfil(pid).filter(p => p.visivel !== false);
      const pubs = [...doEvento, ...doPerfil];
      const chamados = this.backend.chamadosGarcom(c);
      this.marca = {
        nome: this.backend.conta(pid)?.nome || 'Seu estabelecimento',
        publicacoes: pubs.length,
        vistas: pubs.reduce((a, p) => a + (p.vistosEvento?.[c] || 0), 0),
        curtidas: pubs.reduce((a, p) => a + p.curtidas.filter(id => galera.has(id)).length, 0),
        vistasStories: this.backend.stories(pid).reduce((a, s) => a + s.vistos.filter(id => galera.has(id)).length, 0),
        mesas: new Set(participantes.map(p => p.mesa).filter(m => m != null)).size,
        chamados: chamados.length,
        atendidos: chamados.filter(x => x.status === 'atendido').length,
      };
    }

    // ------------------------------------------------ recado mais curtido
    const top = ev.tipo === 'show' ? [...this.backend.recados(c)].sort((a, b) => b.curtidas.length - a.curtidas.length)[0] : undefined;
    this.recadoTop = top && top.curtidas.length ? { nome: top.nome, texto: top.texto, curtidas: top.curtidas.length } : undefined;
  }

  /**
   * Período que o gráfico mostra: do começo do evento (3 h antes) até o fim (finalizou, ou +14 h).
   * Sem horário (ou nada caiu ali): as 14 h com mais movimento, pra um ponto solto não esticar tudo.
   */
  private janela(ev: Evento, ts: number[]): [number, number] | null {
    if (!ts.length) return null;
    if (ev.data) {
      const [a, m, d] = ev.data.split('-').map(Number);
      const [hh, mm] = (ev.hora || '18:00').split(':').map(Number);
      const ini = new Date(a, m - 1, d, hh || 0, mm || 0).getTime();
      const j: [number, number] = [ini - 3 * 3600_000, ev.encerradoEm ? Math.max(ev.encerradoEm, ini) + 1800_000 : ini + 14 * 3600_000];
      if (ts.filter(t => t >= j[0] && t <= j[1]).length >= Math.max(1, ts.length * .3)) return j;
    }
    // sem horário (ou nada caiu ali): as 14 h com mais movimento
    const o = [...ts].sort((x, y) => x - y);
    const largura = 14 * 3600_000;
    let melhor: [number, number] = [o[0], o[0]], max = 0;
    for (let i = 0, k = 0; i < o.length; i++) {
      while (o[i] - o[k] > largura) k++;
      if (i - k + 1 > max) { max = i - k + 1; melhor = [o[k], o[i]]; }
    }
    return melhor;
  }

  get maiorPresente(): number {
    return Math.max(1, ...this.presentes.map(p => p.qtd));
  }

  get dataEvento(): string {
    const e = this.evento;
    if (!e?.data) return '';
    const [a, m, d] = e.data.split('-');
    return `${d}/${m}/${a}${e.hora ? ' · ' + e.hora : ''}`;
  }

  inicial(nome: string): string {
    return (nome || '?').trim().charAt(0).toUpperCase();
  }

  /** Texto pronto pra mandar no WhatsApp / postar. */
  private textoResumo(): string {
    const e = this.evento!;
    const l = [`📊 Relatório CONNECT — ${e.titulo}`, e.local ? `📍 ${e.local}${this.dataEvento ? ' · ' + this.dataEvento : ''}` : '', ''];
    l.push(`👥 ${this.publico} pessoas no app · ${this.engajados}% participaram`);
    if (this.marca) {
      const m = this.marca;
      l.push('', `🏠 ${m.nome} no evento:`);
      l.push(`👁️ ${m.vistas} visualizações nas publicações · ❤️ ${m.curtidas} curtidas da galera`);
      if (m.vistasStories) l.push(`▶️ ${m.vistasStories} views nos stories`);
      if (m.mesas) l.push(`🪑 ${m.mesas} mesas ocupadas`);
      if (m.chamados) l.push(`🙋 ${m.chamados} chamados do garçom (${m.atendidos} atendidos)`);
      l.push('');
    }
    l.push(`⚡ ${this.interacoes} interações${this.pico ? ` · pico às ${this.pico.rotulo}` : ''}`);
    this.numeros.forEach(n => l.push(`• ${n.valor} ${n.rotulo}`));
    if (this.musicas.length) { l.push('', '🎵 Mais pedidas:'); this.musicas.slice(0, 3).forEach((m, i) => l.push(`${i + 1}. ${m.musica} — ${m.artista} (${m.pedidos}x)`)); }
    if (this.presentes.length) l.push('', '🎁 ' + this.presentes.map(p => `${p.emoji} ${p.qtd}`).join('  '));
    return l.filter((x, i, arr) => x || arr[i - 1]).join('\n');
  }

  async compartilhar(): Promise<void> {
    const texto = this.textoResumo();
    try {
      if (navigator.share) { await navigator.share({ title: 'Relatório do evento', text: texto }); return; }
    } catch (e: any) {
      if (e?.name === 'AbortError') return;
    }
    try {
      await navigator.clipboard.writeText(texto);
      this.envio.aviso('Resumo copiado! Cole no WhatsApp ou onde quiser', 'sucesso');
    } catch {
      this.envio.aviso('Não deu pra copiar agora.', 'erro');
    }
  }

  trackBarra(_: number, b: Barra) {
    return b.inicio;
  }
}

function hora(t: number): string {
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function duracao(ms: number): string {
  const min = Math.round(ms / 60000);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
}
