"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("receita", {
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
      nome: {
        type: Sequelize.STRING(150),
        allowNull: false,
      },
      descricao: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      modo_preparo: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      num_porcoes: {
        type: Sequelize.INTEGER.UNSIGNED,
        allowNull: false,
        defaultValue: 1,
      },
      // rendimento: peso da receita pronta, em gramas
      peso_final_g: {
        type: Sequelize.DECIMAL(8, 2),
        allowNull: true,
      },
      // calculados a partir de receita_ingrediente
      carbo_total_g: {
        type: Sequelize.DECIMAL(8, 2),
        allowNull: false,
        defaultValue: 0,
      },
      carbo_por_porcao_g: {
        type: Sequelize.DECIMAL(8, 2),
        allowNull: false,
        defaultValue: 0,
      },
      publica: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      criada_em: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal("CURRENT_TIMESTAMP"),
      },
    });

    await queryInterface.addIndex("receita", ["nome"], {
      name: "idx_receita_nome",
    });
    await queryInterface.addIndex("receita", ["publica"], {
      name: "idx_receita_publica",
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("receita");
  },
};
