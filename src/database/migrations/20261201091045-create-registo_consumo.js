"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("registo_consumo", {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      usuario_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: "usuario", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
      },
      // opcional: se a receita for apagada, o histórico do utilizador mantém-se
      receita_id: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: "receita", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
      },
      data_hora: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal("CURRENT_TIMESTAMP"),
      },
      refeicao: {
        type: Sequelize.ENUM("pequeno_almoco", "almoco", "lanche", "jantar", "ceia"),
        allowNull: false,
      },
      porcoes_consumidas: {
        type: Sequelize.DECIMAL(6, 2),
        allowNull: false,
        defaultValue: 1,
      },
      // guardado no momento do registo, para o histórico não mudar se a receita mudar
      carbo_consumido_g: {
        type: Sequelize.DECIMAL(8, 2),
        allowNull: false,
      },
    });

    // acelera totalDoDia(usuario, data) e o histórico por utilizador
    await queryInterface.addIndex("registo_consumo", ["usuario_id", "data_hora"], {
      name: "idx_registo_consumo_usuario_data",
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("registo_consumo");
  },
};
