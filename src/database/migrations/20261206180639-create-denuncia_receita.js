"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    // Denúncias de receitas públicas. Cada pessoa tem no máximo uma por receita: se denunciar outra
    // vez depois de resolvida, a mesma linha volta a abrir-se (por isso o índice único).
    await queryInterface.createTable("denuncia_receita", {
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
        onDelete: "CASCADE", // apagar a receita apaga as denúncias
      },
      usuario_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: "usuario", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE", // apagar a conta de quem denunciou apaga a denúncia
      },
      motivo: {
        type: Sequelize.STRING(500),
        allowNull: false,
      },
      status: {
        type: Sequelize.ENUM("aberta", "resolvida"),
        allowNull: false,
        defaultValue: "aberta",
      },
      // como foi resolvida: a receita foi ocultada, ou o admin dispensou a denúncia
      resolucao: {
        type: Sequelize.ENUM("ocultada", "dispensada"),
        allowNull: true,
      },
      criada_em: {
        type: Sequelize.DATE(6),
        allowNull: false,
      },
      resolvida_em: {
        type: Sequelize.DATE,
        allowNull: true,
      },
      resolvida_por: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: "usuario", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
      },
    });

    await queryInterface.addIndex("denuncia_receita", ["receita_id", "usuario_id"], {
      unique: true,
      name: "uq_denuncia_receita_usuario",
    });
    await queryInterface.addIndex("denuncia_receita", ["status", "receita_id"], {
      name: "idx_denuncia_status_receita",
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("denuncia_receita");
  },
};
