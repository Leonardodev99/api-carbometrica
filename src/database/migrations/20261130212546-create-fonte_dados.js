"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("fonte_dados", {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      nome: {
        type: Sequelize.STRING(150),
        allowNull: false,
        unique: true,
      },
      referencia: {
        type: Sequelize.STRING(500),
        allowNull: true,
      },
      ano: {
        type: Sequelize.SMALLINT.UNSIGNED,
        allowNull: true,
      },
      nivel_confianca: {
        type: Sequelize.ENUM("alto", "medio", "baixo"),
        allowNull: false,
        defaultValue: "medio",
      },
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("fonte_dados");
  },
};
