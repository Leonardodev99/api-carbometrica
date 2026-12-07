import { Op } from "sequelize";
import bcrypt from "bcryptjs";
import { randomInt } from "node:crypto";

// Código de 6 dígitos enviado por email, partilhado pela redefinição de senha e pela
// confirmação de email. Recebe o model (RedefinicaoSenha ou ConfirmacaoEmail): ambos têm as
// colunas usuario_id, codigo_hash, expira_em, tentativas, usado_em e criado_em.

export const VALIDADE_MINUTOS = 15;
export const MAX_TENTATIVAS = 5;
export const INTERVALO_ENTRE_CODIGOS_S = 60;

// Gera um código para o utilizador e guarda só o hash. Os códigos anteriores ainda por usar
// deixam de valer. Devolve o código em claro (para enviar por email) ou null se já foi pedido
// um há menos de INTERVALO_ENTRE_CODIGOS_S segundos. `extra` são colunas a mais do registo.
export async function emitirCodigo(Modelo, usuario, extra = {}) {
  const recente = await Modelo.findOne({
    where: {
      usuario_id: usuario.id,
      criado_em: { [Op.gt]: new Date(Date.now() - INTERVALO_ENTRE_CODIGOS_S * 1000) },
    },
  });
  if (recente) return null;

  const codigo = String(randomInt(0, 1_000_000)).padStart(6, "0");

  await Modelo.destroy({ where: { usuario_id: usuario.id, usado_em: null } });
  await Modelo.create({
    usuario_id: usuario.id,
    codigo_hash: await bcrypt.hash(codigo, 10),
    expira_em: new Date(Date.now() + VALIDADE_MINUTOS * 60 * 1000),
    ...extra,
  });

  return codigo;
}

// Confere o código do utilizador. Devolve o registo (já marcado como usado) ou null.
// Cada tentativa conta (máximo MAX_TENTATIVAS); um código só pode ser usado uma vez.
// `filtro` restringe o registo (ex.: { email }).
export async function consumirCodigo(Modelo, usuario, codigo, filtro = {}) {
  if (typeof codigo !== "string" || !/^\d{6}$/.test(codigo)) return null;

  const registo = await Modelo.findOne({
    where: { usuario_id: usuario.id, usado_em: null, ...filtro },
    order: [["criado_em", "DESC"]],
  });
  if (!registo || registo.expira_em <= new Date()) return null;

  // conta a tentativa ANTES de comparar; o UPDATE condicional impede
  // que pedidos em paralelo passem do máximo
  const [reservadas] = await Modelo.update(
    { tentativas: Modelo.sequelize.literal("tentativas + 1") },
    { where: { id: registo.id, usado_em: null, tentativas: { [Op.lt]: MAX_TENTATIVAS } } },
  );
  if (reservadas === 0) return null;

  if (!(await bcrypt.compare(codigo, registo.codigo_hash))) return null;

  // usa o código uma única vez, mesmo com dois pedidos certos em simultâneo
  const [usados] = await Modelo.update(
    { usado_em: new Date() },
    { where: { id: registo.id, usado_em: null } },
  );
  return usados === 1 ? registo : null;
}
