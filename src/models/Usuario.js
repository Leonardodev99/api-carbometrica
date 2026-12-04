import { Model, DataTypes } from "sequelize";
import bcrypt from "bcryptjs";
import { urlPublica } from "../utils/url.js";

export default class Usuario extends Model {
  static init(sequelize) {
    super.init(
      {
        id: {
          type: DataTypes.UUID,
          defaultValue: DataTypes.UUIDV4,
          primaryKey: true,
        },
        nome: {
          type: DataTypes.STRING(120),
          allowNull: false,
          set(valor) {
            this.setDataValue("nome", String(valor).trim());
          },
          validate: {
            len: {
              args: [2, 120],
              msg: "O nome deve ter entre 2 e 120 caracteres",
            },
            isNotStartWithNumber(value) {
              if (/^\d/.test(value)) {
                throw new Error("O nome não pode começar com número");
              }
            },
          },
        },
        email: {
          type: DataTypes.STRING(191),
          allowNull: false,
          unique: {
            msg: "Email já existe",
          },
          validate: {
            isEmail: {
              msg: "Email inválido",
            },
          },
          set(valor) {
            this.setDataValue("email", String(valor).trim().toLowerCase());
          },
        },
        senha_hash: {
          type: DataTypes.STRING(255),
          allowNull: false,
        },
        senha: {
          type: DataTypes.VIRTUAL,
          validate: {
            len: { args: [8, 72], msg: "A senha deve ter entre 8 e 72 caracteres" },
          },
        },
        papel: {
          type: DataTypes.ENUM("usuario", "nutricionista", "admin"),
          allowNull: false,
          defaultValue: "usuario",
          validate: {
            isIn: {
              args: [["usuario", "nutricionista", "admin"]],
              msg: "papel deve ser um de: usuario, nutricionista, admin",
            },
          },
        },
        // opcional: nome do ficheiro em uploads/images
        foto: {
          type: DataTypes.STRING(255),
          allowNull: true,
        },
        // endereço público da foto (null se o utilizador não tiver foto)
        foto_url: {
          type: DataTypes.VIRTUAL(DataTypes.STRING, ["foto"]),
          get() {
            const nome = this.getDataValue("foto");
            return nome ? urlPublica(`/images/${nome}`) : null;
          },
        },
        criado_em: {
          type: DataTypes.DATE,
          allowNull: false,
          defaultValue: DataTypes.NOW,
        },
      },
      {
        sequelize,
        modelName: "Usuario",
        tableName: "usuario",
        timestamps: false,
        underscored: true,

        hooks: {
          beforeSave: async (usuario) => {
            if (usuario.senha) {
              usuario.senha_hash = await bcrypt.hash(usuario.senha, 10);
            }
          },
        },
      },
    );

    return this;
  }

  static associate(models) {
    this.hasOne(models.PerfilSaude, { foreignKey: "usuario_id", as: "perfil" });
    this.hasMany(models.Ingrediente, { foreignKey: "proposto_por", as: "ingredientesPropostos" });
    this.hasMany(models.Ingrediente, { foreignKey: "revisado_por", as: "ingredientesRevistos" });
    this.hasMany(models.Receita, { foreignKey: "usuario_id", as: "receitas" });
    this.hasMany(models.RegistoConsumo, { foreignKey: "usuario_id", as: "consumos" });
  }

  podeRevisarIngredientes() {
    return this.papel === "nutricionista" || this.papel === "admin";
  }

  toJSON() {
    const dados = { ...this.get() };
    delete dados.senha_hash;
    return dados;
  }
  checkPassword(password) {
    return bcrypt.compare(password, this.senha_hash);
  }
}
