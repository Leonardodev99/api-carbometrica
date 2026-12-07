import { Model, DataTypes, Op } from "sequelize";
import { urlPublica } from "../utils/url.js";

export const ESTADOS_ALIMENTO = ["cru", "cozido", "seco", "frito"];
export const STATUS_INGREDIENTE = ["pendente", "aprovado", "rejeitado"];

// DECIMAL chega do MySQL como string; converte para número (ou null)
function decimalGetter(campo) {
  return function () {
    const valor = this.getDataValue(campo);
    return valor === null || valor === undefined ? null : Number(valor);
  };
}

const arredondar = (n) => Math.round(n * 100) / 100;

function exigirRevisor(revisor) {
  if (!revisor || !revisor.podeRevisarIngredientes?.()) {
    throw new Error("Apenas nutricionistas ou administradores podem rever ingredientes");
  }
}

export default class Ingrediente extends Model {
  static init(sequelize) {
    super.init(
      {
        id: {
          type: DataTypes.UUID,
          defaultValue: DataTypes.UUIDV4,
          primaryKey: true,
        },
        nome_principal: {
          type: DataTypes.STRING(150),
          allowNull: false,
          set(valor) {
            this.setDataValue("nome_principal", String(valor).trim());
          },
          validate: {
            len: {
              args: [2, 150],
              msg: "O nome deve ter entre 2 e 150 caracteres",
            },
          },
        },
        estado: {
          type: DataTypes.ENUM(...ESTADOS_ALIMENTO),
          allowNull: false,
          defaultValue: "cru",
          validate: {
            isIn: {
              args: [ESTADOS_ALIMENTO],
              msg: `estado deve ser um de: ${ESTADOS_ALIMENTO.join(", ")}`,
            },
          },
        },
        carbo_100g: {
          type: DataTypes.DECIMAL(5, 2),
          allowNull: false,
          get: decimalGetter("carbo_100g"),
          validate: {
            min: { args: [0], msg: "carbo_100g não pode ser negativo" },
            max: { args: [100], msg: "carbo_100g não pode passar de 100" },
          },
        },
        fibra_100g: {
          type: DataTypes.DECIMAL(5, 2),
          allowNull: false,
          defaultValue: 0,
          get: decimalGetter("fibra_100g"),
          validate: {
            min: { args: [0], msg: "fibra_100g não pode ser negativa" },
            max: { args: [100], msg: "fibra_100g não pode passar de 100" },
          },
        },
        indice_glicemico: {
          type: DataTypes.SMALLINT.UNSIGNED,
          allowNull: true,
          validate: {
            isInt: { msg: "indice_glicemico deve ser um número inteiro" },
            min: { args: [0], msg: "indice_glicemico inválido" },
            max: { args: [110], msg: "indice_glicemico não pode passar de 110" },
          },
        },
        origem_angola: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
        status: {
          type: DataTypes.ENUM(...STATUS_INGREDIENTE),
          allowNull: false,
          defaultValue: "pendente",
          validate: {
            isIn: {
              args: [STATUS_INGREDIENTE],
              msg: `status deve ser um de: ${STATUS_INGREDIENTE.join(", ")}`,
            },
          },
        },
        categoria_id: {
          type: DataTypes.UUID,
          allowNull: false,
        },
        fonte_dados_id: {
          type: DataTypes.UUID,
          allowNull: true,
        },
        proposto_por: {
          type: DataTypes.UUID,
          allowNull: true,
        },
        revisado_por: {
          type: DataTypes.UUID,
          allowNull: true,
        },
        // motivo da rejeição (só preenchido quando status = "rejeitado")
        motivo_rejeicao: {
          type: DataTypes.STRING(255),
          allowNull: true,
          validate: { len: { args: [0, 255], msg: "O motivo deve ter no máximo 255 caracteres" } },
        },
        // opcional: nome do ficheiro em uploads/images
        imagem: {
          type: DataTypes.STRING(255),
          allowNull: true,
        },
        // endereço público da imagem (null se o ingrediente não tiver imagem)
        imagem_url: {
          type: DataTypes.VIRTUAL(DataTypes.STRING, ["imagem"]),
          get() {
            const nome = this.getDataValue("imagem");
            return nome ? urlPublica(`/images/${nome}`) : null;
          },
        },
      },
      {
        sequelize,
        modelName: "Ingrediente",
        tableName: "ingrediente",
        timestamps: false,
        underscored: true,
      },
    );

    return this;
  }

