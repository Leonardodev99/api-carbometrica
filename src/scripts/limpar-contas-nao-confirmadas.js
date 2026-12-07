import "dotenv/config"; // primeiro: carrega o .env
import * as bd from "../database/index.js"; // inicializa a ligação e os models
import { limparContasNaoConfirmadas, lerArgumentos } from "../services/LimpezaContasService.js";

// node src/scripts/limpar-contas-nao-confirmadas.js [--dias=7] [--simular]
// Para correr à mão ou a partir de um cron do sistema (em vez do temporizador do servidor).
const { dias, simular, erros } = lerArgumentos(process.argv.slice(2), process.env);
if (erros.length > 0) {
  console.error(erros.join("\n"));
  console.error("Uso: node src/scripts/limpar-contas-nao-confirmadas.js [--dias=7] [--simular]");
  process.exit(1);
}

try {
  const r = await limparContasNaoConfirmadas({ dias, simular });
  console.log(
    simular
      ? `Simulação: ${r.encontradas} conta(s) nunca confirmada(s) com mais de ${r.dias} dias seriam apagadas.`
      : `${r.apagadas} conta(s) nunca confirmada(s) com mais de ${r.dias} dias apagada(s).`,
  );
  await bd.default?.close?.(); // fecha a ligação para o processo poder terminar
} catch (erro) {
  console.error("A limpeza falhou:", erro.message);
  process.exit(1);
}
