import { AlvoModeracao } from '../../../compartilhado/moderar/moderar.component';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ToastController } from '@ionic/angular';
import { Subscription } from 'rxjs';

import { BackendService } from '../../../core/backend.service';
import { Tema } from '../../../core/modelos';
import { EnvioService } from '../../../core/envio.service';
import { PerfilService } from '../../services/perfil.service';

/** Humor: a plateia sugere temas pro comediante improvisar e vota nos melhores. */
@Component({
    selector: 'app-temas',
    templateUrl: './temas.component.html',
    styleUrls: ['./temas.component.scss'],
    standalone: false
})
export class TemasComponent implements OnInit, OnDestroy {
  /** Tema aberto nas ações de moderação. */
  moderando: AlvoModeracao | null = null;

  get souModerador(): boolean {
    return this.backend.souModerador(String(this.codigo));
  }

  moderar(t: Tema): void {
    this.moderando = { tipo: 'tema', id: t.id, autorId: t.participanteId, autorNome: t.nome, texto: t.texto };
  }


  /** Os dados já chegaram do banco? (enquanto não, mostra o skeleton) */
  get pronto(): boolean {
    return this.backend.pronto('humor', String(this.codigo));
  }

  constructor(
    private envio: EnvioService,
    private route: ActivatedRoute,
    private router: Router,
    private backend: BackendService,
    private perfilService: PerfilService,
    private toast: ToastController
  ) { }

  codigo = '';
  eu = '';
  temas: Tema[] = [];
  texto = '';
  private sub?: Subscription;

  ngOnInit(): void {
    this.codigo = this.route.snapshot.paramMap.get('id') || '';
    this.eu = this.perfilService.pessoaId;
    this.sub = this.backend.aoVivo(() => this.backend.temas(this.codigo)).subscribe(t => this.temas = t);
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  async sugerir(): Promise<void> {
    if (!this.backend.exigirConta()) return; // sem conta: abre "Crie sua conta" (o texto digitado fica)
    const texto = this.texto.trim();
    if (!texto) return;
    const p = this.perfilService.participante(this.codigo);
    if (!p) {
      this.router.navigate(['evento/inicio'], { queryParams: { codigo: this.codigo } });
      return;
    }
    this.backend.sugerirTema(this.codigo, p, texto);
    this.texto = '';
    this.envio.enviado('Tema enviado!', { sub: 'Agora é torcer pra ele ser escolhido', icone: 'bulb' });
  }

  votei(t: Tema): boolean {
    return t.votos.includes(this.eu);
  }

  votar(t: Tema): void {
    if (t.usado) return;
    this.backend.votarTema(t.id, this.eu);
  }
}
