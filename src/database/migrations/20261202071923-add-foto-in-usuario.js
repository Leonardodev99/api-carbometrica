"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    // opcional: guarda só o nome do ficheiro (ex.: 1764660000000_12345.jpg)
    await queryInterface.addColumn("usuario", "foto", {
      type: Sequelize.STRING(255),
      allowNull: true,
    });
  },

  async down(queryInterface) {
    await queryInterface.removeColumn("usuario", "foto");
  },
};
