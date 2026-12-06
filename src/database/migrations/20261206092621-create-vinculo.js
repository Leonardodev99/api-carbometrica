"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    // Ligação entre um nutricionista e um paciente. Nasce "pendente" (convite de um dos lados)
    // e passa a "ativo" quando o OUTRO lado aceita. Recusar, cancelar ou terminar apaga a linha.
    //
    // Nota: não há CHECK (nutricionista_id <> paciente_id) porque o MySQL proíbe CHECK em colunas
    // que têm chave estrangeira com ON DELETE/ON UPDATE. Quem garante isso é o controller.
    await queryInterface.createTable("vinculo", {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      nutricionista_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: "usuario", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE", // apagar um dos usuários apaga o vínculo
      },
      paciente_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: "usuario", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
      },
      // quem enviou o convite (um dos dois); só o outro lado pode aceitar
      convidado_por: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: "usuario", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
      },
      status: {
        type: Sequelize.ENUM("pendente", "ativo"),
        allowNull: false,
        defaultValue: "pendente",
      },
      criado_em: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal("CURRENT_TIMESTAMP"),
      },
      aceito_em: {
        type: Sequelize.DATE,
        allowNull: true,
      },
    });

    // um par só pode ter um vínculo (também vale com pedidos em simultâneo)
    await queryInterface.addIndex("vinculo", ["nutricionista_id", "paciente_id"], {
      unique: true,
      name: "uq_vinculo_par",
    });
    await queryInterface.addIndex("vinculo", ["paciente_id", "status"], {
      name: "idx_vinculo_paciente_status",
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("vinculo");
  },
};
