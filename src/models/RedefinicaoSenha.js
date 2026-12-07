import { Model, DataTypes } from "sequelize";
import { emitirCodigo, consumirCodigo } from "./codigoPorEmail.js";

export { VALIDADE_MINUTOS, MAX_TENTATIVAS, INTERVALO_ENTRE_CODIGOS_S } from "./codigoPorEmail.js";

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

  // Gera um código de 6 dígitos para o utilizador e guarda só o hash (ver codigoPorEmail.js).
  // Devolve o código em claro (para enviar por email) ou null se já foi pedido
  // um há menos de INTERVALO_ENTRE_CODIGOS_S segundos.
  static emitir(usuario) {
    return emitirCodigo(this, usuario);
  }

  // Confere o código do utilizador. Devolve true e marca-o como usado, ou false.
  static async consumir(usuario, codigo) {
    return (await consumirCodigo(this, usuario, codigo)) !== null;
  }

  // apaga todos os códigos do utilizador (depois de redefinir a senha)
  static async limpar(usuario) {
    return this.destroy({ where: { usuario_id: usuario.id } });
  }
}
