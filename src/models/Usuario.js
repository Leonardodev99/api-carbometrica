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
        // sobe 1 a cada mudança de senha; invalida os tokens emitidos antes
        token_versao: {
          type: DataTypes.INTEGER.UNSIGNED,
          allowNull: false,
          defaultValue: 0,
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
        // quando provou que o email é dela; null = por confirmar (não consegue entrar)
        email_confirmado_em: {
          type: DataTypes.DATE,
          allowNull: true,
          defaultValue: null, // para a conta acabada de criar já trazer o campo (null) na resposta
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
    this.hasMany(models.Vinculo, {
      foreignKey: "nutricionista_id",
      as: "vinculosComoNutricionista",
    });
    this.hasMany(models.Vinculo, { foreignKey: "paciente_id", as: "vinculosComoPaciente" });
    this.hasMany(models.Dispositivo, { foreignKey: "usuario_id", as: "dispositivos" });
    this.hasMany(models.ConfirmacaoEmail, { foreignKey: "usuario_id", as: "confirmacoesEmail" });
  }

  emailConfirmado() {
    return this.email_confirmado_em !== null;
  }

  // Marca o email como confirmado. `novoEmail` (troca de email) substitui o endereço.
  async confirmarEmail(novoEmail) {
    return this.update({
      ...(novoEmail && { email: novoEmail }),
      email_confirmado_em: new Date(),
    });
  }

  podeRevisarIngredientes() {
    return this.papel === "nutricionista" || this.papel === "admin";
  }

  toJSON() {
    const dados = { ...this.get() };
    delete dados.senha_hash;
    delete dados.token_versao;
    return dados;
  }

  // Muda a senha e termina todas as sessões abertas (os tokens antigos deixam de valer).
  async definirSenha(novoHash) {
    return this.update({
      senha_hash: novoHash,
      token_versao: (this.token_versao ?? 0) + 1,
    });
  }

  // Termina todas as sessões (tokens de acesso e refresh tokens) sem mudar a senha.
  async terminarSessoes() {
    await this.increment("token_versao");
  }

  checkPassword(password) {
    return bcrypt.compare(password, this.senha_hash);
  }
}
