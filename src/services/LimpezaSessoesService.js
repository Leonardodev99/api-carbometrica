import { Op } from "sequelize";
import Sessao from "../models/Sessao.js";
import { apagarEmLotes } from "../utils/lotes.js";

// Uma sessão revogada (logout, ou reutilização detetada) deixa de servir de imediato: apresentar
// o token dá 401, exista a linha ou não. Fica uns dias só para consulta e depois apaga-se.
export const DIAS_REVOGADAS = 7;
export const LOTE_PADRAO = 500;

// Apaga da tabela `sessao` as linhas que já não servem para nada:
//  1. EXPIRADAS (`expira_em` passou). Até hoje só se limpavam as do usuário que fazia login ou
//     renovava; quem deixa de usar a app nunca as limpava.
//  2. REVOGADAS há mais de DIAS_REVOGADAS dias (mesmo ainda por expirar).
//
// NÃO apaga as já usadas (rodadas) e ainda por expirar, nem as ativas: as usadas servem para
// detetar quem reutiliza um token roubado, e só deixam de ser precisas quando expiram.
//
// - simular: só conta, não apaga.
// - agora / lote: para os testes.
export async function limparSessoes({
  simular = false,
  agora = new Date(),
  lote = LOTE_PADRAO,
} = {}) {
  const limiteRevogadas = new Date(agora.getTime() - DIAS_REVOGADAS * 24 * 60 * 60 * 1000);

  const expiradas = await apagarEmLotes(
    Sessao,
    { expira_em: { [Op.lt]: agora } },
    { lote, simular },
  );
  // as expiradas já saíram (ou, em simulação, são excluídas aqui para não contar duas vezes)
  const revogadas = await apagarEmLotes(
    Sessao,
    { revogado_em: { [Op.lt]: limiteRevogadas }, expira_em: { [Op.gte]: agora } },
    { lote, simular },
  );

  return {
    simulacao: simular,
    expiradas,
    revogadas,
    apagadas: simular ? 0 : expiradas + revogadas,
  };
}

// Lê os argumentos da linha de comandos: só --simular
export function lerArgumentosSessoes(argv) {
  const resultado = { simular: false, erros: [] };
  for (const arg of argv) {
    if (arg === "--simular") resultado.simular = true;
    else resultado.erros.push(`argumento desconhecido: ${arg}`);
  }
  return resultado;
}
