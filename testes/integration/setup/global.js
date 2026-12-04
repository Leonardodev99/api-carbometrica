import { Sequelize } from "sequelize";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PASTA_MIGRACOES = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "src",
  "database",
  "migrations",
);

// Migrações em CommonJS (.cjs, ou .js com module.exports): avalia-as aqui, sejam
// quais forem as regras de módulos do projeto.
function carregarMigracao(ficheiro) {
  const caminho = join(PASTA_MIGRACOES, ficheiro);
  const modulo = { exports: {} };
  const exigir = createRequire(caminho);
  new Function("module", "exports", "require", readFileSync(caminho, "utf8"))(
    modulo,
    modulo.exports,
    exigir,
  );
  return modulo.exports;
}

// Prepara a base de dados de testes (corre uma vez, antes de todos os ficheiros):
//   1. recria a base "<nome>_test" (ou, sem permissão de CREATE, limpa as tabelas)
//   2. aplica TODAS as migrações reais, por ordem
export default async function preparar() {
  const { default: config } = await import("../../../src/config/database.js");
  const nome = process.env.DATABASE;

  if (!nome?.endsWith("_test")) {
    throw new Error(`Recusado: "${nome}" não é uma base de testes (tem de terminar em "_test")`);
  }

  const semBase = new Sequelize({ ...config, database: undefined, logging: false });
  let recriada = false;
  try {
    await semBase.query(`DROP DATABASE IF EXISTS \`${nome}\``);
    await semBase.query(
      `CREATE DATABASE \`${nome}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
    recriada = true;
  } catch (erro) {
    console.warn(
      `[testes] Não consegui recriar a base "${nome}" (${erro.message}). ` +
        "Vou limpar as tabelas da base que já existe.",
    );
  } finally {
    await semBase.close();
  }

  const ligacao = new Sequelize({ ...config, database: nome, logging: false });
  try {
    if (!recriada) {
      // tudo numa transação para as duas instruções usarem a mesma ligação
      await ligacao.transaction(async (transaction) => {
        await ligacao.query("SET FOREIGN_KEY_CHECKS = 0", { transaction });
        const [tabelas] = await ligacao.query("SHOW TABLES", { transaction });
        for (const linha of tabelas) {
          await ligacao.query(`DROP TABLE IF EXISTS \`${Object.values(linha)[0]}\``, {
            transaction,
          });
        }
        await ligacao.query("SET FOREIGN_KEY_CHECKS = 1", { transaction });
      });
    }

    const qi = ligacao.getQueryInterface();
    const ficheiros = readdirSync(PASTA_MIGRACOES)
      .filter((f) => /\.(c?js)$/.test(f))
      .sort();

    for (const ficheiro of ficheiros) {
      try {
        await carregarMigracao(ficheiro).up(qi, Sequelize);
      } catch (erro) {
        // eslint-disable-next-line preserve-caught-error
        throw new Error(`Migração ${ficheiro} falhou: ${erro.message}`);
      }
    }
    console.log(`[testes] base "${nome}" pronta (${ficheiros.length} migrações aplicadas)`);
  } finally {
    await ligacao.close();
  }
}
