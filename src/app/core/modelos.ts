/**
 * Modelos de dados do CONNECTfest.
 *
 * Hoje eles vivem no backend simulado (BackendService, no navegador).
 * Quando existir uma API de verdade, estes mesmos formatos viram o contrato
 * dos endpoints (JSON de request/response).
 */

export type TipoEvento = 'show' | 'palestra' | 'humor';
/** 'connect' = perfil oficial do app (publica pelo /adm, aparece em todos os eventos). */
export type Papel = 'artista' | 'palestrante' | 'comediante' | 'parceiro' | 'connect';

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
  /** Vídeo curto (loop, sem som) que vira o fundo do telão nos eventos do artista. */
  videoTelao?: string;
  /** Parceiro: aceita mensagens do público no privado (padrão: sim). */
  aceitaMensagens?: boolean;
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
  /** Recursos que o dono desligou ({ recados: false }). O que não está aqui = ligado. */
  recursos?: Partial<Record<Recurso, boolean>>;
  /** Como o telão aparece (o que não estiver aqui usa o padrão). */
  telao?: ConfigTelao;
}

/** O que aparece no telão do evento (o artista personaliza no painel). */
export interface ConfigTelao {
  /** Fundo: vídeo do artista (se tiver), fotos da galera passando ou só a capa. */
  fundo?: 'video' | 'fotos' | 'capa';
  /** De tempos em tempos o álbum de fotos da galera ocupa a tela. */
  album?: boolean;
  /** Foto nova aparece em destaque assim que chega. */
  fotoNova?: boolean;
  /** Recados (show) ou o que está rolando (palestra/humor) num canto da tela. */
  aoVivo?: boolean;
  canto?: 'direita' | 'esquerda';
  /** Show: música tocando agora + as próximas da fila. */
  musica?: boolean;
  /** Presente chegando: fogos + o presente em destaque. */
  presentes?: boolean;
  /** Reações da galera viram emojis subindo. */
  reacoes?: boolean;
  /** QR pra galera entrar (canto de baixo). */
  qr?: boolean;
}

/** Config do telão com os padrões preenchidos. */
export function configTelao(ev: Evento | undefined | null): Required<ConfigTelao> {
  const t = ev?.telao || {};
  return {
    fundo: t.fundo || 'video',
    album: t.album !== false,
    fotoNova: t.fotoNova !== false,
    aoVivo: t.aoVivo ?? ev?.tipo !== 'show',   // no show o padrão era o telão só do artista
    canto: t.canto || 'direita',
    musica: t.musica === true,
    presentes: t.presentes !== false,
    reacoes: t.reacoes !== false,
    qr: t.qr !== false,
  };
}

/** Recursos do evento que o dono pode ligar/desligar. */
export type Recurso = 'pedidos' | 'recados' | 'presentes' | 'fotos' | 'mesas' | 'chat' | 'enquetes' | 'rapida'
  | 'reacoes' | 'temas' | 'sorteio' | 'privado' | 'semaforo';

export interface InfoRecurso { id: Recurso; nome: string; icone: string; desc: string; }

const R: Record<Recurso, InfoRecurso> = {
  pedidos: { id: 'pedidos', nome: 'Pedidos de música', icone: 'musical-notes-outline', desc: 'A galera pede e dá hype nas músicas' },
  recados: { id: 'recados', nome: 'Recados', icone: 'chatbubble-ellipses-outline', desc: 'Mural de salves pro artista e pras mesas' },
  presentes: { id: 'presentes', nome: 'Presentes', icone: 'gift-outline', desc: 'Emojis de presente que aparecem no telão' },
  fotos: { id: 'fotos', nome: 'Fotos da galera', icone: 'camera-outline', desc: 'O público manda fotos pros stories e pro telão' },
  mesas: { id: 'mesas', nome: 'Mesas', icone: 'restaurant-outline', desc: 'Pede o número da mesa e mostra quem está em cada uma' },
  chat: { id: 'chat', nome: 'Chat ao vivo', icone: 'chatbubbles-outline', desc: 'Perguntas e conversa com o palestrante' },
  enquetes: { id: 'enquetes', nome: 'Enquetes', icone: 'stats-chart-outline', desc: 'Votações em tempo real' },
  rapida: { id: 'rapida', nome: 'Resposta rápida', icone: 'flash-outline', desc: 'Pergunta de Sim/Não na tela de todo mundo' },
  reacoes: { id: 'reacoes', nome: 'Reações', icone: 'happy-outline', desc: 'Risadas e aplausos ao vivo' },
  temas: { id: 'temas', nome: 'Temas', icone: 'bulb-outline', desc: 'A plateia sugere o assunto da piada' },
  sorteio: { id: 'sorteio', nome: 'Sorteio de brindes', icone: 'ticket-outline', desc: 'Sorteios ao vivo entre quem está no evento' },
  privado: { id: 'privado', nome: 'Mensagens privadas', icone: 'paper-plane-outline', desc: 'A galera conversa no privado entre si' },
  semaforo: { id: 'semaforo', nome: 'Semáforo', icone: 'heart-half-outline', desc: 'Cada um mostra se está solteiro(a) ou comprometido(a)' },
};

