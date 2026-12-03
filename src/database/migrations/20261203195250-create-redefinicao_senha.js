"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("redefinicao_senha", {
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
        onDelete: "CASCADE", // apagar o usuário apaga os seus códigos
      },
      // o código de 6 dígitos nunca é guardado em claro: só o hash (bcrypt)
      codigo_hash: {
        type: Sequelize.STRING(255),
        allowNull: false,
      },
      expira_em: {
        type: Sequelize.DATE,
        allowNull: false,
      },
      // tentativas erradas; ao chegar ao máximo o código deixa de servir
      tentativas: {
        type: Sequelize.TINYINT.UNSIGNED,
        allowNull: false,
        defaultValue: 0,
      },
      usado_em: {
        type: Sequelize.DATE,
        allowNull: true,
      },
      criado_em: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal("CURRENT_TIMESTAMP"),
      },
    });

    await queryInterface.addIndex("redefinicao_senha", ["usuario_id", "criado_em"], {
      name: "idx_redefinicao_usuario_criado",
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("redefinicao_senha");
  },
};
