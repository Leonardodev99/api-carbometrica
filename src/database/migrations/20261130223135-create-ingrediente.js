"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("ingrediente", {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      nome_principal: {
        type: Sequelize.STRING(150),
        allowNull: false,
      },
      estado: {
        type: Sequelize.ENUM("cru", "cozido", "seco", "frito"),
        allowNull: false,
        defaultValue: "cru",
      },
      carbo_100g: {
        type: Sequelize.DECIMAL(5, 2),
        allowNull: false,
      },
      fibra_100g: {
        type: Sequelize.DECIMAL(5, 2),
        allowNull: false,
        defaultValue: 0,
      },
      indice_glicemico: {
        type: Sequelize.SMALLINT.UNSIGNED,
        allowNull: true,
      },
      origem_angola: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      status: {
        type: Sequelize.ENUM("pendente", "aprovado", "rejeitado"),
        allowNull: false,
        defaultValue: "pendente",
      },
      categoria_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: "categoria_ingrediente", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "RESTRICT",
      },
      fonte_dados_id: {
        type: Sequelize.UUID,
        allowNull: true, // ingredientes propostos por utilizadores podem não ter fonte
        references: { model: "fonte_dados", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "RESTRICT",
      },
      proposto_por: {
        type: Sequelize.UUID,
        allowNull: true, // ingredientes importados não têm proponente
        references: { model: "usuario", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
      },
      revisado_por: {
        type: Sequelize.UUID,
        allowNull: true, // preenchido ao aprovar ou rejeitar
        references: { model: "usuario", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
      },
    });

    await queryInterface.addIndex("ingrediente", ["nome_principal"], {
      name: "idx_ingrediente_nome_principal",
    });
    await queryInterface.addIndex("ingrediente", ["status"], {
      name: "idx_ingrediente_status",
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("ingrediente");
  },
};
