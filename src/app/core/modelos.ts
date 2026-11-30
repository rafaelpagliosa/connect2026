/**
 * Modelos de dados do CONNECTfest.
 *
 * Hoje eles vivem no backend simulado (BackendService, no navegador).
 * Quando existir uma API de verdade, estes mesmos formatos viram o contrato
 * dos endpoints (JSON de request/response).
 */

export type TipoEvento = 'show' | 'palestra' | 'humor';
export type Papel = 'artista' | 'palestrante' | 'comediante' | 'parceiro';

/** Links do perfil (todos opcionais). */
export interface Redes {
  instagram?: string;
  tiktok?: string;
  youtube?: string;
  spotify?: string;
  whatsapp?: string;
  site?: string;
}

/** Conta de quem organiza (artista, palestrante, comediante) ou apoia (parceiro). */
export interface Conta {
  id: string;
  nome: string;
  email: string;
  senha: string; // só no simulado! no backend real nunca trafega/guarda senha em texto
  papel: Papel;
  handle: string;
  bio: string;
  foto?: string;
  emoji?: string;
  redes?: Redes;
  criadoEm: number;
}

export interface Evento {
  codigo: string;   // o "número do evento" que o público digita
  tipo: TipoEvento;
  titulo: string;
  local: string;
  capa?: string;      // imagem de capa (url ou data URL)
  data?: string;      // 'AAAA-MM-DD'
  hora?: string;      // 'HH:MM'
  descricao?: string;
  lat?: number;       // localização (pro mapa da home)
  lng?: number;
  pinTelao?: string;  // código de acesso do telão (4 dígitos)
  donoId: string;   // conta que criou
  parceiros: string[]; // contas parceiras (podem publicar promoções)
  aoVivo: boolean;
  encerradoEm?: number; // quando o dono finalizou (evento encerrado)
  criadoEm: number;
}

/** Pessoa do público dentro de um evento. */
export interface Participante {
  id: string;
  codigo: string;
  nome: string;
  mesa: number | null;
  foto?: string;
  emoji?: string;
  aceitouPrivacidade?: boolean;
  aceitouEm?: string;
  criadoEm: number;
  nascimento?: string;              // 'AAAA-MM-DD' (privado: só a pessoa e o dono do evento)
  status?: 'ativo' | 'bloqueado';   // bloqueado = restringido pelo dono (não interage)
  sincronizado?: boolean;           // já confirmado no banco (cache local)
}

/** Dados privados do artista/organizador (CPF, endereço…). Só a própria conta vê. */
export interface CadastroCompleto {
  nomeCompleto: string;
  cpf: string;          // só números
  nascimento: string;   // 'AAAA-MM-DD'
  telefone: string;     // só números (DDD + número)
  cep: string;          // só números
  logradouro: string;
  numero: string;
  complemento?: string;
  bairro: string;
  cidade: string;
  uf: string;
}

/** Idade (anos completos) a partir de 'AAAA-MM-DD'. */
export function idade(nascimento?: string): number | undefined {
  if (!nascimento) return undefined;
  const [a, m, d] = nascimento.split('-').map(Number);
  const hoje = new Date();
  let anos = hoje.getFullYear() - a;
  if (hoje.getMonth() + 1 < m || (hoje.getMonth() + 1 === m && hoje.getDate() < d)) anos--;
  return anos;
}

/**
 * Post. Com `codigo` = número do evento → aparece no feed do evento.
 * Com `codigo` vazio ('') → é uma publicação PRONTA do perfil (biblioteca),
 * que vale pra todos os eventos e pode ser publicada em qualquer um com 1 toque.
 */
export interface Publicacao {
  id: string;
  codigo: string;
  autorId: string;
  texto: string;
  imagem?: string;
  promo: boolean;      // promoção de parceiro (aparece como "Patrocinado")
  visivel?: boolean;   // do perfil: aparece nos eventos? (false = oculta)
  curtidas: string[];  // ids de participantes
  criadoEm: number;
}

// ------------------------------------------------------------------ show
export type StatusPedido = 'fila' | 'tocando' | 'tocada' | 'recusada';

export interface Pedido {
  id: string;
  codigo: string;
  participanteId: string;
  nome: string;
  musica: string;
  artista: string;
  status: StatusPedido;
  motivo?: string;   // quando o artista recusa ("Não tenho essa", etc.)
  hypes: string[];
  criadoEm: number;
}

/** Motivos rápidos pro artista recusar um pedido com 1 toque. */
export const MOTIVOS_RECUSA = ['Não tenho essa', 'Não combina com o momento', 'Já toquei', 'Sem motivo'];

export interface Recado {
  id: string;
  codigo: string;
  participanteId: string;
  nome: string;
  mesa: string;
  texto: string;
  curtidas: string[];
  criadoEm: number;
}

export interface Presente {
  id: string;
  codigo: string;
  participanteId: string;
  nome: string;
  emoji: string;
  tipoNome: string;
  criadoEm: number;
}

// -------------------------------------------------------------- palestra
export interface Mensagem {
  id: string;
  codigo: string;
  autorId: string;
  nome: string;
  texto: string;
  organizador: boolean; // mensagem do palestrante (destaque)
  criadoEm: number;
}

export interface OpcaoEnquete {
  id: string;
  texto: string;
}

export interface Enquete {
  id: string;
  codigo: string;
  pergunta: string;
  opcoes: OpcaoEnquete[];
  votos: Record<string, string>; // participanteId -> opcaoId
  aberta: boolean;
  criadoEm: number;
}

