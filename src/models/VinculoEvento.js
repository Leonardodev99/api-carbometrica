import { Model, DataTypes } from "sequelize";

export const TIPOS_EVENTO = ["convite", "aceite", "recusado", "cancelado", "terminado"];

// Histórico dos vínculos: um acontecimento por linha, que fica depois de o vínculo ser apagado.
//  - convite: alguém convidou a outra pessoa
//  - aceite: o convite foi aceite (ou os dois convidaram-se um ao outro)
//  - recusado: quem recebeu o convite apagou-o
//  - cancelado: quem enviou o convite apagou-o
//  - terminado: um vínculo ativo foi terminado por um dos dois
// Os registos só se escrevem pelo VinculoController, na mesma transação da mudança.
export default class VinculoEvento extends Model {
  static init(sequelize) {
    super.init(
      {
        id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
        vinculo_id: { type: DataTypes.UUID, allowNull: false },
        nutricionista_id: { type: DataTypes.UUID, allowNull: false },
        paciente_id: { type: DataTypes.UUID, allowNull: false },
        tipo: {
          type: DataTypes.ENUM(...TIPOS_EVENTO),
          allowNull: false,
          validate: {
            isIn: { args: [TIPOS_EVENTO], msg: `tipo deve ser um de: ${TIPOS_EVENTO.join(", ")}` },
          },
        },
        ator_id: { type: DataTypes.UUID, allowNull: false },
        criado_em: { type: DataTypes.DATE(6), allowNull: false, defaultValue: DataTypes.NOW },
      },
      {
        sequelize,
        modelName: "VinculoEvento",
        tableName: "vinculo_evento",
        timestamps: false,
        underscored: true,
        validate: {
          atorDoPar() {
            if (![this.nutricionista_id, this.paciente_id].includes(this.ator_id)) {
              throw new Error("O ator tem de ser um dos dois lados do vínculo");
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
}
