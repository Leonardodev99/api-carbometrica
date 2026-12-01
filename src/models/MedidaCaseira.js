import { Model, DataTypes } from "sequelize";

export default class MedidaCaseira extends Model {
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
        descricao: {
          type: DataTypes.STRING(100),
          allowNull: false,
          set(valor) {
            this.setDataValue("descricao", String(valor).trim());
          },
          validate: {
            len: {
              args: [2, 100],
              msg: "A descrição deve ter entre 2 e 100 caracteres",
            },
          },
        },
        gramas_equivalentes: {
          type: DataTypes.DECIMAL(7, 2),
          allowNull: false,
          // DECIMAL chega do MySQL como string; converte para número
          get() {
            const valor = this.getDataValue("gramas_equivalentes");
            return valor === null || valor === undefined ? null : Number(valor);
          },
          validate: {
            isDecimal: { msg: "gramas_equivalentes deve ser um número" },
            min: { args: [0.01], msg: "gramas_equivalentes deve ser maior que 0" },
            max: { args: [99999.99], msg: "gramas_equivalentes é demasiado grande" },
          },
        },
      },
      {
        sequelize,
        modelName: "MedidaCaseira",
        tableName: "medida_caseira",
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
    this.hasMany(models.ReceitaIngrediente, {
      foreignKey: "medida_caseira_id",
      as: "usos",
    });
  }

  // paraGramas(quantidade): ex.: 2 colheres de sopa -> 2 × gramas_equivalentes
  paraGramas(quantidade) {
    const q = Number(quantidade);
    if (Number.isNaN(q) || q <= 0) {
      throw new Error("A quantidade deve ser um número maior que 0");
    }
    return Math.round(q * this.gramas_equivalentes * 100) / 100;
  }
}
