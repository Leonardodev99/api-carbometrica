"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("ingrediente_sinonimo", {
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
      nome: {
        type: Sequelize.STRING(150),
        allowNull: false,
      },
      idioma: {
        type: Sequelize.STRING(30),
        allowNull: false,
        defaultValue: "pt",
      },
    });

    // o mesmo sinónimo não se repete no mesmo ingrediente e idioma
    await queryInterface.addConstraint("ingrediente_sinonimo", {
      fields: ["ingrediente_id", "nome", "idioma"],
      type: "unique",
      name: "uq_sinonimo_ingrediente_nome_idioma",
    });

    // acelera a pesquisa por nome
    await queryInterface.addIndex("ingrediente_sinonimo", ["nome"], {
      name: "idx_sinonimo_nome",
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("ingrediente_sinonimo");
  },
};
