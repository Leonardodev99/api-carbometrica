"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    // Uma linha por refresh token emitido. O token nunca é guardado em claro: só o SHA-256.
    // A cada renovação o token usado fica "usado_em" e nasce um novo na mesma família; se um
    // token já usado voltar a aparecer, a família inteira é revogada (ver models/Sessao.js).
    await queryInterface.createTable("sessao", {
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
        onDelete: "CASCADE", // apagar o usuário apaga as suas sessões
      },
      // todos os tokens que descendem do mesmo login partilham a família
      familia_id: {
        type: Sequelize.UUID,
        allowNull: false,
      },
      token_hash: {
        type: Sequelize.STRING(64),
        allowNull: false,
        unique: true,
      },
      // versão da sessão do usuário quando o token foi emitido (mudar a senha invalida-o)
      token_versao: {
        type: Sequelize.INTEGER.UNSIGNED,
        allowNull: false,
        defaultValue: 0,
      },
      user_agent: {
        type: Sequelize.STRING(255),
        allowNull: true,
      },
      criado_em: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal("CURRENT_TIMESTAMP"),
      },
      expira_em: {
        type: Sequelize.DATE,
        allowNull: false,
      },
      // preenchido quando o token é trocado por um novo (rotação)
      usado_em: {
        type: Sequelize.DATE,
        allowNull: true,
      },
      // preenchido no logout ou quando se deteta reutilização
      revogado_em: {
        type: Sequelize.DATE,
        allowNull: true,
      },
    });

    await queryInterface.addIndex("sessao", ["familia_id"], { name: "idx_sessao_familia" });
    await queryInterface.addIndex("sessao", ["usuario_id", "expira_em"], {
      name: "idx_sessao_usuario_expira",
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("sessao");
  },
};
