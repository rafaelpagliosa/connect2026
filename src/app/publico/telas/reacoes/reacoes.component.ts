import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Subscription, interval, merge } from 'rxjs';

import { BackendService } from '../../../core/backend.service';
import { Reacao, novoId } from '../../../core/modelos';
import { PerfilService } from '../../services/perfil.service';

interface Bolha {
  id: string;
  emoji: string;
  x: number;
  dur: number;
}

/** Humor: a plateia reage ao vivo; o termômetro mostra o quanto a sala tá rindo. */
@Component({
    selector: 'app-reacoes',
    templateUrl: './reacoes.component.html',
    styleUrls: ['./reacoes.component.scss'],
    standalone: false
})
export class ReacoesComponent implements OnInit, OnDestroy {

  readonly botoes = [
    { emoji: '😂', nome: 'Rindo' },
    { emoji: '🤣', nome: 'Chorando de rir' },
    { emoji: '👏', nome: 'Aplausos' },
    { emoji: '🔥', nome: 'Pesado' },
    { emoji: '💀', nome: 'Morri' },
    { emoji: '😱', nome: 'Chocado' },
  ];

  constructor(
    private route: ActivatedRoute,
    private backend: BackendService,
    private perfilService: PerfilService
  ) { }

  codigo = '';
  recentes: Reacao[] = [];
  totais: Record<string, number> = {};
  bolhas: Bolha[] = [];
  private vistas = new Set<string>();
  private sub?: Subscription;

  ngOnInit(): void {
    this.codigo = this.route.snapshot.paramMap.get('id') || '';
    // atualiza com cada reação nova e a cada segundo (o termômetro "esfria" com o tempo)
    this.sub = merge(this.backend.aoVivo(() => 0), interval(1000)).subscribe(() => this.atualizar());
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  private atualizar(): void {
    this.recentes = this.backend.reacoesRecentes(this.codigo, 30);
    this.totais = this.backend.totalReacoes(this.codigo);

    // reações novas de qualquer pessoa sobem como bolhas
    for (const r of this.backend.reacoesRecentes(this.codigo, 4)) {
      if (!this.vistas.has(r.id)) {
        this.vistas.add(r.id);
        this.soltarBolha(r.emoji);
      }
    }
  }

  /** 0–100: reações dos últimos 30s (40 reações = sala explodindo). */
  get nivel(): number {
    return Math.min(100, Math.round(this.recentes.length * 100 / 40));
  }

  get rotulo(): string {
    const n = this.nivel;
    if (n < 10) return 'Silêncio…';
    if (n < 35) return 'Uns risinhos';
    if (n < 65) return 'A sala tá rindo!';
    if (n < 90) return 'Gargalhada geral!';
    return 'NINGUÉM RESPIRA';
  }

  reagir(emoji: string): void {
    const id = this.perfilService.pessoaId;
    this.backend.reagir(this.codigo, id, emoji);
    try { navigator.vibrate?.(12); } catch { }
  }

  total(emoji: string): number {
    return this.totais[emoji] || 0;
  }

  private soltarBolha(emoji: string): void {
    if (this.bolhas.length > 40) return;
    const b: Bolha = { id: novoId(), emoji, x: 8 + Math.random() * 84, dur: 1800 + Math.random() * 1200 };
    this.bolhas.push(b);
    setTimeout(() => this.bolhas = this.bolhas.filter(x => x.id !== b.id), b.dur + 100);
  }

  trackBolha(_: number, b: Bolha) {
    return b.id;
  }
}
