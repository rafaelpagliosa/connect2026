import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';

import { BackendService } from '../../../core/backend.service';
import { Enquete } from '../../../core/modelos';
import { PerfilService } from '../../services/perfil.service';

/** Palestra: enquetes ao vivo. Vota e vê o resultado na hora. */
@Component({
    selector: 'app-enquetes',
    templateUrl: './enquetes.component.html',
    styleUrls: ['./enquetes.component.scss'],
    standalone: false
})
export class EnquetesComponent implements OnInit, OnDestroy {

  /** Os dados já chegaram do banco? (enquanto não, mostra o skeleton) */
  get pronto(): boolean {
    return this.backend.pronto('palestra', String(this.codigo));
  }

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private backend: BackendService,
    private perfilService: PerfilService
  ) { }

  codigo = '';
  eu = '';
  enquetes: Enquete[] = [];
  private sub?: Subscription;

  ngOnInit(): void {
    this.codigo = this.route.snapshot.paramMap.get('id') || '';
    this.eu = this.perfilService.pessoaId;
    this.sub = this.backend.aoVivo(() => this.backend.enquetes(this.codigo))
      .subscribe(lista => this.enquetes = lista);
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  get abertas(): Enquete[] {
    return this.enquetes.filter(e => e.aberta);
  }

  get encerradas(): Enquete[] {
    return this.enquetes.filter(e => !e.aberta);
  }

  meuVoto(e: Enquete): string | undefined {
    return e.votos[this.eu];
  }

  totalVotos(e: Enquete): number {
    return Object.keys(e.votos).length;
  }

  votos(e: Enquete, opcaoId: string): number {
    return Object.values(e.votos).filter(v => v === opcaoId).length;
  }

  pct(e: Enquete, opcaoId: string): number {
    const total = this.totalVotos(e);
    return total ? Math.round(this.votos(e, opcaoId) * 100 / total) : 0;
  }

  vencedora(e: Enquete, opcaoId: string): boolean {
    const max = Math.max(...e.opcoes.map(o => this.votos(e, o.id)));
    return max > 0 && this.votos(e, opcaoId) === max;
  }

  /** Mostra resultado depois de votar ou quando encerrou. */
  mostraResultado(e: Enquete): boolean {
    return !!this.meuVoto(e) || !e.aberta;
  }

  votar(e: Enquete, opcaoId: string): void {
    if (!e.aberta) return;
    if (!this.perfilService.participante(this.codigo)) {
      this.router.navigate(['evento/inicio'], { queryParams: { codigo: this.codigo }, replaceUrl: true });
      return;
    }
    this.backend.votar(e.id, this.eu, opcaoId);
  }
}
