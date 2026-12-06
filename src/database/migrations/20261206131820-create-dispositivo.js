"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    // Aparelhos com a app instalada, para as notificações push (token do Expo).
    // Um token pertence a um único usuário: se o aparelho mudar de conta, passa para a nova.
    await queryInterface.createTable("dispositivo", {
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
        onDelete: "CASCADE", // apagar o usuário apaga os seus aparelhos
      },
      token: {
        type: Sequelize.STRING(255),
        allowNull: false,
        unique: true,
      },
      plataforma: {
        type: Sequelize.ENUM("ios", "android"),
        allowNull: true,
      },
      criado_em: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal("CURRENT_TIMESTAMP"),
      },
      // último registo feito pela app (serve para apagar os mais antigos quando há demasiados)
      atualizado_em: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal("CURRENT_TIMESTAMP"),
      },
    });

    await queryInterface.addIndex("dispositivo", ["usuario_id", "atualizado_em"], {
      name: "idx_dispositivo_usuario",
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("dispositivo");
  },
};
