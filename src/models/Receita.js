import { Model, DataTypes, ValidationError, ValidationErrorItem } from "sequelize";
import { urlPublica } from "../utils/url.js";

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

export default class Receita extends Model {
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
        nome: {
          type: DataTypes.STRING(150),
          allowNull: false,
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
        descricao: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
        modo_preparo: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
        num_porcoes: {
          type: DataTypes.INTEGER.UNSIGNED,
          allowNull: false,
          defaultValue: 1,
          validate: {
            isInt: { msg: "num_porcoes deve ser um número inteiro" },
            min: { args: [1], msg: "num_porcoes deve ser pelo menos 1" },
            max: { args: [1000], msg: "num_porcoes não pode passar de 1000" },
          },
        },
        // rendimento: peso da receita pronta, em gramas
        peso_final_g: {
          type: DataTypes.DECIMAL(8, 2),
          allowNull: true,
          get: decimalGetter("peso_final_g"),
          validate: {
            min: { args: [0.01], msg: "peso_final_g deve ser maior que 0" },
            max: { args: [999999.99], msg: "peso_final_g é demasiado grande" },
          },
        },
        // calculados: não devem ser definidos diretamente pelo cliente
        carbo_total_g: {
          type: DataTypes.DECIMAL(8, 2),
          allowNull: false,
          defaultValue: 0,
          get: decimalGetter("carbo_total_g"),
        },
        carbo_por_porcao_g: {
          type: DataTypes.DECIMAL(8, 2),
          allowNull: false,
          defaultValue: 0,
          get: decimalGetter("carbo_por_porcao_g"),
        },
        publica: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
        // opcional: nome do ficheiro em uploads/images
        imagem: {
          type: DataTypes.STRING(255),
          allowNull: true,
        },
        // caminho público da imagem (null se a receita não tiver imagem)
        imagem_url: {
          type: DataTypes.VIRTUAL(DataTypes.STRING, ["imagem"]),
          get() {
            const nome = this.getDataValue("imagem");
            return nome ? urlPublica(`/images/${nome}`) : null;
          },
        },
        criada_em: {
          type: DataTypes.DATE,
          allowNull: false,
          defaultValue: DataTypes.NOW,
        },
        // Moderação (feita pelo admin DEPOIS de a receita ser pública). Uma receita ocultada tem
        // publica = false e ocultada_em preenchido. Só se mexe nisto pelos métodos ocultar,
        // restaurar e pedirRevisao.
        ocultada_em: { type: DataTypes.DATE, allowNull: true },
        ocultada_por: { type: DataTypes.UUID, allowNull: true },
        motivo_moderacao: { type: DataTypes.TEXT, allowNull: true },
        revisao_pedida_em: { type: DataTypes.DATE, allowNull: true },
      },
      {
        sequelize,
        modelName: "Receita",
        tableName: "receita",
        timestamps: false,
        underscored: true,
        hooks: {
          // mantém carbo_por_porcao_g coerente com o total e o nº de porções
          beforeSave: (receita) => {
            if (
              receita.isNewRecord ||
              receita.changed("num_porcoes") ||
              receita.changed("carbo_total_g")
            ) {
              receita.carbo_por_porcao_g = arredondar(receita.carbo_total_g / receita.num_porcoes);
            }
          },
        },
      },
    );

    return this;
  }

  static associate(models) {
    this.belongsTo(models.Usuario, { foreignKey: "usuario_id", as: "autor" });
    this.hasMany(models.ReceitaIngrediente, {
      foreignKey: "receita_id",
      as: "itens",
    });
    // Ativar quando o model RegistoConsumo existir:
    // this.hasMany(models.RegistoConsumo, { foreignKey: "receita_id", as: "consumos" });
  }

  // adicionarIngrediente(ing, qtd, medida): aceita instâncias ou ids
  async adicionarIngrediente(ingrediente, quantidade, medida = null, options = {}) {
    const { ReceitaIngrediente } = this.constructor.sequelize.models;
    return ReceitaIngrediente.create(
      {
        receita_id: this.id,
        ingrediente_id: ingrediente?.id ?? ingrediente,
        medida_caseira_id: medida?.id ?? medida ?? null,
        quantidade,
      },
      options,
    );
  }

  // removerIngrediente(itemId): devolve true se removeu
  async removerIngrediente(itemId, options = {}) {
    const { ReceitaIngrediente } = this.constructor.sequelize.models;
    const item = await ReceitaIngrediente.findOne({
      where: { id: itemId, receita_id: this.id },
      ...options,
    });
    if (!item) return false;
    await item.destroy(options); // o hook afterDestroy recalcula os totais
    return true;
  }

  // calcularCarboTotal(): soma dos carboidratos dos itens (lida da base de dados)
  async calcularCarboTotal({ transaction } = {}) {
    const { ReceitaIngrediente } = this.constructor.sequelize.models;
    const soma = await ReceitaIngrediente.sum("carbo_g", {
      where: { receita_id: this.id },
      transaction,
    });
    return arredondar(Number(soma) || 0);
  }

  // calcularCarboPorPorcao(): carboidratos totais / nº de porções
  calcularCarboPorPorcao(total = this.carbo_total_g) {
    return arredondar(total / this.num_porcoes);
  }

  // recalcula e grava carbo_total_g (e, pelo hook, carbo_por_porcao_g)
  async recalcularTotais({ transaction } = {}) {
    this.carbo_total_g = await this.calcularCarboTotal({ transaction });
    return this.save({ transaction });
  }

  // calcularPercentagemDaMeta(perfil): % da meta por refeição que uma porção ocupa
  calcularPercentagemDaMeta(perfil) {
    if (!perfil) return null;
    return perfil.percentagemDaMeta(this.carbo_por_porcao_g, "refeicao");
  }

  // peso de uma porção em gramas (null se o rendimento não foi indicado)
  pesoPorPorcaoG() {
    if (!this.peso_final_g) return null;
    return arredondar(this.peso_final_g / this.num_porcoes);
  }

  // ajustarPorcoes(n)
  async ajustarPorcoes(n) {
    this.num_porcoes = n;
    return this.save(); // o hook beforeSave recalcula carbo_por_porcao_g
  }

  // O que se mostra da moderação: a autora vê o motivo, mas não o id do admin.
  // (O cliente nunca vê os campos soltos: só o objeto "moderacao", ou null.)
  toJSON() {
    const dados = super.toJSON();
    // consulta parcial (ex.: só id e nome, num include) que não trouxe estes campos: não inventa nada
    const atributos = this._options?.attributes;
    const carregado = !Array.isArray(atributos) || atributos.includes("ocultada_em");
    if (carregado) {
      dados.moderacao = dados.ocultada_em
        ? {
            ocultada_em: dados.ocultada_em,
            motivo: dados.motivo_moderacao,
            revisao_pedida_em: dados.revisao_pedida_em ?? null,
          }
        : null;
    }
    delete dados.ocultada_em;
    delete dados.ocultada_por;
    delete dados.motivo_moderacao;
    delete dados.revisao_pedida_em;
    return dados;
  }

  estaOcultada() {
    return Boolean(this.ocultada_em);
  }

  // ocultar(adminId, motivo): tira a receita do público e guarda o motivo. Também serve para manter
  // oculta uma receita cuja revisão foi pedida (atualiza o motivo e limpa o pedido de revisão).
  async ocultar(adminId, motivo, { transaction } = {}) {
    const texto = typeof motivo === "string" ? motivo.trim() : "";
    if (texto.length < 3 || texto.length > 500) {
      throw erroValidacao("O motivo deve ter entre 3 e 500 caracteres", "motivo", motivo);
    }
    this.publica = false;
    this.ocultada_em = new Date();
    this.ocultada_por = adminId;
    this.motivo_moderacao = texto;
    this.revisao_pedida_em = null;
    return this.save({ transaction });
  }

  // restaurar(): volta a ser pública e apaga o rasto da moderação
  async restaurar({ transaction } = {}) {
    this.publica = true;
    this.ocultada_em = null;
    this.ocultada_por = null;
    this.motivo_moderacao = null;
    this.revisao_pedida_em = null;
    return this.save({ transaction });
  }

  // a autora pede ao admin que reveja a receita (já corrigida)
  async pedirRevisao({ transaction } = {}) {
    this.revisao_pedida_em = new Date();
    return this.save({ transaction });
  }

  // tornarPublica(): só receitas com pelo menos um ingrediente
  async tornarPublica() {
    const { ReceitaIngrediente } = this.constructor.sequelize.models;
    const total = await ReceitaIngrediente.count({ where: { receita_id: this.id } });
    if (total === 0) {
      throw erroValidacao(
        "A receita precisa de pelo menos um ingrediente para ser pública",
        "publica",
        true,
      );
    }
    this.publica = true;
    return this.save();
  }

  // duplicar(novoDono): cópia privada da receita para outro utilizador
  async duplicar(novoDono) {
    const { ReceitaIngrediente } = this.constructor.sequelize.models;
    const donoId = novoDono?.id ?? novoDono;

    return this.constructor.sequelize.transaction(async (transaction) => {
      const copia = await this.constructor.create(
        {
          usuario_id: donoId,
          nome: this.nome,
          descricao: this.descricao,
          modo_preparo: this.modo_preparo,
          num_porcoes: this.num_porcoes,
          peso_final_g: this.peso_final_g,
          publica: false,
        },
        { transaction },
      );

      const itens = await ReceitaIngrediente.findAll({
        where: { receita_id: this.id },
        transaction,
      });
      for (const item of itens) {
        await copia.adicionarIngrediente(
          item.ingrediente_id,
          item.quantidade,
          item.medida_caseira_id,
          { transaction },
        );
      }

      return copia.reload({ transaction });
    });
  }
}
