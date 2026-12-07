import { Model, DataTypes, Op } from "sequelize";
import { createHash, randomBytes, randomUUID } from "node:crypto";

// Sessão de longa duração (refresh token).
//
// O token de acesso (JWT) dura pouco; com o refresh token a app obtém outro sem pedir a senha.
//  - É um valor aleatório de 256 bits (não um JWT) e só o seu SHA-256 fica na base de dados.
//    Um hash rápido chega porque o token já é aleatório (não se adivinha, ao contrário de uma senha).
//  - ROTAÇÃO: cada renovação gasta o token e devolve um novo, da mesma "família".
//  - REUTILIZAÇÃO: se um token já gasto voltar a aparecer, alguém o copiou: a família inteira é
//    revogada e o dono tem de entrar de novo.
//  - Mudar a senha (ou terminar todas as sessões) sobe usuario.token_versao e invalida todos.

const TAMANHO_TOKEN = 43; // 32 bytes em base64url

export const hashDoToken = (token) => createHash("sha256").update(token).digest("hex");

// REFRESH_TOKEN_DIAS no .env (por omissão 30)
export function diasDeValidade() {
  const dias = Number(process.env.REFRESH_TOKEN_DIAS);
  return Number.isFinite(dias) && dias > 0 ? dias : 30;
}

export default class Sessao extends Model {
  static init(sequelize) {
    super.init(
      {
        id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
        usuario_id: { type: DataTypes.UUID, allowNull: false },
        familia_id: { type: DataTypes.UUID, allowNull: false },
        token_hash: { type: DataTypes.STRING(64), allowNull: false, unique: true },
        token_versao: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
        user_agent: { type: DataTypes.STRING(255), allowNull: true },
        criado_em: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
        expira_em: { type: DataTypes.DATE, allowNull: false },
        usado_em: { type: DataTypes.DATE, allowNull: true },
        revogado_em: { type: DataTypes.DATE, allowNull: true },
      },
      {
        sequelize,
        modelName: "Sessao",
        tableName: "sessao",
        timestamps: false,
        underscored: true,
      },
    );
    return this;
  }

  static associate(models) {
    this.belongsTo(models.Usuario, {
      foreignKey: "usuario_id",
      as: "usuario",
      onDelete: "CASCADE",
    });
  }

  // Cria um refresh token novo. Devolve o token EM CLARO (só aqui existe) e a linha guardada.
  // Sem familia_id começa uma família nova (um login); com ele continua a mesma (uma renovação).
  static async emitir(usuario, { familia_id, user_agent, transaction } = {}) {
    const token = randomBytes(32).toString("base64url");
    const sessao = await this.create(
      {
        usuario_id: usuario.id,
        familia_id: familia_id ?? randomUUID(),
        token_hash: hashDoToken(token),
        token_versao: usuario.token_versao ?? 0,
        user_agent: user_agent ? String(user_agent).slice(0, 255) : null,
        expira_em: new Date(Date.now() + diasDeValidade() * 24 * 60 * 60 * 1000),
      },
      { transaction },
    );
    return { token, sessao };
  }

  // Troca um refresh token por um novo (rotação).
  // Devolve { usuario, refresh_token } ou null (token desconhecido, expirado, revogado, já usado
  // ou de uma sessão terminada). O motivo nunca é revelado a quem chama.
  static async rodar(token, { user_agent } = {}) {
    if (typeof token !== "string" || token.length !== TAMANHO_TOKEN) return null;

    const sessao = await this.findOne({ where: { token_hash: hashDoToken(token) } });
    if (!sessao || sessao.revogado_em || sessao.expira_em <= new Date()) return null;

    // já foi trocado antes: alguém o está a reutilizar
    if (sessao.usado_em) {
      await this.revogarFamilia(sessao.familia_id);
      return null;
    }

    const usuario = await this.sequelize.models.Usuario.findByPk(sessao.usuario_id);
    if (!usuario) return null;

    // a senha mudou (ou as sessões foram terminadas) depois de este token ser emitido
    if ((usuario.token_versao ?? 0) !== sessao.token_versao) {
      await this.revogarFamilia(sessao.familia_id);
      return null;
    }

    const novo = await this.sequelize.transaction(async (transaction) => {
      // "gasta" o token com um UPDATE condicional: com dois pedidos em simultâneo só um
      // consegue (o outro conta como reutilização e revoga a família)
      const [gastos] = await this.update(
        { usado_em: new Date() },
        { where: { id: sessao.id, usado_em: null, revogado_em: null }, transaction },
      );
      if (gastos !== 1) {
        await this.revogarFamilia(sessao.familia_id, { transaction });
        return null;
      }
      return this.emitir(usuario, { familia_id: sessao.familia_id, user_agent, transaction });
    });
    if (!novo) return null;

    await this.limparExpiradas(usuario.id);
    return { usuario, refresh_token: novo.token, familia_id: sessao.familia_id };
  }

