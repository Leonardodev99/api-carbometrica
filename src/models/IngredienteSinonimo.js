import { Model, DataTypes } from "sequelize";

// minúsculas e sem acentos: "Fúnji" -> "funji"
function normalizar(texto) {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();
}

export default class IngredienteSinonimo extends Model {
  static init(sequelize) {
    super.init(
      {
        id: {
          type: DataTypes.UUID,
          defaultValue: DataTypes.UUIDV4,
          primaryKey: true,
        },
        ingrediente_id: {
          type: DataTypes.UUID,
          allowNull: false,
        },
        nome: {
          type: DataTypes.STRING(150),
          allowNull: false,
          set(valor) {
            this.setDataValue("nome", String(valor).trim());
          },
          validate: {
            len: {
              args: [2, 150],
              msg: "O sinónimo deve ter entre 2 e 150 caracteres",
            },
          },
        },
        idioma: {
          type: DataTypes.STRING(30),
          allowNull: false,
          defaultValue: "pt",
          set(valor) {
            this.setDataValue("idioma", String(valor).trim().toLowerCase());
          },
          validate: {
            len: {
              args: [2, 30],
              msg: "O idioma deve ter entre 2 e 30 caracteres",
            },
          },
        },
      },
      {
        sequelize,
        modelName: "IngredienteSinonimo",
        tableName: "ingrediente_sinonimo",
        timestamps: false,
        underscored: true,
      },
    );

    return this;
  }

  static associate(models) {
    this.belongsTo(models.Ingrediente, {
      foreignKey: "ingrediente_id",
      as: "ingrediente",
    });
  }

  // corresponde(termo): ignora maiúsculas e acentos; aceita correspondência parcial
  corresponde(termo) {
    const procurado = normalizar(termo);
    if (!procurado) return false;
    return normalizar(this.nome).includes(procurado);
  }
}
