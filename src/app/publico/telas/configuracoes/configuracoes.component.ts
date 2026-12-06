import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ToastController } from '@ionic/angular';
import { Subscription } from 'rxjs';

import { AparenciaService, Aparencia, CORES, CorDestaque, TamanhoTexto, TemaEscolha } from '../../../core/aparencia.service';
import { BackendService } from '../../../core/backend.service';
import { DialogoService } from '../../../core/dialogo.service';
import { SupabaseService } from '../../../core/supabase.service';
import { PerfilService } from '../../services/perfil.service';

type Aba = 'tudo' | 'musicas' | 'curtidas' | 'presentes' | 'recados';

interface ItemAtividade {
  tipo: Exclude<Aba, 'tudo'>;
  icone: string;
  titulo: string;
  detalhe: string;
  quando: number;
}

const CHAVE_OCULTAS = 'cf-pubs-ocultas';

/**
 * Configurações e privacidade (do perfil do participante):
 * sua atividade no evento, aparência do app, privacidade e a conta (sair / excluir).
 */
@Component({
    selector: 'app-configuracoes',
    templateUrl: './configuracoes.component.html',
    styleUrls: ['./configuracoes.component.scss'],
    standalone: false
})
export class ConfiguracoesComponent implements OnInit, OnDestroy {
  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private toast: ToastController,
    private backend: BackendService,
    private supabase: SupabaseService,
    private perfilService: PerfilService,
    private dialogo: DialogoService,
    public aparencia: AparenciaService,
  ) { }

  idEvento = '';
  ap: Aparencia = this.aparencia.valor;
  readonly cores = Object.entries(CORES).map(([id, c]) => ({ id: id as CorDestaque, nome: c.nome, cor: `linear-gradient(135deg, ${c.grad[0]}, ${c.grad[1]})` }));
  readonly temas: { id: TemaEscolha; nome: string; icone: string }[] = [
    { id: 'dark', nome: 'Escuro', icone: 'moon-outline' },
    { id: 'light', nome: 'Claro', icone: 'sunny-outline' },
    { id: 'sistema', nome: 'Automático', icone: 'phone-portrait-outline' },
  ];
  readonly tamanhos: { id: TamanhoTexto; nome: string }[] = [
    { id: 'p', nome: 'Menor' }, { id: 'm', nome: 'Padrão' }, { id: 'g', nome: 'Maior' },
  ];

  aba: Aba = 'tudo';
  readonly abas: { id: Aba; nome: string }[] = [
    { id: 'tudo', nome: 'Tudo' }, { id: 'musicas', nome: 'Músicas pedidas' }, { id: 'curtidas', nome: 'Músicas curtidas' },
    { id: 'presentes', nome: 'Presentes' }, { id: 'recados', nome: 'Recados' },
  ];
  atividade: ItemAtividade[] = [];
  resumo: { valor: number; rotulo: string }[] = [];
  bloqueados: { id: string; nome: string }[] = [];
  ocultas = 0;
  excluindo = false;
  private sub?: Subscription;

  ngOnInit(): void {
    this.idEvento = String(this.route.snapshot.paramMap.get('id') || '');
    this.carregar();
    this.sub = this.backend.mudou$.subscribe(() => this.carregar());
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  get emailConta(): string {
    return this.supabase.emailConta;
  }

  get handle(): string {
    return this.backend.perfilSalvoAtual?.handle || '';
  }

  get itensDaAba(): ItemAtividade[] {
    return this.aba === 'tudo' ? this.atividade : this.atividade.filter(i => i.tipo === this.aba);
  }

  private carregar(): void {
    const c = this.idEvento;
    const eu = this.perfilService.pessoaId;
    const itens: ItemAtividade[] = [];
    const status: Record<string, string> = { fila: 'Na fila', tocando: 'Tocando agora', tocada: 'Já tocou', recusada: 'Recusada' };

    const pedidos = this.backend.pedidos(c);
    for (const p of pedidos.filter(p => p.participanteId === eu)) {
      itens.push({ tipo: 'musicas', icone: 'musical-notes-outline', titulo: p.musica, detalhe: `${p.artista} · ${status[p.status] || ''}`, quando: p.criadoEm });
    }
    for (const p of pedidos.filter(p => p.hypes.includes(eu) && p.participanteId !== eu)) {
      itens.push({ tipo: 'curtidas', icone: 'heart-outline', titulo: p.musica, detalhe: `${p.artista} · pedida por ${p.nome}`, quando: p.criadoEm });
    }
    for (const g of this.backend.presentes(c).filter(g => g.participanteId === eu)) {
      itens.push({ tipo: 'presentes', icone: 'gift-outline', titulo: `${g.emoji} ${g.tipoNome}`, detalhe: 'Presente enviado', quando: g.criadoEm });
    }
    for (const r of this.backend.recados(c).filter(r => r.participanteId === eu)) {
      itens.push({ tipo: 'recados', icone: 'chatbubble-outline', titulo: r.texto, detalhe: `${r.curtidas.length} curtida${r.curtidas.length === 1 ? '' : 's'}`, quando: r.criadoEm });
    }
    this.atividade = itens.sort((a, b) => b.quando - a.quando);
    const conta = (t: Aba) => itens.filter(i => i.tipo === t).length;
    this.resumo = [
      { valor: conta('musicas'), rotulo: 'pedidas' },
      { valor: conta('curtidas'), rotulo: 'curtidas' },
      { valor: conta('presentes'), rotulo: 'presentes' },
      { valor: conta('recados'), rotulo: 'recados' },
    ];

    const gente = this.backend.participantes(c);
    this.bloqueados = this.backend.meusBloqueados().map(id => ({ id, nome: gente.find(p => p.id === id)?.nome || 'Pessoa de outro evento' }));
    try { this.ocultas = (JSON.parse(localStorage.getItem(CHAVE_OCULTAS) || '[]') as unknown[]).length; } catch { this.ocultas = 0; }
  }

  // --------------------------------------------------------------- aparência
  mudar(p: Partial<Aparencia>): void {
    this.aparencia.mudar(p);
    this.ap = this.aparencia.valor;
  }

  restaurarAparencia(): void {
    this.aparencia.restaurar();
    this.ap = this.aparencia.valor;
  }

  // ------------------------------------------------------------- privacidade
  async desbloquear(b: { id: string; nome: string }): Promise<void> {
    await this.backend.bloquearNoPrivado(this.idEvento, b.id, false);
    this.avisar(`${b.nome} foi desbloqueado(a).`);
    this.carregar();
  }

  mostrarOcultas(): void {
    try { localStorage.removeItem(CHAVE_OCULTAS); } catch { }
    this.ocultas = 0;
    this.avisar('As publicações ocultas voltaram a aparecer.');
  }

  // ------------------------------------------------------------------- conta
  abrirConta(modo: 'criar' | 'entrar'): void {
    this.backend.abrirConta(modo);
  }

  async sairDaConta(): Promise<void> {
    const ok = await this.dialogo.confirmar({
      titulo: 'Sair da sua conta?',
      texto: 'Você continua vendo o evento, mas para interagir vai precisar entrar de novo.',
      botao: 'Sair', perigo: true,
    });
    if (!ok) return;
    await this.supabase.sairConta();
    this.avisar('Você saiu da sua conta.');
    this.router.navigate(['evento/inicio'], { queryParams: { codigo: this.idEvento }, replaceUrl: true });
  }

  /** LGPD: baixa um arquivo com todos os dados da pessoa. */
  /** Linha "Privacidade e dados" aberta (baixar dados / excluir conta). */
  dadosAberto = false;

  baixarDados(): void {
    this.backend.baixarMeusDados();
  }

  async excluirConta(): Promise<void> {
    const ok = await this.dialogo.confirmar({
      titulo: 'Excluir sua conta?',
      texto: 'Isso apaga de vez seu perfil, seu @, seus pedidos, recados, presentes e mensagens em todos os eventos. Não dá para desfazer.',
      botao: 'Excluir minha conta', perigo: true,
    });
    if (!ok) return;
    const certeza = await this.dialogo.confirmar({
      titulo: 'Última confirmação',
      texto: 'Tem certeza mesmo? Sua conta será excluída agora.',
      botao: 'Sim, excluir', perigo: true,
    });
    if (!certeza) return;
    this.excluindo = true;
    try {
      await this.supabase.excluirConta();
      this.avisar('Sua conta foi excluída. Sentiremos sua falta!');
      this.router.navigate(['/'], { replaceUrl: true });
    } catch (e: any) {
      this.avisar(e?.message || 'Não deu para excluir agora. Tente de novo.');
    } finally {
      this.excluindo = false;
    }
  }

  voltar(): void {
    this.router.navigate([`evento/${this.idEvento}/perfil`]);
  }

  private async avisar(message: string): Promise<void> {
    (await this.toast.create({ message, duration: 2600 })).present();
  }
}
