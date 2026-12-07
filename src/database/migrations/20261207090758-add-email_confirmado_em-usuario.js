"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    // Quando a pessoa provou que o email é dela (código recebido por email). NULL = por confirmar:
    // não consegue entrar na app. Sem valor por omissão: é a aplicação que o preenche.
    await queryInterface.addColumn("usuario", "email_confirmado_em", {
      type: Sequelize.DATE,
      allowNull: true,
    });

    // As contas que já existem (criadas antes desta regra) contam como confirmadas, senão
    // ficavam todas sem poder entrar.
    await queryInterface.sequelize.query(
      "UPDATE usuario SET email_confirmado_em = CURRENT_TIMESTAMP WHERE email_confirmado_em IS NULL",
    );
  },

  async down(queryInterface) {
    await queryInterface.removeColumn("usuario", "email_confirmado_em");
  },
};