/** Recursos de cada tipo de evento (na ordem em que aparecem pro dono). */
export const RECURSOS_POR_TIPO: Record<TipoEvento, InfoRecurso[]> = {
  show: [R.pedidos, R.recados, R.presentes, R.fotos, R.mesas, R.sorteio, R.privado, R.semaforo],
  palestra: [R.chat, R.enquetes, R.rapida, R.sorteio, R.privado],
  humor: [R.reacoes, R.temas, R.rapida, R.sorteio, R.privado, R.semaforo],
};

/** Tela do público que depende de um recurso (pra esconder a aba e barrar o acesso). */
export const RECURSO_DA_ROTA: Record<string, Recurso> = {
  musicas: 'pedidos', comentarios: 'recados', fotos: 'fotos', mesas: 'mesas', chat: 'chat',
  enquetes: 'enquetes', reacoes: 'reacoes', temas: 'temas', mensagens: 'privado',
};

/** O recurso está ligado nesse evento? (padrão: ligado) */
export function recursoLigado(ev: Evento | undefined | null, r: Recurso): boolean {
  // o semáforo é o único que vem DESLIGADO: só aparece se o artista ligar
  // (e não existe na palestra)
  if (r === 'semaforo') return ev?.tipo !== 'palestra' && ev?.recursos?.semaforo === true;
  return ev?.recursos?.[r] !== false;
}

/** Perfil salvo na conta do público (preenche a entrada de cada evento). Só o dono lê. */
export interface PerfilSalvo {
  nome?: string;
  foto?: string;
  emoji?: string;
  redes?: Redes;
  nascimento?: string;   // 'AAAA-MM-DD'
  semaforo?: Semaforo;
  bio?: string;
  handle?: string;       // @ (único no CONNECT)
  aceite?: 'S';          // aceitou Termos + Política ao criar a conta (a hora o banco grava)
}

// ---------------------------------------------------------------- selos
/** Selo por interações no evento (pedidos, recados, chat, curtidas, votos, presentes…). */
export interface NivelSelo { id: 'bronze' | 'prata' | 'ouro' | 'platina' | 'diamante'; nome: string; min: number; }

export const NIVEIS_SELO: NivelSelo[] = [
  { id: 'bronze', nome: 'Bronze', min: 10 },
  { id: 'prata', nome: 'Prata', min: 20 },
  { id: 'ouro', nome: 'Ouro', min: 30 },
  { id: 'platina', nome: 'Platina', min: 40 },
  { id: 'diamante', nome: 'Diamante', min: 50 },
];

/** Selo atual pra uma quantidade de interações (abaixo de 10: nenhum). */
export function seloPara(interacoes: number): NivelSelo | undefined {
  return [...NIVEIS_SELO].reverse().find(n => interacoes >= n.min);
}

/** Próximo selo e quanto falta (no Diamante: undefined). */
export function proximoSelo(interacoes: number): { nivel: NivelSelo; faltam: number } | undefined {
  const n = NIVEIS_SELO.find(x => interacoes < x.min);
  return n ? { nivel: n, faltam: n.min - interacoes } : undefined;
}

/** Transforma um texto num @ válido (minúsculas, sem acento, só letras, números, . e _). */
export function paraHandle(txt: string): string {
  return (txt || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9._]/g, '').slice(0, 30);
}

