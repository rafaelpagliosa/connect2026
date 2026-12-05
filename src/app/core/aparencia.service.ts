import { Injectable } from '@angular/core';

/**
 * Personalização da tela (fica salva no aparelho):
 * tema (escuro / claro / automático), cor de destaque, tamanho do texto, animações e modo leve.
 *
 * O tema continua na chave 'theme' (dark/light), que os outros botões de tema já usam.
 * O resto fica em 'cf-aparencia'.
 */
export type TemaEscolha = 'dark' | 'light' | 'sistema';
export type CorDestaque = 'ciano' | 'violeta' | 'verde' | 'rosa' | 'laranja';
export type TamanhoTexto = 'p' | 'm' | 'g';

export interface Aparencia {
  tema: TemaEscolha;
  cor: CorDestaque;
  texto: TamanhoTexto;
  animacoes: boolean;
  /** Modo leve: menos efeitos pra celular básico (sem desfoque, sem animação, sem chuva de emoji). */
  leve: boolean;
}

/** [cor no escuro, cor no claro, texto de destaque no escuro, texto sobre a cor no escuro, anel rgb] */
export const CORES: Record<CorDestaque, { nome: string; escuro: string; claro: string; textoEscuro: string; sobreEscuro: string; rgb: [string, string]; grad: [string, string]; sobreGrad: string }> = {
  ciano: { nome: 'Ciano', escuro: '#22C3EE', claro: '#0E7490', textoEscuro: '#5DD5F2', sobreEscuro: '#041219', rgb: ['34,195,238', '14,116,144'], grad: ['#00C6FF', '#7CFF5B'], sobreGrad: '#06121A' },
  violeta: { nome: 'Violeta', escuro: '#A78BFA', claro: '#6D28D9', textoEscuro: '#C4B5FD', sobreEscuro: '#12082A', rgb: ['167,139,250', '109,40,217'], grad: ['#9F7AFA', '#F0ABFC'], sobreGrad: '#12082A' },
  verde: { nome: 'Verde', escuro: '#34D399', claro: '#047857', textoEscuro: '#6EE7B7', sobreEscuro: '#03140D', rgb: ['52,211,153', '4,120,87'], grad: ['#34D399', '#D9F99D'], sobreGrad: '#03140D' },
  rosa: { nome: 'Rosa', escuro: '#F472B6', claro: '#BE185D', textoEscuro: '#F9A8D4', sobreEscuro: '#1F0613', rgb: ['244,114,182', '190,24,93'], grad: ['#F472B6', '#FDBA74'], sobreGrad: '#1F0613' },
  laranja: { nome: 'Laranja', escuro: '#FB923C', claro: '#C2410C', textoEscuro: '#FDBA74', sobreEscuro: '#1C0A02', rgb: ['251,146,60', '194,65,12'], grad: ['#FB923C', '#FDE047'], sobreGrad: '#1C0A02' },
};

const ESCALA: Record<TamanhoTexto, string> = { p: '0.92', m: '', g: '1.1' };
const CHAVE = 'cf-aparencia';

@Injectable({ providedIn: 'root' })
export class AparenciaService {
  private atual: Aparencia = { tema: 'dark', cor: 'ciano', texto: 'm', animacoes: true, leve: false };
  private sistema = window.matchMedia?.('(prefers-color-scheme: light)');
  private aplicandoTema = false;

  constructor() {
    this.carregar();
    // automático: acompanha o celular quando ele troca de claro pra escuro
    this.sistema?.addEventListener?.('change', () => { if (this.atual.tema === 'sistema') this.aplicar(); });
    // outro botão de tema (sol/lua do topo) trocou a classe do body: refaz a cor de destaque
    new MutationObserver(() => { if (!this.aplicandoTema) this.aplicarCor(); })
      .observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }

  get valor(): Aparencia {
    return { ...this.atual };
  }

  /** Muda uma ou mais opções, salva e aplica na hora. */
  mudar(p: Partial<Aparencia>): void {
    this.atual = { ...this.atual, ...p };
    try {
      const { tema, ...resto } = this.atual;
      localStorage.setItem(CHAVE, JSON.stringify({ ...resto, sistema: tema === 'sistema' }));
      if (tema !== 'sistema') localStorage.setItem('theme', tema);
    } catch { }
    this.aplicar();
  }

