import { Model, DataTypes, Op } from "sequelize";

// Denúncia de uma receita pública feita por outro usuário. Cada pessoa tem no máximo uma por receita;
// denunciar outra vez depois de resolvida volta a abri-la (ver registar).
export default class DenunciaReceita extends Model {
  static init(sequelize) {
    super.init(
      {
        id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
        receita_id: { type: DataTypes.UUID, allowNull: false },
        usuario_id: { type: DataTypes.UUID, allowNull: false },
        motivo: {
          type: DataTypes.STRING(500),
          allowNull: false,
          set(valor) {
            this.setDataValue("motivo", typeof valor === "string" ? valor.trim() : valor);
          },
          validate: {
            ehTexto(valor) {
              if (typeof valor !== "string") throw new Error("O motivo deve ser um texto");
            },
            len: { args: [5, 500], msg: "O motivo deve ter entre 5 e 500 caracteres" },
          },
        },
        status: {
          type: DataTypes.ENUM("aberta", "resolvida"),
          allowNull: false,
          defaultValue: "aberta",
          validate: { isIn: { args: [["aberta", "resolvida"]], msg: "status inválido" } },
        },
        resolucao: {
          type: DataTypes.ENUM("ocultada", "dispensada"),
          allowNull: true,
          validate: { isIn: { args: [["ocultada", "dispensada"]], msg: "resolucao inválida" } },
        },
        criada_em: { type: DataTypes.DATE(6), allowNull: false, defaultValue: DataTypes.NOW },
        resolvida_em: { type: DataTypes.DATE, allowNull: true },
        resolvida_por: { type: DataTypes.UUID, allowNull: true },
      },
      {
        sequelize,
        modelName: "DenunciaReceita",
        tableName: "denuncia_receita",
        timestamps: false,
        underscored: true,
      },
    );
    return this;
  }

  static associate(models) {
    this.belongsTo(models.Receita, {
      foreignKey: "receita_id",
      as: "receita",
      onDelete: "CASCADE",
    });
    this.belongsTo(models.Usuario, {
      foreignKey: "usuario_id",
      as: "denunciante",
      onDelete: "CASCADE",
    });
  }

  // Regista a denúncia de uma pessoa. Devolve { denuncia, estado }:
  //  - "criada": primeira denúncia dessa pessoa a esta receita
  //  - "reaberta": já tinha denunciado, estava resolvida, e volta a ficar aberta com o motivo novo
  //  - "repetida": já tem uma denúncia aberta (nada muda)
  static async registar(receitaId, usuarioId, motivo) {
    for (let tentativa = 0; tentativa < 2; tentativa++) {
      const existente = await this.findOne({
        where: { receita_id: receitaId, usuario_id: usuarioId },
      });
      if (existente) {
        if (existente.status === "aberta") return { denuncia: existente, estado: "repetida" };
        await existente.update({
          motivo,
          status: "aberta",
          resolucao: null,
          resolvida_em: null,
          resolvida_por: null,
          criada_em: new Date(),
        });
        return { denuncia: existente, estado: "reaberta" };
      }
      try {
        const denuncia = await this.create({
          receita_id: receitaId,
          usuario_id: usuarioId,
          motivo,
        });
        return { denuncia, estado: "criada" };
      } catch (erro) {
        // dois pedidos em simultâneo da mesma pessoa: o segundo vê o que o primeiro criou
        if (erro.name !== "SequelizeUniqueConstraintError" || tentativa === 1) throw erro;
      }
    }
    return undefined;
  }

  // Fecha as denúncias abertas de uma receita (ou de várias). Devolve quantas fechou.
  static async resolverAbertas(receitaId, resolucao, adminId, { transaction } = {}) {
    const [fechadas] = await this.update(
      { status: "resolvida", resolucao, resolvida_em: new Date(), resolvida_por: adminId },
      { where: { receita_id: receitaId, status: "aberta" }, transaction },
    );
    return fechadas;
  }

  static contarAbertas(receitaIds) {
    return this.count({
      where: { receita_id: { [Op.in]: receitaIds }, status: "aberta" },
      group: ["receita_id"],
    });
  }
}
