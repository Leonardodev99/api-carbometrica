import { Model, DataTypes, Op } from "sequelize";
import bcrypt from "bcryptjs";
import { randomInt } from "node:crypto";

export const VALIDADE_MINUTOS = 15;
export const MAX_TENTATIVAS = 5;
export const INTERVALO_ENTRE_CODIGOS_S = 60;

export default class RedefinicaoSenha extends Model {
  static init(sequelize) {
    super.init(
      {
        id: {
          type: DataTypes.UUID,
          defaultValue: DataTypes.UUIDV4,
          primaryKey: true,
        },
        usuario_id: {
          type: DataTypes.UUID,
          allowNull: false,
        },
        codigo_hash: {
          type: DataTypes.STRING(255),
          allowNull: false,
        },
        expira_em: {
          type: DataTypes.DATE,
          allowNull: false,
        },
        tentativas: {
          type: DataTypes.TINYINT.UNSIGNED,
          allowNull: false,
          defaultValue: 0,
        },
        usado_em: {
          type: DataTypes.DATE,
          allowNull: true,
        },
        criado_em: {
          type: DataTypes.DATE,
          allowNull: false,
          defaultValue: DataTypes.NOW,
        },
      },
      {
        sequelize,
        modelName: "RedefinicaoSenha",
        tableName: "redefinicao_senha",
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

  // Gera um código de 6 dígitos para o utilizador e guarda só o hash.
  // Os códigos anteriores ainda por usar deixam de valer.
  // Devolve o código em claro (para enviar por email) ou null se já foi pedido
  // um há menos de INTERVALO_ENTRE_CODIGOS_S segundos.
  static async emitir(usuario) {
    const recente = await this.findOne({
      where: {
        usuario_id: usuario.id,
        criado_em: { [Op.gt]: new Date(Date.now() - INTERVALO_ENTRE_CODIGOS_S * 1000) },
      },
    });
    if (recente) return null;

    const codigo = String(randomInt(0, 1_000_000)).padStart(6, "0");

    await this.destroy({ where: { usuario_id: usuario.id, usado_em: null } });
    await this.create({
      usuario_id: usuario.id,
      codigo_hash: await bcrypt.hash(codigo, 10),
      expira_em: new Date(Date.now() + VALIDADE_MINUTOS * 60 * 1000),
    });

    return codigo;
  }

  // Confere o código do utilizador. Devolve true e marca-o como usado, ou false.
  // Cada tentativa conta (máximo MAX_TENTATIVAS); um código só pode ser usado uma vez.
  static async consumir(usuario, codigo) {
    if (typeof codigo !== "string" || !/^\d{6}$/.test(codigo)) return false;

    const registo = await this.findOne({
      where: { usuario_id: usuario.id, usado_em: null },
      order: [["criado_em", "DESC"]],
    });
    if (!registo || registo.expira_em <= new Date()) return false;

    // conta a tentativa ANTES de comparar; o UPDATE condicional impede
    // que pedidos em paralelo passem do máximo
    const [reservadas] = await this.update(
      { tentativas: sequelizeIncrement(this.sequelize) },
      { where: { id: registo.id, usado_em: null, tentativas: { [Op.lt]: MAX_TENTATIVAS } } },
    );
    if (reservadas === 0) return false;

    if (!(await bcrypt.compare(codigo, registo.codigo_hash))) return false;

    // usa o código uma única vez, mesmo com dois pedidos certos em simultâneo
    const [usados] = await this.update(
      { usado_em: new Date() },
      { where: { id: registo.id, usado_em: null } },
    );
    return usados === 1;
  }

  // apaga todos os códigos do utilizador (depois de redefinir a senha)
  static async limpar(usuario) {
    return this.destroy({ where: { usuario_id: usuario.id } });
  }
}

function sequelizeIncrement(sequelize) {
  return sequelize.literal("tentativas + 1");
}
