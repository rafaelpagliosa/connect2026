import { abrirEventoDeFora } from '../../core/entrar-evento';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { Subscription, debounceTime } from 'rxjs';

import { BackendService } from '../../core/backend.service';
import { EnvioService } from '../../core/envio.service';
import { AparenciaService } from '../../core/aparencia.service';
import { AvisoSeguindo, AvisosSeguindoService } from '../../core/avisos-seguindo.service';
import { Conta, Evento, NOMES_PAPEL, NOMES_TIPO, dataEvento } from '../../core/modelos';

/**
 * /seguindo — conta do público: avisos dos shows de quem a pessoa segue
 * (ao vivo, hoje, amanhã, evento novo), a agenda e a lista de quem ela segue.
 */
@Component({
  selector: 'app-seguindo',
  templateUrl: './seguindo.component.html',
  styleUrls: ['./seguindo.component.scss'],
  standalone: false,
})
export class SeguindoComponent implements OnInit, OnDestroy {

  aba: 'avisos' | 'contas' = 'avisos';
  avisos: AvisoSeguindo[] = [];
  agenda: Evento[] = [];
  contas: Conta[] = [];
  /** Avisos que eram novos quando a tela abriu (ficam destacados até sair). */
  novos = new Set<string>();
  /** Deixou de seguir agora: continua na lista com o botão "Seguir" (pra desfazer). */
  private soltos = new Set<string>();
  carregando = true;

  readonly nomesTipo = NOMES_TIPO;
  private sub?: Subscription;

  constructor(
    private backend: BackendService,
    public servico: AvisosSeguindoService,
    private router: Router,
    private envio: EnvioService,
    private aparencia: AparenciaService,
  ) { }

  get logado(): boolean {
    return this.servico.contaPublica;
  }

  get escuro(): boolean {
    return document.body.classList.contains('dark');
  }

  trocarTema(): void {
    this.aparencia.mudar({ tema: this.escuro ? 'light' : 'dark' });
  }

  async ngOnInit(): Promise<void> {
    // a sessão pode demorar um pouquinho pra aparecer ao abrir direto no link
    for (let i = 0; i < 25 && !this.logado; i++) await new Promise(r => setTimeout(r, 150));
    this.carregando = false;
    this.atualizar(true);
    this.sub = this.backend.mudou$.pipe(debounceTime(400)).subscribe(() => this.atualizar(false));
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
    this.servico.marcarTodosVistos();
  }

  private atualizar(primeira: boolean): void {
    this.avisos = this.servico.avisos();
    if (primeira) {
      this.novos = new Set(this.avisos.filter(a => !this.servico.visto(a)).map(a => a.id));
      this.servico.marcarTodosVistos();
    }
    const comAviso = new Set(this.avisos.map(a => a.evento.codigo));
    this.agenda = this.backend.proximosDeQuemSigo().filter(e => !comAviso.has(e.codigo));
    const ids = new Set([...this.backend.contasQueSigo(), ...this.soltos]);
    this.contas = [...ids].map(id => this.backend.conta(id)).filter((c): c is Conta => !!c)
      .sort((a, b) => a.nome.localeCompare(b.nome));
  }

  // ------------------------------------------------------------ textos
  titulo(a: AvisoSeguindo): string {
    switch (a.tipo) {
      case 'aovivo': return `${a.conta.nome} está ao vivo agora`;
      case 'hoje': return `É hoje! ${a.conta.nome}${a.evento.hora ? ' às ' + a.evento.hora : ''}`;
      case 'amanha': return `Amanhã tem ${a.conta.nome}${a.evento.hora ? ' às ' + a.evento.hora : ''}`;
      default: return `${a.conta.nome} marcou um evento novo`;
    }
  }

  quando(e: Evento): string {
    return dataEvento(e) || 'Data a confirmar';
  }

  papel(c: Conta): string {
    return NOMES_PAPEL[c.papel] || '';
  }

  inicial(nome?: string): string {
    return ((nome || '?').trim().charAt(0) || '?').toUpperCase();
  }

  donoDe(e: Evento): Conta | undefined {
    return this.backend.conta(e.donoId);
  }

  /** Próximo evento da conta (pra mostrar na lista de quem eu sigo). */
  proximoDe(c: Conta): Evento | undefined {
    return this.backend.proximosDeQuemSigo().find(e => e.donoId === c.id || e.parceiros.includes(c.id));
  }

  sigo(c: Conta): boolean {
    return this.backend.sigo(c.id);
  }

  // ------------------------------------------------------------ ações
  abrirEvento(e: Evento): void {
    abrirEventoDeFora(e, this.backend, this.router, this.envio);
  }


  abrirPerfil(c: Conta): void {
    this.router.navigate(['/perfil', c.id]);
  }

  async alternarSeguir(c: Conta): Promise<void> {
    const seguir = !this.sigo(c);
    if (!seguir) this.soltos.add(c.id); else this.soltos.delete(c.id);
    try {
      await this.backend.seguir(c.id, seguir);
      this.envio.aviso(seguir ? `Seguindo ${c.nome} de novo` : `Você deixou de seguir ${c.nome}`, 'sucesso');
    } catch { /* o backend já avisa o erro */ }
    this.atualizar(false);
  }

  entrar(): void {
    this.backend.abrirConta('entrar');
  }

  criar(): void {
    this.backend.abrirConta('criar');
  }

  trackAviso = (_: number, a: AvisoSeguindo) => a.id;
  trackEv = (_: number, e: Evento) => e.codigo;
  trackConta = (_: number, c: Conta) => c.id;
}