// ------------------------------------------- resposta rápida (palestra/humor)
/** Pergunta de Sim/Não que o artista dispara e abre na tela de todo mundo. */
export interface PerguntaRapida {
  id: string;
  codigo: string;
  texto: string;
  sim: string[];   // ids de quem respondeu Sim
  nao: string[];   // ids de quem respondeu Não
  aberta: boolean;
  criadoEm: number;
}

// ------------------------------------------------- fotos da festa (público)
/** Foto que alguém do público manda pros stories do evento. Também passa na capa. */
export interface FotoEvento {
  id: string;
  codigo: string;
  participanteId: string;
  nome: string;
  imagem: string;
  vistos: string[];
  criadoEm: number;
}

// ---------------------------------------------------------------- stories
/** Story de uma conta (artista/palestrante/comediante/parceiro). Some em 24h. */
export interface Story {
  id: string;
  autorId: string;
  imagem: string;
  texto?: string;       // texto por cima da imagem (opcional)
  vistos: string[];     // ids de quem já viu
  criadoEm: number;
}

export const DURACAO_STORY_MS = 24 * 60 * 60 * 1000;

// ------------------------------------------------- sorteio (palestra/humor)
export interface Sorteio {
  id: string;
  codigo: string;
  premio: string;
  participantes: string[];          // ids de quem tocou "Participar"
  nomes: Record<string, string>;    // id -> nome (pra mostrar o vencedor)
  vencedorId?: string;
  status: 'aberto' | 'sorteado';
  criadoEm: number;
  sorteadoEm?: number;
}

// ----------------------------------------------------------------- humor
export interface Reacao {
  id: string;
  codigo: string;
  participanteId: string;
  emoji: string;
  criadoEm: number;
}

export interface Tema {
  id: string;
  codigo: string;
  participanteId: string;
  nome: string;
  texto: string;
  votos: string[];
  usado: boolean;
  criadoEm: number;
}

/** "Banco de dados" inteiro do simulado. */
export interface Db {
  versao: number;
  contas: Conta[];
  eventos: Evento[];
  participantes: Participante[];
  publicacoes: Publicacao[];
  pedidos: Pedido[];
  recados: Recado[];
  presentes: Presente[];
  mensagens: Mensagem[];
  enquetes: Enquete[];
  reacoes: Reacao[];
  temas: Tema[];
  sorteios: Sorteio[];
  stories: Story[];
  perguntasRapidas: PerguntaRapida[];
  fotos: FotoEvento[];
}

export const NOMES_TIPO: Record<TipoEvento, string> = {
  show: 'Show',
  palestra: 'Palestra',
  humor: 'Show de humor',
};

export const NOMES_PAPEL: Record<Papel, string> = {
  artista: 'Artista',
  palestrante: 'Palestrante',
  comediante: 'Comediante',
  parceiro: 'Parceiro',
};

/** Que tipo de evento cada papel cria. */
export const TIPO_DO_PAPEL: Partial<Record<Papel, TipoEvento>> = {
  artista: 'show',
  palestrante: 'palestra',
  comediante: 'humor',
};

export function novoId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** "sex, 28 nov · 22:00" a partir de data/hora do evento. */
export function dataEvento(ev: { data?: string; hora?: string }): string {
  if (!ev.data) return ev.hora || '';
  const [a, m, d] = ev.data.split('-').map(Number);
  const dt = new Date(a, m - 1, d);
  const dia = dt.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short' }).replace(/\./g, '');
  const texto = ev.hora ? `${dia} · ${ev.hora}` : dia;
  return texto.charAt(0).toUpperCase() + texto.slice(1); // só a 1ª letra maiúscula
}

export function tempoRelativo(ts: number): string {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 45) return 'agora';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h`;
  return `${Math.round(h / 24)} d`;
}


// ------------------------------------------------ dia do evento / aniversário
export type SituacaoEvento = 'antes' | 'aberto' | 'depois' | 'finalizado';

/**
 * O evento está aberto agora? Com data: do dia às 00:00 até as 06:00 do dia
 * seguinte (show que passa da meia-noite). Sem data: aberto até finalizar.
 * (A mesma regra vale no banco — script 014.)
 */
export function situacaoEvento(e: Pick<Evento, 'data' | 'encerradoEm'> | undefined, agora = new Date()): SituacaoEvento {
  if (!e) return 'aberto';
  if (e.encerradoEm) return 'finalizado';
  if (!e.data) return 'aberto';
  const [a, m, d] = e.data.split('-').map(Number);
  const inicio = new Date(a, m - 1, d, 0, 0, 0);
  const fim = new Date(a, m - 1, d + 1, 6, 0, 0);
  if (agora < inicio) return 'antes';
  if (agora >= fim) return 'depois';
  return 'aberto';
}

/** Faz aniversário hoje? (29/02 comemora em 28/02 nos anos que não têm 29) */
export function aniversarioHoje(nascimento?: string, agora = new Date()): boolean {
  if (!nascimento) return false;
  const [, m, d] = nascimento.split('-').map(Number);
  const mh = agora.getMonth() + 1;
  const dh = agora.getDate();
  if (m === mh && d === dh) return true;
  const bissexto = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  return m === 2 && d === 29 && mh === 2 && dh === 28 && !bissexto(agora.getFullYear());
}

/** "sáb, 12/12" a partir de 'AAAA-MM-DD'. */
export function diaCurto(data?: string): string {
  if (!data) return '';
  const [a, m, d] = data.split('-').map(Number);
  return new Date(a, m - 1, d).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' });
}