  static associate(models) {
    this.belongsTo(models.CategoriaIngrediente, {
      foreignKey: "categoria_id",
      as: "categoria",
    });
    this.belongsTo(models.FonteDados, {
      foreignKey: "fonte_dados_id",
      as: "fonte",
    });
    this.belongsTo(models.Usuario, {
      foreignKey: "proposto_por",
      as: "proponente",
    });
    this.belongsTo(models.Usuario, {
      foreignKey: "revisado_por",
      as: "revisor",
    });
    this.hasMany(models.IngredienteSinonimo, {
      foreignKey: "ingrediente_id",
      as: "sinonimos",
    });
    this.hasMany(models.MedidaCaseira, {
      foreignKey: "ingrediente_id",
      as: "medidas",
    });
    this.hasMany(models.ReceitaIngrediente, {
      foreignKey: "ingrediente_id",
      as: "usos",
    });
  }

  // buscarPorNome(termo): procura no nome principal e nos sinónimos.
  // Por omissão só devolve ingredientes aprovados.
  static async buscarPorNome(termo, { apenasAprovados = true } = {}) {
    const texto = String(termo ?? "").trim();
    if (!texto) return [];

    // escapa os carateres especiais do LIKE
    const padrao = `%${texto.replace(/[\\%_]/g, "\\$&")}%`;

    return this.findAll({
      where: {
        ...(apenasAprovados && { status: "aprovado" }),
        [Op.or]: [
          { nome_principal: { [Op.like]: padrao } },
          { "$sinonimos.nome$": { [Op.like]: padrao } },
        ],
      },
      include: [
        {
          model: this.sequelize.models.IngredienteSinonimo,
          as: "sinonimos",
          required: false,
        },
      ],
      order: [["nome_principal", "ASC"]],
    });
  }

  // calcularCarbo(gramas): carboidratos totais da porção
  calcularCarbo(gramas) {
    const g = Number(gramas);
    if (Number.isNaN(g) || g < 0) {
      throw new Error("A quantidade em gramas deve ser um número positivo");
    }
    return arredondar((this.carbo_100g * g) / 100);
  }

  // calcularCarboLiquido(gramas): carboidratos menos fibra (nunca negativo)
  calcularCarboLiquido(gramas) {
    const g = Number(gramas);
    if (Number.isNaN(g) || g < 0) {
      throw new Error("A quantidade em gramas deve ser um número positivo");
    }
    const liquido = Math.max(this.carbo_100g - this.fibra_100g, 0);
    return arredondar((liquido * g) / 100);
  }

  // adicionarSinonimo(nome, idioma)
  async adicionarSinonimo(nome, idioma = "pt") {
    return this.constructor.sequelize.models.IngredienteSinonimo.create({
      ingrediente_id: this.id,
      nome,
      idioma,
    });
  }

  // adicionarMedida(desc, gramas)
  async adicionarMedida(descricao, gramas) {
    return this.constructor.sequelize.models.MedidaCaseira.create({
      ingrediente_id: this.id,
      descricao,
      gramas_equivalentes: gramas,
    });
  }

  // aprovar(revisor): só nutricionista ou admin
  async aprovar(revisor) {
    exigirRevisor(revisor);
    this.status = "aprovado";
    this.revisado_por = revisor.id;
    this.motivo_rejeicao = null; // uma aprovação limpa uma rejeição anterior
    return this.save();
  }

  // rejeitar(revisor, motivo): o motivo é obrigatório
  // e fica guardado em motivo_rejeicao
  async rejeitar(revisor, motivo) {
    exigirRevisor(revisor);
    if (!motivo || !String(motivo).trim()) {
      throw new Error("O motivo da rejeição é obrigatório");
    }
    this.status = "rejeitado";
    this.revisado_por = revisor.id;
    this.motivo_rejeicao = String(motivo).trim();
    return this.save();
  }

  // resubmeter(correcoes): o proponente volta a propor um ingrediente rejeitado.
  // Só um "rejeitado" pode voltar a "pendente"; a revisão e o motivo anteriores
  // são limpos. As correções e o novo estado vão num único UPDATE (atómico):
  // se colidir com outro ingrediente aprovado/pendente, nada fica gravado.
  async resubmeter(correcoes = {}) {
    if (this.status !== "rejeitado") {
      throw new Error("Só um ingrediente rejeitado pode ser submetido de novo");
    }
    this.set(correcoes);
    this.status = "pendente";
    this.revisado_por = null;
    this.motivo_rejeicao = null;
    return this.save();
  }

  estaAprovado() {
    return this.status === "aprovado";
  }
}