/** Semáforo: como a pessoa está (aparece ao lado do nome e do avatar). */
export type Semaforo = 'solteiro' | 'comprometido';
export const SEMAFORO: Record<Semaforo, { rotulo: string; cor: string }> = {
  solteiro: { rotulo: 'Solteiro(a)', cor: '#22C55E' },
  comprometido: { rotulo: 'Comprometido(a)', cor: '#F43F5E' },
};

/** Mensagem privada entre duas pessoas do mesmo evento. */
// ---------------------------------------------------------------- garçom
export type StatusChamado = 'aberto' | 'a_caminho' | 'atendido' | 'cancelado';

/** Chamado de garçom feito da mesa (o parceiro do evento atende). */
export interface ChamadoGarcom {
  id: string;
  codigo: string;
  participanteId: string;
  nome: string;
  mesa: number;
  pedido?: string;      // "2 águas", "a conta, por favor"…
  status: StatusChamado;
  criadoEm: number;
}

export interface MensagemPrivada {
  id: string;
  codigo: string;
  de: string;
  para: string;
  deNome: string;
  texto: string;
  criadoEm: number;
  lida: boolean;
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
  silenciadoAte?: number;           // silenciado por um moderador até essa hora (não manda nada)
  redes?: Redes;                    // redes sociais (a galera do evento vê)
  semaforo?: Semaforo;              // solteiro / comprometido (só com o recurso ligado)
  bio?: string;                     // frase curta do perfil (até 160)
  handle?: string;                  // @ da conta do público
  sincronizado?: boolean;           // já confirmado no banco (cache local)
}

/**
 * Dados privados da conta (só ela vê).
 * Artista/palestrante/comediante: pessoa física (CPF + nascimento).
 * Parceiro: empresa (razão social em nomeCompleto + nome fantasia + CNPJ).
 */