  /** Volta tudo pro padrão do CONNECT. */
  restaurar(): void {
    this.mudar({ tema: 'dark', cor: 'ciano', texto: 'm', animacoes: true, leve: false });
  }

  /** Lê o que ficou salvo e aplica (chamado ao abrir o app). */
  carregar(): void {
    let salvo: any = {};
    try {
      salvo = JSON.parse(localStorage.getItem(CHAVE) || '{}') || {};
      const t = localStorage.getItem('theme');
      this.atual.tema = salvo.sistema ? 'sistema' : (t === 'light' ? 'light' : 'dark');
    } catch { }
    if (salvo.cor in CORES) this.atual.cor = salvo.cor;
    if (['p', 'm', 'g'].includes(salvo.texto)) this.atual.texto = salvo.texto;
    if (typeof salvo.animacoes === 'boolean') this.atual.animacoes = salvo.animacoes;
    if (typeof salvo.leve === 'boolean') this.atual.leve = salvo.leve;
    this.aplicar();
  }

  /** Modo leve ligado? (os componentes usam pra pular efeitos feitos em código) */
  get leve(): boolean {
    return this.atual.leve;
  }

  /** O aparelho parece básico (pouca memória/processador) ou está economizando dados? */
  get celularBasico(): boolean {
    const n: any = navigator;
    return (n.deviceMemory && n.deviceMemory <= 3) || (n.hardwareConcurrency && n.hardwareConcurrency <= 4) || !!n.connection?.saveData;
  }

  private temaEfetivo(): 'dark' | 'light' {
    if (this.atual.tema === 'sistema') return this.sistema?.matches ? 'light' : 'dark';
    return this.atual.tema;
  }

  private aplicar(): void {
    const b = document.body;
    const tema = this.temaEfetivo();
    if (!b.classList.contains(tema)) {
      this.aplicandoTema = true;
      b.classList.remove('dark', 'light');
      b.classList.add(tema);
      // o observer roda depois (microtarefa): libera em seguida
      queueMicrotask(() => (this.aplicandoTema = false));
    }
    b.classList.toggle('cf-sem-animacao', !this.atual.animacoes || this.atual.leve);
    b.classList.toggle('cf-leve', this.atual.leve);
    b.style.setProperty('zoom', ESCALA[this.atual.texto]);
    this.aplicarCor();
  }

  /** Cor de destaque: sobrescreve os tokens da marca no body (ciano = padrão, limpa). */
  private aplicarCor(): void {
    const s = document.body.style;
    const props = ['--cf-primary', '--cf-on-primary', '--cf-accent-text', '--cf-ring', '--cf-grad', '--cf-on-grad', '--ion-color-primary', '--cf-reflexo-1', '--cf-reflexo-2'];
    if (this.atual.cor === 'ciano') {
      props.forEach(p => s.removeProperty(p));
      return;
    }
    const c = CORES[this.atual.cor];
    const claro = document.body.classList.contains('light');
    const cor = claro ? c.claro : c.escuro;
    const sobre = claro ? '#FFFFFF' : c.sobreEscuro;
    s.setProperty('--cf-primary', cor);
    s.setProperty('--cf-on-primary', sobre);
    s.setProperty('--cf-on-grad', c.sobreGrad);
    s.setProperty('--cf-accent-text', claro ? c.claro : c.textoEscuro);
    s.setProperty('--cf-ring', `0 0 0 3px rgba(${claro ? c.rgb[1] : c.rgb[0]}, ${claro ? '.22' : '.28'})`);
    // botões e destaques: degradê da cor escolhida (o mesmo no claro e no escuro)
    s.setProperty('--cf-grad', `linear-gradient(120deg, ${c.grad[0]} 0%, ${c.grad[1]} 100%)`);
    s.setProperty('--ion-color-primary', cor);
    // faixa que passa no logo CONNECT
    s.setProperty('--cf-reflexo-1', c.grad[0]);
    s.setProperty('--cf-reflexo-2', c.grad[1]);
  }
}
