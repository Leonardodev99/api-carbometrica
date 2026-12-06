import { Model, DataTypes } from "sequelize";

// Token do Expo que o formato de uma app Expo devolve (getExpoPushTokenAsync)
export const FORMATO_TOKEN_EXPO = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]+\]$/;
export const MAX_DISPOSITIVOS = 10; // por usuário; ao passar disto apagam-se os mais antigos

export const tokenExpoValido = (token) =>
  typeof token === "string" && token.length <= 255 && FORMATO_TOKEN_EXPO.test(token);

// Aparelho com a app instalada, onde chegam as notificações push.
export default class Dispositivo extends Model {
  static init(sequelize) {
    super.init(
      {
        id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
        usuario_id: { type: DataTypes.UUID, allowNull: false },
        token: {
          type: DataTypes.STRING(255),
          allowNull: false,
          unique: true,
          validate: {
            formatoExpo(valor) {
              if (!tokenExpoValido(valor)) throw new Error("token de push inválido");
            },
          },
        },
        plataforma: {
          type: DataTypes.ENUM("ios", "android"),
          allowNull: true,
          validate: {
            isIn: { args: [["ios", "android"]], msg: "plataforma deve ser ios ou android" },
          },
        },
        criado_em: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
        atualizado_em: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      },
      {
        sequelize,
        modelName: "Dispositivo",
        tableName: "dispositivo",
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

  // Regista (ou atualiza) o aparelho de um usuário. Se o token já era de outra conta, passa para
  // esta: assim, quem entra com outra conta no mesmo telemóvel não deixa notificações na antiga.
  // Devolve { dispositivo, criado }.
  static async registar(usuarioId, token, plataforma = null) {
    const agora = new Date();
    for (let tentativa = 0; tentativa < 2; tentativa++) {
      const existente = await this.findOne({ where: { token } });
      if (existente) {
        await existente.update({ usuario_id: usuarioId, plataforma, atualizado_em: agora });
        return { dispositivo: existente, criado: false };
      }
      try {
        const dispositivo = await this.create({
          usuario_id: usuarioId,
          token,
          plataforma,
          atualizado_em: agora,
        });
        return { dispositivo, criado: true };
      } catch (erro) {
        // dois pedidos em simultâneo com o mesmo token: o segundo atualiza o que o primeiro criou
        if (erro.name !== "SequelizeUniqueConstraintError" || tentativa === 1) throw erro;
      }
    }
    return undefined;
  }

  // Apaga os mais antigos de quem tem mais de MAX_DISPOSITIVOS
  static async limitar(usuarioId) {
    const todos = await this.findAll({
      where: { usuario_id: usuarioId },
      attributes: ["id"],
      order: [
        ["atualizado_em", "DESC"],
        ["id", "ASC"],
      ],
    });
    const excedentes = todos.slice(MAX_DISPOSITIVOS).map((d) => d.id);
    if (excedentes.length > 0) await this.destroy({ where: { id: excedentes } });
  }
}
