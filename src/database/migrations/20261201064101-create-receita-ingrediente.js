"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("receita_ingrediente", {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      receita_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: "receita", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
      },
      ingrediente_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: "ingrediente", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "RESTRICT",
      },
      medida_caseira_id: {
        type: Sequelize.UUID,
        allowNull: true, // sem medida, a quantidade já é em gramas
        references: { model: "medida_caseira", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "RESTRICT",
      },
      // quantidade na unidade escolhida (ex.: 2 colheres de sopa, ou 150 g)
      quantidade: {
        type: Sequelize.DECIMAL(8, 2),
        allowNull: false,
      },
      // quantidade convertida para gramas (calculada)
      quantidade_g: {
        type: Sequelize.DECIMAL(8, 2),
        allowNull: false,
      },
      // carboidratos desta linha (calculado)
      carbo_g: {
        type: Sequelize.DECIMAL(8, 2),
        allowNull: false,
        defaultValue: 0,
      },
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("receita_ingrediente");
  },
};
