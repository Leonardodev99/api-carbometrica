import { Model, DataTypes } from "sequelize";

export default class CategoriaIngrediente extends Model {
  static init(sequelize) {
    super.init(
      {
        id: {
          type: DataTypes.UUID,
          defaultValue: DataTypes.UUIDV4,
          primaryKey: true,
        },
        nome: {
          type: DataTypes.STRING(100),
          allowNull: false,
          unique: { msg: "Já existe uma categoria com este nome" },
          set(valor) {
            this.setDataValue("nome", String(valor).trim());
          },
          validate: {
            len: {
              args: [2, 100],
              msg: "O nome deve ter entre 2 e 100 caracteres",
            },
          },
        },
      },
      {
        sequelize,
        modelName: "CategoriaIngrediente",
        tableName: "categoria_ingrediente",
        timestamps: false,
        underscored: true,
      },
    );

    return this;
  }

  static associate(models) {
    this.hasMany(models.Ingrediente, {
      foreignKey: "categoria_id",
      as: "ingredientes",
    });
  }

  // listarIngredientes(): devolve os ingredientes aprovados desta categoria
  async listarIngredientes() {
    return this.getIngredientes({
      where: { status: "aprovado" },
      order: [["nome_principal", "ASC"]],
    });
  }
}
