import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';

import { BackendService } from '../../core/backend.service';
import { Participante, Redes, Semaforo } from '../../core/modelos';
import { SessaoService } from '../../core/sessao.service';

export interface Perfil {
  nome: string;
  mesa: number | null; // null = sem mesa
  foto?: string;   // foto do perfil (data URL, já reduzida)
  emoji?: string;  // avatar de emoji, quando não tem foto
  aceitouPrivacidade?: boolean;
  aceitouEm?: string; // data/hora do aceite (ISO)
  nascimento?: string; // 'AAAA-MM-DD' (privado: só você e o dono do evento)
  redes?: Redes;       // redes sociais (a galera do evento vê)
  semaforo?: Semaforo; // solteiro / comprometido (só com o recurso ligado)
  bio?: string;        // frase curta do perfil
  handle?: string;     // @ da conta
}

export interface Pessoa {
  id: string;
  nome: string;
  foto?: string;
  emoji?: string;
  voce?: boolean;
}

export interface Mesa {
  numero: number;
  pessoas: Pessoa[];
}

/**
 * Perfil do participante (nome + mesa + foto) no evento, e quem está em cada mesa.
 *
 * Os dados ficam no backend (hoje o simulado — BackendService). A "pessoa"
 * desta aba/aparelho vem da SessaoService.
 *
 * Mesa: a gente não controla o salão — "mesa" é só o número que a pessoa
 * informou, e o mapa é ILUSTRATIVO (agrupa quem digitou o mesmo número).
 */
@Injectable({
  providedIn: 'root'
})
export class PerfilService {

  /** Avisa quando o perfil é salvo (pra barra de baixo trocar a foto, etc.) */
  readonly mudou = new Subject<void>();

  constructor(
    private backend: BackendService,
    private sessao: SessaoService
  ) { }

  get pessoaId(): string {
    return this.sessao.pessoaId;
  }

  /** Participante completo (com id) — o formato que o backend usa. */
  participante(idEvento: any): Participante | undefined {
    return this.backend.participante(this.pessoaId, String(idEvento));
  }

  obter(idEvento: any): Perfil | null {
    const p = this.participante(idEvento);
    if (!p) return null;
    return {
      nome: p.nome, mesa: p.mesa, foto: p.foto, emoji: p.emoji,
      aceitouPrivacidade: p.aceitouPrivacidade, aceitouEm: p.aceitouEm, nascimento: p.nascimento, redes: p.redes, semaforo: p.semaforo, bio: p.bio, handle: p.handle,
    };
  }

  salvar(idEvento: any, perfil: Perfil): void {
    const atual = this.participante(idEvento);
    this.backend.salvarParticipante({
      id: this.pessoaId,
      codigo: String(idEvento),
      criadoEm: atual?.criadoEm || Date.now(),
      nascimento: atual?.nascimento,
      ...perfil,
    });
    // com conta: guarda também no perfil da conta (próximos eventos já vêm preenchidos)
    this.backend.salvarPerfilSalvo({
      nome: perfil.nome, foto: perfil.foto, emoji: perfil.emoji, redes: perfil.redes, bio: perfil.bio,
      nascimento: perfil.nascimento ?? atual?.nascimento,
      ...(perfil.semaforo !== undefined ? { semaforo: perfil.semaforo } : {}),
    });
    this.mudou.next();
  }

  /** Reduz a foto escolhida pra 320x320 (recorte central) e devolve como data URL. */
  reduzirFoto(arquivo: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const leitor = new FileReader();
      leitor.onerror = reject;
      leitor.onload = () => {
        const img = new Image();
        img.onerror = reject;
        img.onload = () => {
          const lado = 320;
          const corte = Math.min(img.width, img.height);
          const canvas = document.createElement('canvas');
          canvas.width = lado;
          canvas.height = lado;
          canvas.getContext('2d')!.drawImage(
            img,
            (img.width - corte) / 2, (img.height - corte) / 2, corte, corte,
            0, 0, lado, lado
          );
          resolve(canvas.toDataURL('image/jpeg', 0.82));
        };
        img.src = leitor.result as string;
      };
      leitor.readAsDataURL(arquivo);
    });
  }

  /** Mesas que têm alguém (incluindo você), em ordem de número. */
  mesas(idEvento: any): Mesa[] {
    const eu = this.pessoaId;
    const porMesa = new Map<number, Pessoa[]>();

    for (const p of this.backend.participantes(String(idEvento))) {
      if (!p.mesa) continue;
      const lista = porMesa.get(p.mesa) || [];
      const pessoa: Pessoa = { id: p.id, nome: p.nome, foto: p.foto, emoji: p.emoji, voce: p.id === eu };
      // você sempre primeiro na sua mesa
      pessoa.voce ? lista.unshift(pessoa) : lista.push(pessoa);
      porMesa.set(p.mesa, lista);
    }

    return [...porMesa.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([numero, pessoas]) => ({ numero, pessoas }));
  }
}
