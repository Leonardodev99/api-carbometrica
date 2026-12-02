import { Model, DataTypes } from "sequelize";
import { importarIngredientes } from "../services/ImportacaoService.js";

export const NIVEIS_CONFIANCA = ["alto", "medio", "baixo"];

export default class FonteDados extends Model {
  static init(sequelize) {
    super.init(
      {
        id: {
          type: DataTypes.UUID,
          defaultValue: DataTypes.UUIDV4,
          primaryKey: true,
        },
        nome: {
          type: DataTypes.STRING(150),
          allowNull: false,
          unique: { msg: "Já existe uma fonte de dados com este nome" },
          set(valor) {
            this.setDataValue("nome", String(valor).trim());
          },
          validate: {
            len: {
              args: [2, 150],
              msg: "O nome deve ter entre 2 e 150 caracteres",
            },
          },
        },
        referencia: {
          type: DataTypes.STRING(500),
          allowNull: true,
          set(valor) {
            this.setDataValue(
              "referencia",
              valor === null || valor === undefined || String(valor).trim() === ""
                ? null
                : String(valor).trim(),
            );
          },
        },
        ano: {
          type: DataTypes.SMALLINT.UNSIGNED,
          allowNull: true,
          validate: {
            isInt: { msg: "O ano deve ser um número inteiro" },
            anoPlausivel(valor) {
              const max = new Date().getFullYear() + 1;
              if (valor !== null && (valor < 1900 || valor > max)) {
                throw new Error(`O ano deve estar entre 1900 e ${max}`);
              }
            },
          },
        },
        nivel_confianca: {
          type: DataTypes.ENUM(...NIVEIS_CONFIANCA),
          allowNull: false,
          defaultValue: "medio",
          validate: {
            isIn: {
              args: [NIVEIS_CONFIANCA],
              msg: "nivel_confianca deve ser 'alto', 'medio' ou 'baixo'",
            },
          },
        },
      },
      {
        sequelize,
        modelName: "FonteDados",
        tableName: "fonte_dados",
        timestamps: false,
        underscored: true,
      },
    );

    return this;
  }

  static associate(models) {
    this.hasMany(models.Ingrediente, {
      foreignKey: "fonte_dados_id",
      as: "ingredientes",
    });
  }

  // ehConfiavel(): só fontes de nível "alto" contam como confiáveis
  ehConfiavel() {
    return this.nivel_confianca === "alto";
  }

  // importarDados(ficheiro): importa ingredientes de um CSV para esta fonte.
  // Devolve o relatório { criados, ignorados, erros, ... } (ver ImportacaoService).
  async importarDados(ficheiro, opcoes = {}) {
    return importarIngredientes(this, ficheiro, opcoes);
  }
}
