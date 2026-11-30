import { Component, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ToastController } from '@ionic/angular';

import { BackendService } from '../../../core/backend.service';
import { Perfil, PerfilService } from '../../services/perfil.service';
import { PresenteService } from '../../services/presente.service';

/**
 * Perfil do usuário, estilo Instagram: avatar (foto ou emoji), nome, mesa,
 * números e as opções do app. "Editar perfil" abre uma gaveta.
 */
@Component({
  selector: 'app-perfil',
  templateUrl: './perfil.component.html',
  styleUrls: ['./perfil.component.scss'],
})
export class PerfilComponent implements OnInit {

  constructor(
    private router: Router,
    private route: ActivatedRoute,
    private toastController: ToastController,
    private perfilService: PerfilService,
    private presenteService: PresenteService,
    private backend: BackendService
  ) { }

  readonly emojis = ['😎', '🥳', '🤠', '😜', '🦄', '🐱', '👽', '🎧', '🔥', '⭐', '🍕', '🌈'];

  idEvento: any;
  perfil: Perfil | null = null;
  isDarkTheme = true;

  meusPresentes = 0;
  naMinhaMesa = 0;
  tipo: 'show' | 'palestra' | 'humor' = 'show';
  /** Números do perfil (mudam conforme o tipo de evento). */
  numeros: { valor: string | number; rotulo: string }[] = [];

  // edição
  editando = false;
  rascunho = { nome: '', mesa: '', foto: '' as string | undefined, emoji: '' as string | undefined };
  erroNome = false;
  erroMesa = false;
  carregandoFoto = false;

  ngOnInit(): void {
    this.idEvento = this.route.snapshot.paramMap.get('id');
    this.carregar();

    this.route.queryParamMap.subscribe(params => {
      if (params.get('editar')) {
        this.abrirEditar();
      }
    });
  }

  ionViewWillEnter() {
    this.carregar();
  }

  private carregar(): void {
    this.perfil = this.perfilService.obter(this.idEvento);
    this.isDarkTheme = document.body.classList.contains('dark');
    this.meusPresentes = this.presenteService.recentes(this.idEvento).filter(p => p.meu).length;

    const minha = this.perfilService.mesas(this.idEvento).find(m => m.numero === this.perfil?.mesa);
    this.naMinhaMesa = minha ? minha.pessoas.filter(p => !p.voce).length : 0;

    const c = String(this.idEvento);
    const eu = this.perfilService.pessoaId;
    this.tipo = this.backend.evento(c)?.tipo || 'show';
    const sorteios = this.backend.sorteios(c).filter(s => s.participantes.includes(eu)).length;
    if (this.tipo === 'show') {
      this.numeros = [
        { valor: this.perfil?.mesa || '–', rotulo: 'mesa' },
        { valor: this.backend.pedidos(c).filter(p => p.participanteId === eu).length, rotulo: 'pedidos' },
        { valor: this.meusPresentes, rotulo: 'presentes' },
      ];
    } else if (this.tipo === 'palestra') {
      this.numeros = [
        { valor: this.backend.mensagens(c).filter(m => m.autorId === eu).length, rotulo: 'mensagens' },
        { valor: this.backend.enquetes(c).filter(e => e.votos[eu]).length, rotulo: 'votos' },
        { valor: sorteios, rotulo: 'sorteios' },
      ];
    } else {
      this.numeros = [
        { valor: this.backend.reacoesDe(c, eu), rotulo: 'risadas' },
        { valor: this.backend.temas(c).filter(t => t.participanteId === eu).length, rotulo: 'temas' },
        { valor: sorteios, rotulo: 'sorteios' },
      ];
    }
  }

  inicial(nome: string | undefined): string {
    return (nome || '').trim().charAt(0) || '?';
  }

  roteamento(rota: string) {
    this.router.navigate([`evento/${this.idEvento}/${rota}`]);
  }

  // ------------------------------------------------------------ edição
  abrirEditar(): void {
    this.rascunho = {
      nome: this.perfil?.nome || '',
      mesa: this.perfil?.mesa ? String(this.perfil.mesa) : '',
      foto: this.perfil?.foto,
      emoji: this.perfil?.emoji,
    };
    this.erroNome = false;
    this.erroMesa = false;
    this.editando = true;
  }

  fecharEditar(): void {
    this.editando = false;
    // limpa o ?editar=1 da URL
    this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
  }

  async escolheuFoto(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const arquivo = input.files?.[0];
    input.value = '';
    if (!arquivo) return;

    this.carregandoFoto = true;
    try {
      this.rascunho.foto = await this.perfilService.reduzirFoto(arquivo);
      this.rascunho.emoji = undefined;
    } catch {
      const toast = await this.toastController.create({
        message: 'Não deu pra usar essa foto. Tenta outra?', duration: 2500, position: 'top',
      });
      toast.present();
    }
    this.carregandoFoto = false;
  }

  escolherEmoji(e: string): void {
    this.rascunho.emoji = e;
    this.rascunho.foto = undefined;
  }

  removerFoto(): void {
    this.rascunho.foto = undefined;
    this.rascunho.emoji = undefined;
  }

  digitouMesa(): void {
    this.rascunho.mesa = (this.rascunho.mesa || '').replace(/\D/g, '');
  }

  async salvar(): Promise<void> {
    this.erroNome = !this.rascunho.nome.trim();
    this.erroMesa = this.tipo === 'show' && !(Number(this.rascunho.mesa) > 0);
    if (this.erroNome || this.erroMesa) {
      return;
    }

    this.perfilService.salvar(this.idEvento, {
      ...(this.perfil || { aceitouPrivacidade: true }),
      nome: this.rascunho.nome.trim(),
      mesa: this.tipo === 'show' ? Number(this.rascunho.mesa) : null,
      foto: this.rascunho.foto,
      emoji: this.rascunho.emoji,
    });
    this.carregar();
    this.fecharEditar();

    const toast = await this.toastController.create({
      message: 'Perfil atualizado', duration: 1800, position: 'top',
    });
    toast.present();
  }

  // ------------------------------------------------------------ opções
  toggleTheme(): void {
    const theme = this.isDarkTheme ? 'light' : 'dark';
    try { localStorage.setItem('theme', theme); } catch { }
    document.body.classList.remove('dark', 'light');
    document.body.classList.add(theme);
    this.isDarkTheme = theme === 'dark';
  }

  sair(): void {
    this.router.navigate(['evento/inicio'], { replaceUrl: true });
  }
}
