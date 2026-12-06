/**
 * Conta os números de evento errados (digitados ou trocados na URL).
 * Na 4ª tentativa errada (em 10 min) a entrada trava por 30 s e aparece
 * o joguinho de espera. Fica no aparelho, então recarregar a página não destrava.
 *
 * Isso só atrasa quem fica chutando número; a proteção de verdade dos dados
 * continua sendo o banco (RLS).
 */
const CHAVE = 'cf-erros-codigo';
const MAX_ERROS = 4;
const JANELA_MS = 10 * 60_000;
export const ESPERA_MS = 30_000;

interface Estado { erros: number[]; travadoAte: number }

function ler(): Estado {
  try {
    const e = JSON.parse(localStorage.getItem(CHAVE) || '{}');
    return { erros: Array.isArray(e.erros) ? e.erros : [], travadoAte: Number(e.travadoAte) || 0 };
  } catch { return { erros: [], travadoAte: 0 }; }
}

function gravar(e: Estado): void {
  try { localStorage.setItem(CHAVE, JSON.stringify(e)); } catch { }
}

/** Até quando a entrada está travada (0 = livre). */
export function travadoAte(): number {
  const t = ler().travadoAte;
  return t > Date.now() ? t : 0;
}

/** Marca um número errado. Devolve até quando ficou travado (0 = ainda não travou). */
export function registrarErroCodigo(): number {
  const agora = Date.now();
  const e = ler();
  e.erros = e.erros.filter(t => agora - t < JANELA_MS);
  e.erros.push(agora);
  if (e.erros.length >= MAX_ERROS) {
    e.erros = [];
    e.travadoAte = agora + ESPERA_MS;
  }
  gravar(e);
  return travadoAte();
}

/** Acertou o número: zera a contagem. */
export function zerarErrosCodigo(): void {
  const e = ler();
  if (e.erros.length) gravar({ ...e, erros: [] });
}
