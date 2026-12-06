import { Model, DataTypes } from "sequelize";

// Vínculo entre um nutricionista e um paciente.
//  - nasce "pendente", enviado por um dos lados (convidado_por);
//  - só o OUTRO lado pode aceitar; depois fica "ativo";
//  - recusar, cancelar e terminar são todos o mesmo: apagar a linha (qualquer lado, a qualquer
//    momento; o acesso do nutricionista acaba de imediato).
// Só um vínculo ATIVO dá ao nutricionista acesso ao perfil e às metas do paciente.

export default class Vinculo extends Model {
  static init(sequelize) {
    super.init(
      {
        id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
        nutricionista_id: { type: DataTypes.UUID, allowNull: false },
        paciente_id: { type: DataTypes.UUID, allowNull: false },
        convidado_por: { type: DataTypes.UUID, allowNull: false },
        status: {
          type: DataTypes.ENUM("pendente", "ativo"),
          allowNull: false,
          defaultValue: "pendente",
          validate: {
            isIn: { args: [["pendente", "ativo"]], msg: "status deve ser pendente ou ativo" },
          },
        },
        criado_em: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
        aceito_em: { type: DataTypes.DATE, allowNull: true },
      },
      {
        sequelize,
        modelName: "Vinculo",
        tableName: "vinculo",
        timestamps: false,
        underscored: true,
        validate: {
          pessoasDiferentes() {
            if (this.nutricionista_id === this.paciente_id) {
              throw new Error("Não podes vincular-te a ti próprio");
            }
          },
          convidanteDoPar() {
            if (![this.nutricionista_id, this.paciente_id].includes(this.convidado_por)) {
              throw new Error("O convite tem de partir de um dos dois lados");
            }
          },
        },
      },
    );
    return this;
  }

  static associate(models) {
    this.belongsTo(models.Usuario, {
      foreignKey: "nutricionista_id",
      as: "nutricionista",
      onDelete: "CASCADE",
    });
    this.belongsTo(models.Usuario, {
      foreignKey: "paciente_id",
      as: "paciente",
      onDelete: "CASCADE",
    });
  }

  // O nutricionista tem acesso ativo a este paciente?
  static async ativo(nutricionistaId, pacienteId) {
    const vinculo = await this.findOne({
      where: { nutricionista_id: nutricionistaId, paciente_id: pacienteId, status: "ativo" },
      attributes: ["id"],
    });
    return vinculo !== null;
  }

  envolve(usuarioId) {
    return usuarioId === this.nutricionista_id || usuarioId === this.paciente_id;
  }

  // o id da outra pessoa do par
  outraParte(usuarioId) {
    return usuarioId === this.nutricionista_id ? this.paciente_id : this.nutricionista_id;
  }

  // só o lado que NÃO enviou o convite pode aceitá-lo
  podeAceitar(usuarioId) {
    return (
      this.status === "pendente" && this.envolve(usuarioId) && this.convidado_por !== usuarioId
    );
  }
}
