import { Model, DataTypes, ValidationError, ValidationErrorItem } from "sequelize";

// DECIMAL chega do MySQL como string; converte para número (ou null)
function decimalGetter(campo) {
  return function () {
    const valor = this.getDataValue(campo);
    return valor === null || valor === undefined ? null : Number(valor);
  };
}

const arredondar = (n) => Math.round(n * 100) / 100;

function erroValidacao(mensagem, campo, valor) {
  return new ValidationError(null, [
    new ValidationErrorItem(mensagem, "Validation error", campo, valor),
  ]);
}

// atualiza os totais da receita a que o item pertence
async function atualizarReceita(item, { transaction } = {}) {
  const { Receita } = item.constructor.sequelize.models;
  const receita = await Receita.findByPk(item.receita_id, { transaction });
  if (receita) await receita.recalcularTotais({ transaction });
}

export default class ReceitaIngrediente extends Model {
  static init(sequelize) {
    super.init(
      {
        id: {
          type: DataTypes.UUID,
          defaultValue: DataTypes.UUIDV4,
          primaryKey: true,
        },
        receita_id: {
          type: DataTypes.UUID,
          allowNull: false,
        },
        ingrediente_id: {
          type: DataTypes.UUID,
          allowNull: false,
        },
        medida_caseira_id: {
          type: DataTypes.UUID,
          allowNull: true,
        },
        quantidade: {
          type: DataTypes.DECIMAL(8, 2),
          allowNull: false,
          get: decimalGetter("quantidade"),
          validate: {
            isDecimal: { msg: "quantidade deve ser um número" },
            min: { args: [0.01], msg: "quantidade deve ser maior que 0" },
            max: { args: [999999.99], msg: "quantidade é demasiado grande" },
          },
        },
        // calculados automaticamente (hook beforeValidate)
        quantidade_g: {
          type: DataTypes.DECIMAL(8, 2),
          allowNull: false,
          get: decimalGetter("quantidade_g"),
        },
        carbo_g: {
          type: DataTypes.DECIMAL(8, 2),
          allowNull: false,
          defaultValue: 0,
          get: decimalGetter("carbo_g"),
        },
      },
      {
        sequelize,
        modelName: "ReceitaIngrediente",
        tableName: "receita_ingrediente",
        timestamps: false,
        underscored: true,
        hooks: {
          // recalcula quantidade_g e carbo_g antes de validar/gravar
          beforeValidate: async (item, options) => {
            await item.recalcular(options);
          },
          // mantém os totais da receita atualizados
          afterSave: async (item, options) => {
            await atualizarReceita(item, options);
          },
          afterDestroy: async (item, options) => {
            await atualizarReceita(item, options);
          },
        },
      },
    );

    return this;
  }

  static associate(models) {
    this.belongsTo(models.Receita, { foreignKey: "receita_id", as: "receita" });
    this.belongsTo(models.Ingrediente, {
      foreignKey: "ingrediente_id",
      as: "ingrediente",
    });
    this.belongsTo(models.MedidaCaseira, {
      foreignKey: "medida_caseira_id",
      as: "medida",
    });
  }

  // Carrega ingrediente e medida, valida e preenche quantidade_g e carbo_g.
  async recalcular({ transaction } = {}) {
    const { Ingrediente, MedidaCaseira } = this.constructor.sequelize.models;

    const quantidade = Number(this.quantidade);
    if (this.quantidade === null || this.quantidade === undefined || Number.isNaN(quantidade)) {
      return; // a validação do campo "quantidade" devolve o erro
    }
    if (!this.ingrediente_id) return;

    const ingrediente = await Ingrediente.findByPk(this.ingrediente_id, { transaction });
    if (!ingrediente) {
      throw erroValidacao("Ingrediente não encontrado", "ingrediente_id", this.ingrediente_id);
    }
    if (!ingrediente.estaAprovado()) {
      throw erroValidacao(
        `O ingrediente "${ingrediente.nome_principal}" ainda não foi aprovado`,
        "ingrediente_id",
        this.ingrediente_id,
      );
    }

    let gramas = quantidade;
    if (this.medida_caseira_id) {
      const medida = await MedidaCaseira.findByPk(this.medida_caseira_id, { transaction });
      if (!medida || medida.ingrediente_id !== ingrediente.id) {
        throw erroValidacao(
          "Medida caseira inválida para este ingrediente",
          "medida_caseira_id",
          this.medida_caseira_id,
        );
      }
      gramas = medida.paraGramas(quantidade);
    }

    this.quantidade_g = arredondar(gramas);
    this.carbo_g = ingrediente.calcularCarbo(gramas);
  }

  // converterParaGramas(): quantidade na unidade escolhida -> gramas
  async converterParaGramas() {
    if (!this.medida_caseira_id) return this.quantidade;
    const medida = this.medida ?? (await this.getMedida());
    return medida.paraGramas(this.quantidade);
  }

  // calcularCarbo(): carboidratos desta linha
  async calcularCarbo() {
    const ingrediente = this.ingrediente ?? (await this.getIngrediente());
    return ingrediente.calcularCarbo(await this.converterParaGramas());
  }

  // alterarQuantidade(qtd, medida): medida pode ser uma MedidaCaseira, um id ou null
  async alterarQuantidade(quantidade, medida = null, options = {}) {
    this.quantidade = quantidade;
    this.medida_caseira_id = medida?.id ?? medida ?? null;
    // Recalcula ANTES do save(): numa atualização o Sequelize só grava os campos que já
    // estavam alterados quando o save() começa; o que o hook beforeValidate muda a seguir
    // (quantidade_g e carbo_g) ficava por gravar e os totais da receita não mudavam.
    await this.recalcular(options);
    return this.save(options);
  }
}
