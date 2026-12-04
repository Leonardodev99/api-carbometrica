import "dotenv/config";
import { defineConfig } from "vitest/config";

// Base de dados SÓ para testes: nunca a de desenvolvimento.
//   TEST_DATABASE no .env manda; senão usa "<DATABASE>_test".
const nomeBase = process.env.TEST_DATABASE ?? `${process.env.DATABASE || "carbometrica"}_test`;

if (!nomeBase.endsWith("_test")) {
  throw new Error(
    `A base de dados de testes tem de terminar em "_test" (recebi "${nomeBase}"). ` +
      "Isto impede que os testes apaguem dados reais.",
  );
}

// o globalSetup corre neste processo; os testes herdam as mesmas variáveis
process.env.DATABASE = nomeBase;

const ambiente = {
  DATABASE: nomeBase,
  TOKEN_SECRET: "segredo-de-teste-com-tamanho-suficiente",
  TOKEN_EXPIRATION: "1h",
  RATE_LIMIT_DISABLED: "true",
  MAIL_FROM: "CarboMétrica <nao-responder@exemplo.com>",
  TRUST_PROXY: "0",
};

Object.assign(process.env, ambiente);

export default defineConfig({
  test: {
    include: ["testes/integration/**/*.test.js"],
    globalSetup: ["testes/integration/setup/global.js"],
    env: ambiente,
    // todos os ficheiros usam a mesma base de dados: um de cada vez
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
