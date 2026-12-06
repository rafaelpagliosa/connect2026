import { Injectable } from '@angular/core';

import { BackendService } from '../../core/backend.service';
import { SessaoService } from '../../core/sessao.service';
import { DURACAO_STORY_MS } from '../../core/modelos';

export interface Notificacao {
  id: string;
  icone: string;
  /** cor do círculo do ícone */
  cor: 'brand' | 'quente' | 'verde' | 'roxo';
  texto: string;
  /** quando apareceu pra mim (primeira vez que o app viu) */
  quando: number;
  lida: boolean;
  /** tela que abre ao tocar (relativa ao evento) */
  rota: string;
}

interface Visto { t: number; lida?: boolean }

/**
 * Notificações do público dentro do evento, montadas com o que já existe no app
 * (não precisa de tabela nova): pedido tocado/recusado, hype nos pedidos, curtidas e
 * recado fixado, reações nas fotos, mensagem do artista, story novo e sorteio.
 *
 * Cada aviso tem um id estável; o app guarda (no aparelho) quando viu cada um e se já leu.
 * Contadores (ex.: hypes) entram no id, então cada aumento vira um aviso novo.
 */
@Injectable({ providedIn: 'root' })
export class NotificacoesService {
  private cache = new Map<string, { em: number; lista: Notificacao[] }>();

  constructor(private backend: BackendService, private sessao: SessaoService) {
    this.backend.mudou$.subscribe(() => this.cache.clear());
  }

  private chave(codigo: string): string {
    return 'cf-notif-' + codigo + '-' + this.sessao.pessoaId;
  }

  private lerVistos(codigo: string): Record<string, Visto> {
    try { return JSON.parse(localStorage.getItem(this.chave(codigo)) || '{}') || {}; } catch { return {}; }
  }

  private gravarVistos(codigo: string, v: Record<string, Visto>): void {
    // guarda só os 300 mais recentes
    const ids = Object.keys(v).sort((a, b) => v[b].t - v[a].t).slice(0, 300);
    const out: Record<string, Visto> = {};
    ids.forEach(id => out[id] = v[id]);
    try { localStorage.setItem(this.chave(codigo), JSON.stringify(out)); } catch { /* cheio */ }
  }

  /** Lista (mais nova primeiro). Recalcula só quando algo muda no backend (ou a cada 20 s). */
  lista(codigo: string): Notificacao[] {
    if (!codigo) return [];
    const c = this.cache.get(codigo);
    if (c && Date.now() - c.em < 20000) return c.lista;
    const lista = this.montar(codigo);
    this.cache.set(codigo, { em: Date.now(), lista });
    return lista;
  }

  naoLidas(codigo: string): number {
    return this.lista(codigo).filter(n => !n.lida).length;
  }

  marcarTodasLidas(codigo: string): void {
    const v = this.lerVistos(codigo);
    this.lista(codigo).forEach(n => v[n.id] = { t: v[n.id]?.t || n.quando, lida: true });
    this.gravarVistos(codigo, v);
    this.cache.delete(codigo);
  }

