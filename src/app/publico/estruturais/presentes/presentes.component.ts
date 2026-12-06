import { Component, EventEmitter, Input, OnDestroy, OnInit, Output } from '@angular/core';

import { Conta } from '../../../core/modelos';
import { PerfilService } from '../../services/perfil.service';
import { PresenteService, PresenteTipo } from '../../services/presente.service';

interface Gota {
  x: number;
  delay: number;
  dur: number;
  size: number;
}

/**
 * Gaveta "Mandar presente pro artista": escolhe o emoji e manda.
 * Ao enviar, faz uma chuva do emoji subindo pela tela e depois fecha.
 */
@Component({
    selector: 'app-presentes',
    templateUrl: './presentes.component.html',
    styleUrls: ['./presentes.component.scss'],
    standalone: false
})
export class PresentesComponent implements OnInit, OnDestroy {

  @Input() idEvento: any;
  @Input() tipoInicial?: string;
  @Output() fechar = new EventEmitter<void>();

  constructor(
    private perfilService: PerfilService,
    public presenteService: PresenteService
  ) { }

  tipo!: PresenteTipo;
  artista?: Conta;
  enviado = false;
  chuva: Gota[] = [];
  private timer: any;

  ngOnInit(): void {
    this.artista = this.presenteService.artista(this.idEvento);
    const tipos = this.presenteService.tipos;
    this.tipo = tipos.find(t => t.id === this.tipoInicial) || tipos[1];
  }

  ngOnDestroy(): void {
    clearTimeout(this.timer);
  }

  enviar(): void {
    const perfil = this.perfilService.obter(this.idEvento);
    // sem conta não manda: fecha aqui e fica só o "Crie sua conta" (nada de chuva de mentira)
    if (!this.presenteService.enviar(this.idEvento, perfil?.nome || 'Você', this.tipo)) {
      this.fechar.emit();
      return;
    }

    this.chuva = document.body.classList.contains('cf-leve') ? [] : Array.from({ length: 18 }, () => ({
      x: 4 + Math.random() * 88,
      delay: Math.random() * 700,
      dur: 1600 + Math.random() * 900,
      size: 28 + Math.random() * 26,
    }));
    this.enviado = true;
    this.timer = setTimeout(() => this.fechar.emit(), 2800);
  }
}
