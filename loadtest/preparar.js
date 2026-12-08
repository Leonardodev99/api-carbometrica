// Prepara a base "<DATABASE>_carga": recria-a, aplica as migrações reais e enche-a de dados.
//   node loadtest/preparar.js [--usuarios=50] [--ingredientes=2000] [--receitas=300] [--consumos=60]
import { readdirSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { Sequelize } from "sequelize";
import { aplicarAmbiente, nomeBase, FICHEIRO_USUARIOS } from "./lib/ambiente.js";

aplicarAmbiente();

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? true];
  }),
);
const num = (nome, padrao) => {
  const n = parseInt(args[nome], 10);
  return Number.isInteger(n) && n > 0 ? n : padrao;
};
const N_USUARIOS = num("usuarios", 50);
const N_INGREDIENTES = num("ingredientes", 2000);
const N_RECEITAS = num("receitas", 300);
const N_CONSUMOS = num("consumos", 60);

const { default: config } = await import("../src/config/database.js");
const raiz = new URL("..", import.meta.url).pathname;
const PASTA_MIGRACOES = join(raiz, "src", "database", "migrations");

// 1) recria a base
const semBase = new Sequelize({ ...config, database: undefined, logging: false });
try {
  await semBase.query(`DROP DATABASE IF EXISTS \`${nomeBase}\``);
  await semBase.query(
    `CREATE DATABASE \`${nomeBase}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
  );
} finally {
  await semBase.close();
}

// 2) migrações reais
const ligacao = new Sequelize({ ...config, database: nomeBase, logging: false });
const ficheiros = readdirSync(PASTA_MIGRACOES)
  .filter((f) => /\.c?js$/.test(f))
  .sort();
for (const f of ficheiros) {
  const caminho = join(PASTA_MIGRACOES, f);
  const modulo = { exports: {} };
  new Function("module", "exports", "require", readFileSync(caminho, "utf8"))(
    modulo,
    modulo.exports,
    createRequire(caminho),
  );
  await modulo.exports.up(ligacao.getQueryInterface(), Sequelize);
}
await ligacao.close();
console.log(`Base "${nomeBase}" criada (${ficheiros.length} migrações).`);

// 3) dados (pelos models, depois de o ambiente estar definido)
const { default: conexao } = await import("../src/database/index.js");
const { semear } = await import("./lib/semear.js");
const dados = await semear(conexao, { N_USUARIOS, N_INGREDIENTES, N_RECEITAS, N_CONSUMOS });

mkdirSync(dirname(FICHEIRO_USUARIOS), { recursive: true });
writeFileSync(FICHEIRO_USUARIOS, JSON.stringify(dados));
await conexao.close();
console.log(
  "Pronto. Próximo passo: npm run carga:servidor (num terminal) e npm run carga (noutro).",
);
