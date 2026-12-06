"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    // Moderação das receitas públicas (depois de publicar). Uma receita ocultada pelo admin deixa de
    // ser pública (publica = false) e fica com estes campos; a autora continua a vê-la e a editá-la.
    await queryInterface.addColumn("receita", "ocultada_em", {
      type: Sequelize.DATE,
      allowNull: true,
    });
    await queryInterface.addColumn("receita", "ocultada_por", {
      type: Sequelize.UUID,
      allowNull: true,
      references: { model: "usuario", key: "id" },
      onUpdate: "CASCADE",
      onDelete: "SET NULL", // apagar o admin não apaga a decisão, só quem a tomou
    });
    await queryInterface.addColumn("receita", "motivo_moderacao", {
      type: Sequelize.TEXT,
      allowNull: true,
    });
    // a autora pediu nova revisão depois de corrigir a receita
    await queryInterface.addColumn("receita", "revisao_pedida_em", {
      type: Sequelize.DATE,
      allowNull: true,
    });

    await queryInterface.addIndex("receita", ["ocultada_em"], { name: "idx_receita_ocultada_em" });
  },

  async down(queryInterface) {
    await queryInterface.removeIndex("receita", "idx_receita_ocultada_em");
    await queryInterface.removeColumn("receita", "revisao_pedida_em");
    await queryInterface.removeColumn("receita", "motivo_moderacao");
    await queryInterface.removeColumn("receita", "ocultada_por");
    await queryInterface.removeColumn("receita", "ocultada_em");
  },
};
