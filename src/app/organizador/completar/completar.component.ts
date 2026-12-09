import { Component } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ToastController } from '@ionic/angular';

import { BackendService } from '../../core/backend.service';
import { CadastroCompleto } from '../../core/modelos';
import { EnvioService } from '../../core/envio.service';
import { SessaoService } from '../../core/sessao.service';

type Campo = 'nomeCompleto' | 'nomeFantasia' | 'cpf' | 'cnpj' | 'nascimento' | 'telefone' | 'cep' | 'logradouro' | 'numero' | 'bairro' | 'cidade' | 'uf';

const UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];

/** CPF válido (dígitos verificadores) — o banco confere de novo. */
export function cpfValido(cpf: string): boolean {
  const d = cpf.replace(/\D/g, '');
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const digito = (n: number) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return digito(9) === Number(d[9]) && digito(10) === Number(d[10]);
}

/** CNPJ válido (dígitos verificadores) — o banco confere de novo. */
export function cnpjValido(cnpj: string): boolean {
  const d = cnpj.replace(/\D/g, '');
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  const digito = (n: number) => {
    const pesos = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const s = pesos.reduce((t, p, i) => t + Number(d[i]) * p, 0);
    const r = s % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return digito(12) === Number(d[12]) && digito(13) === Number(d[13]);
}

/**
 * "Complete seu cadastro": dados privados do artista/organizador no
 * primeiro acesso (e editáveis depois em Perfil → ☰ → Dados da conta).
 * Ficam numa tabela que só a própria conta lê.
 */
@Component({
    selector: 'app-completar',
    templateUrl: './completar.component.html',
    styleUrls: ['./completar.component.scss'],
    standalone: false
})
export class CompletarComponent {

  constructor(
    private envio: EnvioService,
    private backend: BackendService,
    private sessao: SessaoService,
    private router: Router,
    private route: ActivatedRoute,
    private toast: ToastController,
  ) { }

  readonly ufs = UFS;
  readonly maxNascimento = (() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 16);
    return d.toISOString().slice(0, 10);
  })();

  editando = false;
  carregando = true;
  salvando = false;
  buscandoCep = false;
  erro = '';
  erros: Partial<Record<Campo, string>> = {};

  f = {
    nomeCompleto: '', nomeFantasia: '', cpf: '', cnpj: '', nascimento: '', telefone: '', cep: '',
    logradouro: '', numero: '', complemento: '', bairro: '', cidade: '', uf: '',
  };

  /** Parceiro se cadastra como empresa (CNPJ); os outros papéis, como pessoa (CPF). */
  get ehEmpresa(): boolean {
    return this.sessao.conta?.papel === 'parceiro';
  }

  get nomeConta(): string {
    return this.sessao.conta?.nome || '';
  }

  /** O Ionic reaproveita a tela: recarrega os dados a cada entrada. */
  async ionViewWillEnter(): Promise<void> {
    this.editando = this.route.snapshot.queryParamMap.get('editar') === '1';
    this.erro = '';
    this.erros = {};
    this.carregando = true;
    const atual = await this.backend.meuCadastro(true);
    if (atual) {
      this.f = {
        nomeCompleto: atual.nomeCompleto, nomeFantasia: atual.nomeFantasia || '', cpf: this.mascaraCpf(atual.cpf || ''),
        cnpj: this.mascaraCnpj(atual.cnpj || ''), nascimento: atual.nascimento || '',
        telefone: this.mascaraTelefone(atual.telefone), cep: this.mascaraCep(atual.cep), logradouro: atual.logradouro,
        numero: atual.numero, complemento: atual.complemento || '', bairro: atual.bairro, cidade: atual.cidade, uf: atual.uf,
      };
    } else if (!this.f.nomeCompleto) {
      this.f.nomeCompleto = this.sessao.conta?.nome || '';
    }
    this.carregando = false;
  }

  // ------------------------------------------------------------- máscaras
  private so(v: string, n: number): string {
    return (v || '').replace(/\D/g, '').slice(0, n);
  }

  mascaraCpf(v: string): string {
    const d = this.so(v, 11);
    return d.replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2');
  }

  mascaraCnpj(v: string): string {
    const d = this.so(v, 14);
    return d.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
      .replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d{1,2})$/, '$1-$2');
  }

  mascaraTelefone(v: string): string {
    const d = this.so(v, 11);
    if (d.length <= 2) return d.length ? `(${d}` : '';
    if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
    if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
    return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  }

  mascaraCep(v: string): string {
    const d = this.so(v, 8);
    return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
  }

  digitou(campo: 'cpf' | 'cnpj' | 'telefone' | 'cep', valor: string): void {
    this.f[campo] = campo === 'cpf' ? this.mascaraCpf(valor) : campo === 'cnpj' ? this.mascaraCnpj(valor)
      : campo === 'telefone' ? this.mascaraTelefone(valor) : this.mascaraCep(valor);
    delete this.erros[campo];
    if (campo === 'cep' && this.so(valor, 8).length === 8) this.buscarCep();
  }

  /** Preenche o endereço pelo CEP (ViaCEP — só o CEP vai pro serviço). */
  async buscarCep(): Promise<void> {
    const cep = this.so(this.f.cep, 8);
    if (cep.length !== 8) return;
    this.buscandoCep = true;
    try {
      const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
      const d = await r.json();
      if (d.erro) {
        this.erros.cep = 'CEP não encontrado. Confere ou preenche o endereço na mão.';
      } else {
        this.f.logradouro = d.logradouro || this.f.logradouro;
        this.f.bairro = d.bairro || this.f.bairro;
        this.f.cidade = d.localidade || this.f.cidade;
        this.f.uf = d.uf || this.f.uf;
        ['logradouro', 'bairro', 'cidade', 'uf'].forEach(c => delete (this.erros as any)[c]);
      }
    } catch {
      // sem internet/serviço fora: a pessoa preenche na mão
    } finally {
      this.buscandoCep = false;
    }
  }

  // ------------------------------------------------------------- salvar
  private validar(): boolean {
    const e: Partial<Record<Campo, string>> = {};
    const f = this.f;
    if (this.ehEmpresa) {
      if (f.nomeCompleto.trim().length < 3) e.nomeCompleto = 'Informe a razão social (como está no CNPJ).';
      if (f.nomeFantasia.trim() && f.nomeFantasia.trim().length < 2) e.nomeFantasia = 'Nome fantasia muito curto.';
      if (!cnpjValido(f.cnpj)) e.cnpj = 'CNPJ inválido. Confere os números?';
    } else {
      if (f.nomeCompleto.trim().split(/\s+/).length < 2) e.nomeCompleto = 'Digite nome e sobrenome.';
      if (!cpfValido(f.cpf)) e.cpf = 'CPF inválido. Confere os números?';
      if (!f.nascimento) e.nascimento = 'Informe sua data de nascimento.';
      else if (f.nascimento > this.maxNascimento || f.nascimento < '1900-01-01') e.nascimento = 'É preciso ter pelo menos 16 anos.';
    }
    if (!/^\d{10,11}$/.test(this.so(f.telefone, 11))) e.telefone = 'Telefone com DDD, ex.: (46) 99999-9999.';
    if (this.so(f.cep, 8).length !== 8) e.cep = 'CEP com 8 números.';
    if (f.logradouro.trim().length < 2) e.logradouro = 'Informe a rua.';
    if (!f.numero.trim()) e.numero = 'Nº (ou "s/n").';
    if (f.bairro.trim().length < 2) e.bairro = 'Informe o bairro.';
    if (f.cidade.trim().length < 2) e.cidade = 'Informe a cidade.';
    if (!UFS.includes(f.uf)) e.uf = 'Escolha o estado.';
    this.erros = e;
    return !Object.keys(e).length;
  }

  async salvar(): Promise<void> {
    if (this.salvando) return;
    this.erro = '';
    if (!this.validar()) {
      this.erro = 'Confere os campos marcados.';
      return;
    }
    this.salvando = true;
    const f = this.f;
    const dados: CadastroCompleto = {
      nomeCompleto: f.nomeCompleto.trim(),
      ...(this.ehEmpresa
        ? { cnpj: this.so(f.cnpj, 14), nomeFantasia: f.nomeFantasia.trim() || undefined }
        : { cpf: this.so(f.cpf, 11), nascimento: f.nascimento }),
      telefone: this.so(f.telefone, 11), cep: this.so(f.cep, 8), logradouro: f.logradouro.trim(), numero: f.numero.trim(),
      complemento: f.complemento.trim() || undefined, bairro: f.bairro.trim(), cidade: f.cidade.trim(), uf: f.uf,
    };
    try {
      await this.backend.salvarCadastro(dados);
      this.envio.enviado(this.editando ? 'Dados atualizados' : 'Cadastro completo!', { sub: this.editando ? undefined : 'Bem-vindo ao CONNECT', icone: 'checkmark-done' });
      this.router.navigateByUrl(this.editando ? '/conta/perfil' : '/conta/dashboard', { replaceUrl: true });
    } catch (e: any) {
      this.erro = e.message;
    } finally {
      this.salvando = false;
    }
  }

  async sair(): Promise<void> {
    await this.sessao.sair();
    this.router.navigateByUrl('/conta/entrar', { replaceUrl: true });
  }
}
