"use strict";

const { randomUUID } = require("node:crypto");

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    // Histórico dos vínculos: uma linha por acontecimento. Sobrevive ao vínculo (que é apagado
    // ao recusar, cancelar ou terminar), por isso vinculo_id NÃO é chave estrangeira.
    // Se um dos dois usuários for apagado, os acontecimentos que o envolvem desaparecem.
    await queryInterface.createTable("vinculo_evento", {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      vinculo_id: {
        type: Sequelize.UUID,
        allowNull: false, // agrupa os acontecimentos do mesmo vínculo
      },
      nutricionista_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: "usuario", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
      },
      paciente_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: "usuario", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
      },
      tipo: {
        type: Sequelize.ENUM("convite", "aceite", "recusado", "cancelado", "terminado"),
        allowNull: false,
      },
      // quem fez a ação (um dos dois)
      ator_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: "usuario", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
      },
      // com milissegundos (DATE(6)): convite, aceitação e fim podem acontecer no mesmo segundo
      // e a ordem do histórico tem de ser a certa. Sem DEFAULT: a aplicação preenche sempre.
      criado_em: {
        type: Sequelize.DATE(6),
        allowNull: false,
      },
    });

    await queryInterface.addIndex("vinculo_evento", ["nutricionista_id", "criado_em"], {
      name: "idx_vinculo_evento_nutricionista",
    });
    await queryInterface.addIndex("vinculo_evento", ["paciente_id", "criado_em"], {
      name: "idx_vinculo_evento_paciente",
    });
    await queryInterface.addIndex("vinculo_evento", ["vinculo_id"], {
      name: "idx_vinculo_evento_vinculo",
    });

    // Vínculos que já existiam: entram no histórico com o convite e, se estiverem ativos, a aceitação.
    const [vinculos] = await queryInterface.sequelize.query(
      "SELECT id, nutricionista_id, paciente_id, convidado_por, status, criado_em, aceito_em FROM vinculo",
    );
    const eventos = [];
    for (const v of vinculos) {
      eventos.push({
        id: randomUUID(),
        vinculo_id: v.id,
        nutricionista_id: v.nutricionista_id,
        paciente_id: v.paciente_id,
        tipo: "convite",
        ator_id: v.convidado_por,
        criado_em: v.criado_em,
      });
      if (v.status === "ativo") {
        eventos.push({
          id: randomUUID(),
          vinculo_id: v.id,
          nutricionista_id: v.nutricionista_id,
          paciente_id: v.paciente_id,
          tipo: "aceite",
          ator_id: v.convidado_por === v.nutricionista_id ? v.paciente_id : v.nutricionista_id,
          criado_em: v.aceito_em ?? v.criado_em,
        });
      }
    }
    if (eventos.length > 0) await queryInterface.bulkInsert("vinculo_evento", eventos);
  },

  async down(queryInterface) {
    await queryInterface.dropTable("vinculo_evento");
  },
};
