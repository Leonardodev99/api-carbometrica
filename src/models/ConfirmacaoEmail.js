import { Model, DataTypes } from "sequelize";
import { emitirCodigo, consumirCodigo } from "./codigoPorEmail.js";

// Código de 6 dígitos que prova que a pessoa tem acesso ao email. Serve para duas coisas:
//  - confirmar o email do registo (a conta só entra na app depois disto);
//  - confirmar o NOVO email numa troca de email (o email só muda depois de confirmado).
// O registo guarda o endereço a que o código foi enviado (`email`).
export default class ConfirmacaoEmail extends Model {
  static init(sequelize) {
    super.init(
      {
        id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
        usuario_id: { type: DataTypes.UUID, allowNull: false },
        email: { type: DataTypes.STRING(191), allowNull: false },
        codigo_hash: { type: DataTypes.STRING(255), allowNull: false },
        expira_em: { type: DataTypes.DATE, allowNull: false },
        tentativas: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, defaultValue: 0 },
        usado_em: { type: DataTypes.DATE, allowNull: true },
        criado_em: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      },
      {
        sequelize,
        modelName: "ConfirmacaoEmail",
        tableName: "confirmacao_email",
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

  // Gera o código para `email` (guarda só o hash). Devolve o código em claro ou null se já foi
  // pedido um há menos de 1 minuto. Os códigos anteriores por usar deixam de valer.
  static emitir(usuario, email) {
    return emitirCodigo(this, usuario, { email });
  }

  // Confere o código. `email` restringe o registo ao endereço esperado (confirmação do registo);
  // sem ele serve o último código do utilizador (troca de email). Devolve o registo usado ou null.
  static consumir(usuario, codigo, email) {
    return consumirCodigo(this, usuario, codigo, email ? { email } : {});
  }
}
