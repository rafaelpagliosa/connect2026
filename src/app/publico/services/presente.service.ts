import { Injectable } from '@angular/core';

import { BackendService } from '../../core/backend.service';
import { Conta, tempoRelativo } from '../../core/modelos';
import { SessaoService } from '../../core/sessao.service';

export interface PresenteTipo {
  id: string;
  emoji: string;
  nome: string;
}

export interface PresenteEnviado {
  de: string;
  emoji: string;
  nome: string;
  tempo: string;
  meu?: boolean;
}

/**
 * Presentes (emojis) que o público manda pro ARTISTA do evento (o dono).
 * Ficam no backend (hoje o simulado).
 */
@Injectable({
  providedIn: 'root'
})
export class PresenteService {

  readonly tipos: PresenteTipo[] = [
    { id: 'musica', emoji: '🎵', nome: 'Música' },
    { id: 'coracao', emoji: '❤️', nome: 'Coração' },
    { id: 'fogo', emoji: '🔥', nome: 'Fogo' },
    { id: 'brinde', emoji: '🍻', nome: 'Brinde' },
    { id: 'festa', emoji: '🎉', nome: 'Festa' },
    { id: 'rosa', emoji: '🌹', nome: 'Rosa' },
    { id: 'estrela', emoji: '⭐', nome: 'Estrela' },
    { id: 'coroa', emoji: '👑', nome: 'Coroa' },
  ];

  constructor(
    private backend: BackendService,
    private sessao: SessaoService
  ) { }

  /** Quem recebe os presentes: o dono do evento. */
  artista(idEvento: any): Conta | undefined {
    return this.backend.conta(this.backend.evento(String(idEvento))?.donoId);
  }

  recentes(idEvento: any): PresenteEnviado[] {
    const eu = this.sessao.pessoaId;
    return this.backend.presentes(String(idEvento)).map(p => ({
      de: p.nome, emoji: p.emoji, nome: p.tipoNome, tempo: tempoRelativo(p.criadoEm), meu: p.participanteId === eu,
    }));
  }

  /** Manda o presente. Sem conta não manda (abre "Crie sua conta") e devolve false. */
  enviar(idEvento: any, de: string, tipo: PresenteTipo): boolean {
    if (!this.backend.exigirConta()) return false; // sem conta: abre "Crie sua conta"
    const codigo = String(idEvento);
    const p = this.backend.participante(this.sessao.pessoaId, codigo)
      || { id: this.sessao.pessoaId, codigo, nome: de, mesa: null, criadoEm: Date.now() };
    this.backend.presentear(codigo, p, tipo.emoji, tipo.nome);
    return true;
  }
}
