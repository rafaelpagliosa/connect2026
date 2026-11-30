import { Db } from './modelos';

/**
 * Estrutura dos dados guardados no navegador (usada só se o Supabase estiver
 * fora do ar). Começa vazia. Mude a VERSAO_DB pra limpar os dados antigos.
 */
export const VERSAO_DB = 13;

export function criarSeed(): Db {
  return {
    versao: VERSAO_DB,
    contas: [], eventos: [], participantes: [], publicacoes: [], pedidos: [], recados: [], presentes: [],
    mensagens: [], enquetes: [], reacoes: [], temas: [], sorteios: [], stories: [], perguntasRapidas: [], fotos: [],
  };
}
