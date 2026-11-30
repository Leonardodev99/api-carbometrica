import { Model, DataTypes } from "sequelize";

// DECIMAL chega do MySQL como string; converte para número (ou null)
function decimalGetter(campo) {
  return function () {
    const valor = this.getDataValue(campo);
    return valor === null || valor === undefined ? null : Number(valor);
  };
}

export default class PerfilSaude extends Model {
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
          unique: { msg: "Este usuário já tem um perfil de saúde" },
        },
        tipo_diabetes: {
          type: DataTypes.ENUM("tipo_1", "tipo_2", "gestacional", "pre_diabetes"),
          allowNull: true,
          validate: {
            isIn: {
              args: [["tipo_1", "tipo_2", "gestacional", "pre_diabetes"]],
              msg: "Tipo de diabetes inválido",
            },
          },
        },
        meta_carbo_dia_g: {
          type: DataTypes.DECIMAL(6, 2),
          allowNull: true,
          get: decimalGetter("meta_carbo_dia_g"),
          validate: {
            min: { args: [1], msg: "A meta diária deve ser maior que 0" },
            max: { args: [1000], msg: "A meta diária não pode passar de 1000 g" },
          },
        },
        meta_carbo_refeicao_g: {
          type: DataTypes.DECIMAL(6, 2),
          allowNull: true,
          get: decimalGetter("meta_carbo_refeicao_g"),
          validate: {
            min: { args: [1], msg: "A meta por refeição deve ser maior que 0" },
            max: { args: [500], msg: "A meta por refeição não pode passar de 500 g" },
          },
        },
        peso_kg: {
          type: DataTypes.DECIMAL(5, 2),
          allowNull: true,
          get: decimalGetter("peso_kg"),
          validate: {
            min: { args: [1], msg: "Peso inválido" },
            max: { args: [500], msg: "Peso inválido" },
          },
        },
        definido_por: {
          type: DataTypes.ENUM("proprio", "medico"),
          allowNull: false,
          defaultValue: "proprio",
          validate: {
            isIn: {
              args: [["proprio", "medico"]],
              msg: "definido_por deve ser 'proprio' ou 'medico'",
            },
          },
        },
      },
      {
        sequelize,
        modelName: "PerfilSaude",
        tableName: "perfil_saude",
        timestamps: false,
        underscored: true,
        validate: {
          metaRefeicaoNaoExcedeDia() {
            if (
              this.meta_carbo_dia_g !== null &&
              this.meta_carbo_refeicao_g !== null &&
              this.meta_carbo_refeicao_g > this.meta_carbo_dia_g
            ) {
              throw new Error("A meta por refeição não pode ser maior que a meta diária");
            }
          },
        },
      },
    );

    return this;
  }

  static associate(models) {
    this.belongsTo(models.Usuario, { foreignKey: "usuario_id", as: "usuario" });
  }

  // definirMetas(dia, refeicao, origem)
  async definirMetas(dia, refeicao, origem = "proprio") {
    this.meta_carbo_dia_g = dia;
    this.meta_carbo_refeicao_g = refeicao;
    this.definido_por = origem;
    return this.save();
  }

  // percentagemDaMeta(carboG, base): base = "refeicao" (padrão) ou "dia"
  percentagemDaMeta(carboG, base = "refeicao") {
    const meta = base === "dia" ? this.meta_carbo_dia_g : this.meta_carbo_refeicao_g;
    if (!meta) return null;
    return Math.round((Number(carboG) / meta) * 10000) / 100;
  }

  // metaRestanteHoje(consumidoG): pode ser negativo se a meta foi ultrapassada
  metaRestanteHoje(consumidoG) {
    if (!this.meta_carbo_dia_g) return null;
    return Math.round((this.meta_carbo_dia_g - Number(consumidoG)) * 100) / 100;
  }

  metasDefinidas() {
    return this.meta_carbo_dia_g !== null && this.meta_carbo_refeicao_g !== null;
  }
}
