"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("perfil_saude", {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      usuario_id: {
        type: Sequelize.UUID,
        allowNull: false,
        unique: true,
        // relação 1:1 com usuario
        references: { model: "usuario", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
      },
      tipo_diabetes: {
        type: Sequelize.ENUM("tipo_1", "tipo_2", "gestacional", "pre_diabetes"),
        allowNull: true,
      },
      meta_carbo_dia_g: {
        type: Sequelize.DECIMAL(6, 2),
        allowNull: true,
      },
      meta_carbo_refeicao_g: {
        type: Sequelize.DECIMAL(6, 2),
        allowNull: true,
      },
      peso_kg: {
        type: Sequelize.DECIMAL(5, 2),
        allowNull: true,
      },
      definido_por: {
        type: Sequelize.ENUM("proprio", "medico"),
        allowNull: false,
        defaultValue: "proprio",
      },
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("perfil_saude");
  },
};
