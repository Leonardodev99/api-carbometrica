"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    // Versão da sessão: o token leva este número (claim "tv"). Sobe 1 sempre que a senha
    // muda, e todos os tokens emitidos antes deixam de ser aceites.
    await queryInterface.addColumn("usuario", "token_versao", {
      type: Sequelize.INTEGER.UNSIGNED,
      allowNull: false,
      defaultValue: 0,
    });
  },

  async down(queryInterface) {
    await queryInterface.removeColumn("usuario", "token_versao");
  },
};