export interface CadastroCompleto {
  nomeCompleto: string; // nome completo (pessoa) ou razão social (empresa)
  cpf?: string;         // só números (pessoa física)
  nascimento?: string;  // 'AAAA-MM-DD' (pessoa física)
  cnpj?: string;        // só números (parceiro)
  nomeFantasia?: string; // parceiro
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
/** Idade mínima pra entrar num evento. */
export const IDADE_MINIMA = 18;

/** Maior data de nascimento aceita hoje (quem nasceu até esse dia já tem a idade mínima). */
export function nascimentoMaximo(hoje = new Date()): string {
  const d = new Date(hoje.getFullYear() - IDADE_MINIMA, hoje.getMonth(), hoje.getDate());
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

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
/** Uma linha do registro da moderação do evento (script 038). */
export interface AcaoModeracao {
  id: number;
  quem: string;
  quemNome: string;
  acao: 'apagou' | 'recusou' | 'silenciou' | 'tirou_silencio' | 'nomeou' | 'removeu_moderador';
  tipo?: 'recado' | 'mensagem' | 'foto' | 'tema' | 'pedido' | 'pessoa';
  alvoId?: string;
  alvoNome?: string;
  detalhe?: string;
  criadoEm: number;
}

/** O que dá pra apagar como moderador. */
export type TipoModeravel = 'recado' | 'mensagem' | 'foto' | 'tema';

export interface Publicacao {
  id: string;
  codigo: string;
  autorId: string;
  texto: string;
  imagem?: string;
  promo: boolean;      // promoção de parceiro (aparece como "Patrocinado")
  visivel?: boolean;   // do perfil: aparece nos eventos? (false = oculta)
  tipos?: TipoEvento[]; // só do CONNECT: em quais tipos de evento aparece (vazio = todos)
  curtidas: string[];  // ids de participantes
  /** Quem viu (cada pessoa conta uma vez). Só o autor recebe a lista do banco. */
  vistos?: string[];
  /** Visualizações por evento em que a pessoa viu (codigo → quantas). */
  vistosEvento?: Record<string, number>;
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
  /** Fixado no topo pelo dono do evento (quando). */
  fixadoEm?: number;
}

/** Chat da equipe do evento (dono + parceiros). */
export interface MensagemEquipe {
  id: string;
  codigo: string;
  de: string;
  deNome: string;
  texto: string;
  criadoEm: number;
}

/** Mensagem do artista (dono do evento) pra uma pessoa — só de ida. */
export interface MensagemArtista {
  id: string;
  codigo: string;
  de: string;
  para: string;
  texto: string;
  criadoEm: number;
  lida: boolean;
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
// ------------------------------------------------- reações (publicação/story/foto)
export type AlvoReacao = 'publicacao' | 'story' | 'foto';
export const EMOJIS_REACAO = ['❤️', '🔥', '😂', '😮', '👏', '🙌'] as const;

// ------------------------------------------------- estilo do story (organizador)
export type FonteStory = 'moderna' | 'forte' | 'classica' | 'neon' | 'maquina';
export type FiltroStory = 'normal' | 'pb' | 'quente' | 'frio' | 'vivo' | 'noite';
export type AdesivoStory = 'evento' | 'hora' | 'local' | 'aovivo';

export interface EstiloStory {
  fundo?: string;                    // story só de texto: id do fundo (FUNDOS_STORY)
  fonte?: FonteStory;
  cor?: string;                      // cor do texto
  destaque?: 'nada' | 'caixa' | 'sombra';
  posicao?: 'topo' | 'meio' | 'base';
  tamanho?: 'p' | 'm' | 'g';
  filtro?: FiltroStory;
  adesivos?: AdesivoStory[];
  /** Posição livre do texto (arrastado no editor). x/y = centro em % do story; r = graus; s = escala. */
  tx?: PosStory;
  /** Posição livre de cada adesivo do evento. */
  ap?: Partial<Record<AdesivoStory, PosStory>>;
  /** Emojis soltos no story. */
  em?: (PosStory & { e: string })[];
}

export interface PosStory {
  x: number;
  y: number;
  r?: number;
  s?: number;
}

export const EMOJIS_STORY = ['🔥', '🎉', '🎶', '❤️', '😎', '🍻', '🥂', '🍾', '✨', '🙌', '💃', '🕺', '🎧', '🤘', '😍', '🤩',
  '👑', '💥', '⚡', '🌙', '🎤', '📸', '💯', '🥳', '🪩', '🎸', '⭐', '🫶'];

/** Fundos prontos pro story só de texto. */
export const FUNDOS_STORY: Record<string, { nome: string; css: string }> = {
  noite: { nome: 'Noite', css: 'linear-gradient(160deg, #0f172a 0%, #1e1b4b 55%, #312e81 100%)' },
  neon: { nome: 'Neon', css: 'linear-gradient(150deg, #00c6ff 0%, #0072ff 50%, #7c3aed 100%)' },
  por_do_sol: { nome: 'Pôr do sol', css: 'linear-gradient(160deg, #f97316 0%, #ec4899 55%, #7c3aed 100%)' },
  festa: { nome: 'Festa', css: 'linear-gradient(150deg, #22c55e 0%, #06b6d4 50%, #6366f1 100%)' },
  fogo: { nome: 'Fogo', css: 'linear-gradient(160deg, #7f1d1d 0%, #dc2626 50%, #f59e0b 100%)' },
  preto: { nome: 'Preto', css: '#0b0b0f' },
  branco: { nome: 'Branco', css: '#f5f5f4' },
};

export const FONTES_STORY: Record<FonteStory, string> = {
  moderna: 'Moderna', forte: 'Forte', classica: 'Clássica', neon: 'Neon', maquina: 'Máquina',
};

export const FILTROS_STORY: Record<FiltroStory, { nome: string; css: string }> = {
  normal: { nome: 'Normal', css: 'none' },
  pb: { nome: 'P&B', css: 'grayscale(1) contrast(1.1)' },
  quente: { nome: 'Quente', css: 'sepia(.35) saturate(1.3) hue-rotate(-10deg)' },
  frio: { nome: 'Frio', css: 'saturate(1.1) hue-rotate(15deg) brightness(1.03)' },
  vivo: { nome: 'Vivo', css: 'saturate(1.6) contrast(1.1)' },
  noite: { nome: 'Noite', css: 'brightness(.8) contrast(1.2) saturate(1.2)' },
};

export const CORES_TEXTO_STORY = ['#FFFFFF', '#0B0B0F', '#22C3EE', '#7CFF5B', '#FACC15', '#F472B6', '#FB923C'];

export interface Story {
  id: string;
  autorId: string;
  imagem: string;       // '' = story só de texto (com estilo.fundo)
  texto?: string;       // texto por cima da imagem (opcional)
  estilo?: EstiloStory;
  tipos?: TipoEvento[]; // só do CONNECT: em quais tipos de evento aparece (vazio = todos)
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
  connect: 'Perfil oficial',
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
