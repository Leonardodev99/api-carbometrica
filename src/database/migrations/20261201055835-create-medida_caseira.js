"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("medida_caseira", {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      ingrediente_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: "ingrediente", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
      },
      descricao: {
        type: Sequelize.STRING(100),
        allowNull: false,
      },
      gramas_equivalentes: {
        type: Sequelize.DECIMAL(7, 2),
        allowNull: false,
      },
    });

    // a mesma medida não se repete no mesmo ingrediente
    await queryInterface.addConstraint("medida_caseira", {
      fields: ["ingrediente_id", "descricao"],
      type: "unique",
      name: "uq_medida_ingrediente_descricao",
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("medida_caseira");
  },
};
