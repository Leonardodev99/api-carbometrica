import { Op } from "sequelize";
import Usuario from "../models/Usuario.js";

export const DIAS_PADRAO = 7;
export const LOTE_PADRAO = 500;

// Aceita só um número inteiro de dias, 1 ou mais (ou o texto dele); qualquer outra coisa → padrão.
// Nunca devolve 0 nem negativo: com 0 apagavam-se contas acabadas de registar.
export function lerDias(valor) {
  const n = typeof valor === "string" && /^\d+$/.test(valor.trim()) ? Number(valor) : valor;
  return Number.isInteger(n) && n >= 1 ? n : DIAS_PADRAO;
}

// Apaga as contas que nunca confirmaram o email e foram criadas há mais de `dias` dias.
//
// Uma conta destas nunca conseguiu entrar na app, por isso não tem dados; os códigos de
// confirmação vão em cascata. Só se apagam usuários comuns (`papel = "usuario"`), que é o único
// papel que o registo público cria: se por algum motivo um nutricionista ou admin estiver por
// confirmar, não é uma conta abandonada. Confirmadas nunca são tocadas, por antigas que sejam.
// Quando alguém volta a registar o mesmo email de uma conta por confirmar, `criado_em` renova-se
// (ver UsuarioController.store), por isso o prazo conta desde o último registo.
//
// - simular: só conta, não apaga.
// - agora / lote: para os testes (a data de referência e o tamanho de cada DELETE).
export async function limparContasNaoConfirmadas({
  dias = DIAS_PADRAO,
  simular = false,
  agora = new Date(),
  lote = LOTE_PADRAO,
} = {}) {
  const diasValidos = lerDias(dias);
  const limite = new Date(agora.getTime() - diasValidos * 24 * 60 * 60 * 1000);
  const where = {
    email_confirmado_em: null,
    papel: "usuario",
    criado_em: { [Op.lt]: limite },
  };

  if (simular) {
    return {
      dias: diasValidos,
      limite,
      simulacao: true,
      encontradas: await Usuario.count({ where }),
      apagadas: 0,
    };
  }

  // em lotes, para não bloquear a tabela com um único DELETE enorme
  let apagadas = 0;
  for (;;) {
    const ids = (await Usuario.findAll({ where, attributes: ["id"], limit: lote })).map(
      (u) => u.id,
    );
    if (ids.length === 0) break;
    // repete as condições no DELETE: se entretanto a conta foi confirmada, não se apaga
    apagadas += await Usuario.destroy({ where: { ...where, id: { [Op.in]: ids } } });
    if (ids.length < lote) break;
  }
  return { dias: diasValidos, limite, simulacao: false, encontradas: apagadas, apagadas };
}

// Lê os argumentos da linha de comandos: --dias=N e --simular
export function lerArgumentos(argv, env = {}) {
  const resultado = { dias: lerDias(env.LIMPEZA_CONTAS_DIAS), simular: false, erros: [] };
  for (const arg of argv) {
    if (arg === "--simular") resultado.simular = true;
    else if (arg.startsWith("--dias=")) {
      const valor = arg.slice("--dias=".length);
      if (/^\d+$/.test(valor) && Number(valor) >= 1) resultado.dias = Number(valor);
      else
        resultado.erros.push(`--dias tem de ser um número inteiro, 1 ou mais (recebi "${valor}")`);
    } else resultado.erros.push(`argumento desconhecido: ${arg}`);
  }
  return resultado;
}
