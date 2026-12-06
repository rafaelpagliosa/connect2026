import { Component } from '@angular/core';
import { ActivatedRoute } from '@angular/router';

import { NavegacaoService } from '../../core/navegacao.service';

/**
 * DADOS DA EMPRESA que aparecem nos Termos e na Política de Privacidade.
 * Preencha antes de publicar o app.
 */
export const EMPRESA = {
  nome: '[NOME DA EMPRESA]',
  cnpj: '[CNPJ]',
  endereco: '[ENDEREÇO COMPLETO]',
  email: '[E-MAIL DE CONTATO]',
  foro: '[CIDADE/UF]',
  atualizadoEm: '30 de novembro de 2026',
};

/** Termos de uso (/termos) e Política de privacidade (/privacidade). */
@Component({
    selector: 'app-legal',
    templateUrl: './legal.component.html',
    styleUrls: ['./legal.component.scss'],
    standalone: false
})
export class LegalComponent {
  readonly e = EMPRESA;
  readonly doc: 'termos' | 'privacidade';

  constructor(route: ActivatedRoute, private nav: NavegacaoService) {
    this.doc = route.snapshot.data['doc'] === 'termos' ? 'termos' : 'privacidade';
  }

  get titulo(): string {
    return this.doc === 'termos' ? 'Termos de uso' : 'Política de privacidade';
  }

  voltar(): void {
    this.nav.voltar('/');
  }
}