  private montar(codigo: string): Notificacao[] {
    const eu = this.sessao.pessoaId;
    const ev = this.backend.evento(codigo);
    if (!eu || !ev) return [];
    const artista = this.backend.conta(ev.donoId)?.nome || 'O artista';
    const brutas: Omit<Notificacao, 'quando' | 'lida'>[] = [];
    const base: Record<string, number> = {}; // id -> data "de verdade" (quando o app sabe)
    const add = (n: Omit<Notificacao, 'quando' | 'lida'>, quando?: number) => {
      brutas.push(n);
      if (quando) base[n.id] = quando;
    };

    // o artista me escolheu como moderador(a)
    if (this.backend.ehModerador(codigo, eu)) {
      add({ id: 'moderador:' + codigo, icone: 'shield-checkmark', cor: 'roxo', texto: `${artista} te escolheu como moderador(a) deste evento 🛡️ Toque no escudo lá em cima pra ver o que dá pra fazer.`, rota: 'home' });
    }

    // pedidos de música
    for (const p of this.backend.pedidos(codigo).filter(x => x.participanteId === eu)) {
      if (p.status === 'tocando') add({ id: 'tocando:' + p.id, icone: 'musical-notes', cor: 'brand', texto: `Tocando agora: “${p.musica}”, o seu pedido!`, rota: 'musicas' });
      if (p.status === 'tocada') add({ id: 'tocada:' + p.id, icone: 'checkmark-circle', cor: 'verde', texto: `${artista} tocou “${p.musica}”, o seu pedido 🎶`, rota: 'musicas' });
      if (p.status === 'recusada') add({ id: 'recusada:' + p.id, icone: 'close-circle', cor: 'quente', texto: `${artista} não vai tocar “${p.musica}”${p.motivo ? ' (' + p.motivo + ')' : ''}`, rota: 'musicas' });
      const outros = p.hypes.filter(h => h !== eu).length;
      if (outros > 0) add({ id: `hype:${p.id}:${outros}`, icone: 'flame', cor: 'quente', texto: `${outros} ${outros === 1 ? 'pessoa deu' : 'pessoas deram'} hype no seu pedido “${p.musica}”`, rota: 'musicas' });
    }

    // recados
    for (const r of this.backend.recados(codigo).filter(x => x.participanteId === eu)) {
      const curt = r.curtidas.filter(x => x !== eu);
      if (curt.length) {
        const ultimo = this.backend.participante(curt[curt.length - 1], codigo)?.nome || 'Alguém';
        const resto = curt.length - 1;
        add({ id: `curt:${r.id}:${curt.length}`, icone: 'heart', cor: 'quente', texto: `${ultimo}${resto ? ` e mais ${resto}` : ''} curtiu seu recado “${corta(r.texto)}”`, rota: 'comentarios' });
      }
      if (r.fixadoEm) add({ id: 'fixado:' + r.id, icone: 'pin', cor: 'brand', texto: `${artista} fixou seu recado no topo do mural 📌`, rota: 'comentarios' }, r.fixadoEm);
    }

    // reações nas minhas fotos
    for (const f of this.backend.fotos(codigo).filter(x => x.participanteId === eu)) {
      const res = this.backend.reacoesResumo('foto', f.id);
      const total = res.reduce((s, x) => s + x.qtd, 0);
      if (total > 0) add({ id: `reac:${f.id}:${total}`, icone: 'images', cor: 'roxo', texto: `Sua foto recebeu ${total} ${total === 1 ? 'reação' : 'reações'} ${res.slice(0, 3).map(x => x.emoji).join('')}`, rota: 'fotos' });
    }

    // mensagem do artista
    for (const m of this.backend.mensagensArtista(codigo).filter(x => x.para === eu)) {
      add({ id: 'msgart:' + m.id, icone: 'mail', cor: 'brand', texto: `${artista} te mandou uma mensagem: “${corta(m.texto)}”`, rota: 'mensagens/artista' }, m.criadoEm);
    }

    // story novo do artista / parceiros (últimas 24 h, que eu não vi)
    for (const id of [ev.donoId, ...(ev.parceiros || [])]) {
      const conta = this.backend.conta(id);
      const novos = this.backend.stories(id).filter(s => Date.now() - s.criadoEm < DURACAO_STORY_MS && !s.vistos.includes(eu));
      if (conta && novos.length) {
        const ult = novos[novos.length - 1];
        add({ id: 'story:' + ult.id, icone: 'aperture', cor: 'roxo', texto: `${conta.nome} postou ${novos.length > 1 ? novos.length + ' stories novos' : 'um story novo'}`, rota: '' }, ult.criadoEm);
      }
    }

    // sorteio
    for (const s of this.backend.sorteios(codigo).filter(x => x.status === 'sorteado' && x.participantes.includes(eu))) {
      const ganhei = s.vencedorId === eu;
      add({
        id: 'sorteio:' + s.id, icone: ganhei ? 'trophy' : 'gift', cor: ganhei ? 'verde' : 'brand',
        texto: ganhei ? `Você ganhou o sorteio: ${s.premio}! 🎉` : `Saiu o resultado do sorteio (${s.premio}). Não foi dessa vez!`, rota: '',
      }, s.sorteadoEm);
    }

    // junta com o que o aparelho já viu (data da 1ª vez e se leu)
    const vistos = this.lerVistos(codigo);
    let mudou = false;
    const agora = Date.now();
    const lista = brutas.map(n => {
      let v = vistos[n.id];
      if (!v) { v = vistos[n.id] = { t: base[n.id] || agora }; mudou = true; }
      return { ...n, quando: v.t, lida: !!v.lida };
    }).sort((a, b) => b.quando - a.quando);
    if (mudou) this.gravarVistos(codigo, vistos);
    return lista;
  }
}

function corta(t: string, n = 40): string {
  t = (t || '').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}
