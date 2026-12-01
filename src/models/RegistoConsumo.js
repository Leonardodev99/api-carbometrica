import { Model, DataTypes, Op, ValidationError, ValidationErrorItem } from "sequelize";

export const REFEICOES = ["pequeno_almoco", "almoco", "lanche", "jantar", "ceia"];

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

// 00:00 UTC do dia indicado ("2026-12-01" ou Date)
function inicioDoDia(data) {
  const d =
    typeof data === "string" && /^\d{4}-\d{2}-\d{2}$/.test(data)
      ? new Date(`${data}T00:00:00Z`)
      : new Date(data);
  if (Number.isNaN(d.getTime())) throw new Error("Data inválida");
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export default class RegistoConsumo extends Model {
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
        },
        receita_id: {
          type: DataTypes.UUID,
          allowNull: true,
        },
        data_hora: {
          type: DataTypes.DATE,
          allowNull: false,
          defaultValue: DataTypes.NOW,
          validate: { isDate: { msg: "data_hora inválida" } },
        },
        refeicao: {
          type: DataTypes.ENUM(...REFEICOES),
          allowNull: false,
          validate: {
            isIn: {
              args: [REFEICOES],
              msg: `refeicao deve ser um de: ${REFEICOES.join(", ")}`,
            },
          },
        },
        porcoes_consumidas: {
          type: DataTypes.DECIMAL(6, 2),
          allowNull: false,
          defaultValue: 1,
          get: decimalGetter("porcoes_consumidas"),
          validate: {
            isDecimal: { msg: "porcoes_consumidas deve ser um número" },
            min: { args: [0.01], msg: "porcoes_consumidas deve ser maior que 0" },
            max: { args: [100], msg: "porcoes_consumidas não pode passar de 100" },
          },
        },
        // calculado a partir da receita; sem receita, é indicado manualmente
        carbo_consumido_g: {
          type: DataTypes.DECIMAL(8, 2),
          allowNull: false,
          get: decimalGetter("carbo_consumido_g"),
          validate: {
            min: { args: [0], msg: "carbo_consumido_g não pode ser negativo" },
          },
        },
      },
      {
        sequelize,
        modelName: "RegistoConsumo",
        tableName: "registo_consumo",
        timestamps: false,
        underscored: true,
        hooks: {
          // com receita, calcula os carboidratos e fixa-os no momento do registo
          beforeValidate: async (registo, options) => {
            if (!registo.receita_id) return;
            if (
              !registo.isNewRecord &&
              !registo.changed("receita_id") &&
              !registo.changed("porcoes_consumidas")
            ) {
              return;
            }

            const { Receita } = registo.constructor.sequelize.models;
            const receita = await Receita.findByPk(registo.receita_id, {
              transaction: options?.transaction,
            });
            if (!receita) {
              throw erroValidacao("Receita não encontrada", "receita_id", registo.receita_id);
            }
            if (!receita.publica && receita.usuario_id !== registo.usuario_id) {
              throw erroValidacao("Esta receita é privada", "receita_id", registo.receita_id);
            }

            const porcoes = Number(registo.porcoes_consumidas);
            if (Number.isNaN(porcoes)) return; // a validação do campo devolve o erro
            registo.carbo_consumido_g = arredondar(receita.carbo_por_porcao_g * porcoes);
          },
        },
      },
    );

    return this;
  }

  static associate(models) {
    this.belongsTo(models.Usuario, { foreignKey: "usuario_id", as: "usuario" });
    this.belongsTo(models.Receita, { foreignKey: "receita_id", as: "receita" });
  }

  // intervalo [inicio, fim) de um dia, em UTC
  static intervaloDoDia(data = new Date()) {
    const inicio = inicioDoDia(data);
    const fim = new Date(inicio.getTime() + 24 * 60 * 60 * 1000);
    return { inicio, fim };
  }

  // totalDoDia(usuario, data): soma dos carboidratos do dia (dia em UTC)
  static async totalDoDia(usuario, data = new Date(), { transaction } = {}) {
    const usuarioId = usuario?.id ?? usuario;
    const { inicio, fim } = this.intervaloDoDia(data);

    const soma = await this.sum("carbo_consumido_g", {
      where: {
        usuario_id: usuarioId,
        data_hora: { [Op.gte]: inicio, [Op.lt]: fim },
      },
      transaction,
    });
    return arredondar(Number(soma) || 0);
  }

  // calcularCarboConsumido(): carboidratos por porção da receita × porções consumidas
  async calcularCarboConsumido() {
    if (!this.receita_id) return this.carbo_consumido_g;
    const receita = this.receita ?? (await this.getReceita());
    if (!receita) return this.carbo_consumido_g;
    return arredondar(receita.carbo_por_porcao_g * this.porcoes_consumidas);
  }

  // excedeMeta(perfil): este registo ultrapassa a meta de carboidratos por refeição?
  excedeMeta(perfil) {
    const meta = perfil?.meta_carbo_refeicao_g;
    if (!meta) return false;
    return this.carbo_consumido_g > meta;
  }
}
