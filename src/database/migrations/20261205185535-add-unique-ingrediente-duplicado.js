"use strict";

const INDICE = "uq_ingrediente_duplicado";

/**
 * Impede ingredientes duplicados: mesmo nome, mesmo estado e mesma fonte de dados.
 *
 * Um índice único normal (nome, estado, fonte) não chegava:
 *  - o MySQL aceita vários NULL, e os ingredientes propostos por usuários não têm fonte;
 *  - um ingrediente REJEITADO não deve impedir que alguém volte a propô-lo corrigido.
 * Por isso o índice é sobre uma coluna calculada "chave_duplicado":
 *  - "sem fonte" conta como uma fonte própria (COALESCE);
 *  - ingredientes rejeitados ficam com a chave NULL (e por isso fora da regra);
 *  - a comparação ignora maiúsculas e acentos (utf8mb4_unicode_ci): "Feijão" = "feijao".
 */
module.exports = {
  async up(queryInterface) {
    const sequelize = queryInterface.sequelize;

    // [[SQL_COLUNA]] (a linha seguinte é substituída em ambientes de teste sem MySQL)
    await sequelize.query(
      "ALTER TABLE ingrediente ADD COLUMN chave_duplicado VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci GENERATED ALWAYS AS (CASE WHEN status = 'rejeitado' THEN NULL ELSE CONCAT(TRIM(nome_principal) COLLATE utf8mb4_unicode_ci, '|', CAST(estado AS CHAR CHARACTER SET utf8mb4) COLLATE utf8mb4_unicode_ci, '|', COALESCE(fonte_dados_id, '') COLLATE utf8mb4_unicode_ci) END) VIRTUAL",
    );

    // Se já existirem duplicados, não se apaga nada automaticamente: pára e diz quais são.
    const [duplicados] = await sequelize.query(
      `SELECT MIN(nome_principal) AS nome, MIN(estado) AS estado, COUNT(*) AS total
         FROM ingrediente
        WHERE chave_duplicado IS NOT NULL
        GROUP BY chave_duplicado
       HAVING COUNT(*) > 1`,
    );
    if (duplicados.length > 0) {
      await queryInterface.removeColumn("ingrediente", "chave_duplicado");
      const lista = duplicados
        .map((d) => `  - ${d.nome} (${d.estado}): ${d.total} registos`)
        .join("\n");
      throw new Error(
        "Há ingredientes duplicados (mesmo nome, estado e fonte). Junte ou apague-os e volte a correr a migração:\n" +
          lista,
      );
    }

    await queryInterface.addIndex("ingrediente", ["chave_duplicado"], {
      name: INDICE,
      unique: true,
    });
  },

  async down(queryInterface) {
    await queryInterface.removeIndex("ingrediente", INDICE);
    await queryInterface.removeColumn("ingrediente", "chave_duplicado");
  },
};