  // Revoga todos os tokens de uma família (logout, ou reutilização detetada).
  static revogarFamilia(familia_id, { transaction } = {}) {
    return this.update(
      { revogado_em: new Date() },
      { where: { familia_id, revogado_em: null }, transaction },
    );
  }

  // Logout: revoga a sessão a que o token pertence. Devolve true se o token existia.
  static async terminar(token) {
    if (typeof token !== "string" || token.length !== TAMANHO_TOKEN) return false;
    const sessao = await this.findOne({ where: { token_hash: hashDoToken(token) } });
    if (!sessao) return false;
    await this.revogarFamilia(sessao.familia_id);
    return true;
  }

  // As sessões ATIVAS do usuário: uma por dispositivo (família), a mais recente primeiro.
  // Ativa = o último refresh token da família ainda não foi usado, nem revogado, nem expirou, e é
  // da versão de sessão atual (se a senha mudou, a sessão já morreu mesmo sem estar revogada).
  // Devolve { id (= familia_id), user_agent, entrou_em, ultima_renovacao_em, expira_em }.
  static async ativasDoUsuario(usuario, agora = new Date()) {
    const cabecas = await this.findAll({
      where: {
        usuario_id: usuario.id,
        usado_em: null,
        revogado_em: null,
        expira_em: { [Op.gt]: agora },
        token_versao: usuario.token_versao ?? 0,
      },
      order: [["criado_em", "DESC"]],
    });
    if (cabecas.length === 0) return [];

    // o início de cada sessão é o primeiro token da família (o do login)
    const inicios = await this.findAll({
      where: { usuario_id: usuario.id, familia_id: { [Op.in]: cabecas.map((c) => c.familia_id) } },
      attributes: [
        "familia_id",
        [this.sequelize.fn("MIN", this.sequelize.col("criado_em")), "inicio"],
      ],
      group: ["familia_id"],
      raw: true,
    });
    const inicioDe = new Map(inicios.map((i) => [i.familia_id, new Date(i.inicio)]));

    return cabecas.map((c) => ({
      id: c.familia_id,
      user_agent: c.user_agent,
      entrou_em: inicioDe.get(c.familia_id) ?? c.criado_em,
      ultima_renovacao_em: c.criado_em,
      expira_em: c.expira_em,
    }));
  }

  // Termina UMA sessão ativa do usuário (a família inteira). Devolve true, ou false se o usuário
  // não tem nenhuma sessão ativa com esse id (inexistente, já terminada, ou de outra pessoa).
  static async terminarDoUsuario(usuario, familia_id) {
    const ativas = await this.ativasDoUsuario(usuario);
    if (!ativas.some((a) => a.id === familia_id)) return false;
    await this.update(
      { revogado_em: new Date() },
      { where: { usuario_id: usuario.id, familia_id, revogado_em: null } },
    );
    return true;
  }

  // Termina todas as sessões ativas do usuário, menos `exceto` (a atual). Devolve quantas.
  static async terminarOutras(usuario, exceto) {
    const outras = (await this.ativasDoUsuario(usuario)).filter((a) => a.id !== exceto);
    if (outras.length === 0) return 0;
    await this.update(
      { revogado_em: new Date() },
      {
        where: {
          usuario_id: usuario.id,
          familia_id: { [Op.in]: outras.map((o) => o.id) },
          revogado_em: null,
        },
      },
    );
    return outras.length;
  }

  // Apaga as linhas já expiradas do usuário (as usadas ficam até expirar: servem para detetar reutilização).
  static limparExpiradas(usuario_id) {
    return this.destroy({ where: { usuario_id, expira_em: { [Op.lt]: new Date() } } });
  }
}
