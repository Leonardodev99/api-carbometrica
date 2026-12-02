"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    // preenchido só quando o status é "rejeitado"
    await queryInterface.addColumn("ingrediente", "motivo_rejeicao", {
      type: Sequelize.STRING(255),
      allowNull: true,
    });
  },

  async down(queryInterface) {
    await queryInterface.removeColumn("ingrediente", "motivo_rejeicao");
  },
};
