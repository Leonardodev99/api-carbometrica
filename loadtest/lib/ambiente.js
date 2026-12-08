import "dotenv/config";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// Configuração partilhada pelos três programas do teste de carga.
// O teste NUNCA toca na base de desenvolvimento: usa "<DATABASE>_carga" (ou CARGA_DATABASE).

export const PASTA = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const FICHEIRO_USUARIOS = resolve(PASTA, "dados", "usuarios.json");
export const PASTA_RESULTADOS = resolve(PASTA, "resultados");

export const SENHA = "senhaCarga123";
export const DOMINIO = "carga.carbometrica.test";

export const PORTA = parseInt(process.env.CARGA_PORTA, 10) || 3100;
export const PORTA_METRICAS = PORTA + 1;

export const nomeBase =
  process.env.CARGA_DATABASE ?? `${process.env.DATABASE || "carbometrica"}_carga`;

// Deve ser chamado ANTES de importar qualquer ficheiro de src/
export function aplicarAmbiente() {
  if (!nomeBase.endsWith("_carga")) {
    throw new Error(`A base do teste de carga tem de terminar em "_carga" (recebi "${nomeBase}").`);
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("Recusado: NODE_ENV=production.");
  }
  process.env.DATABASE = nomeBase;
  process.env.RATE_LIMIT_DISABLED = "true"; // senão os limites de pedidos falseiam os resultados
  process.env.LIMPEZA_DESLIGADA = "true"; // sem tarefas periódicas a meio da medição
  process.env.TOKEN_SECRET ||= "segredo-de-carga-com-tamanho-suficiente";
  process.env.MAIL_FROM ||= "CarboMétrica <nao-responder@exemplo.com>";
}
