import "dotenv/config"; // primeiro: carrega o .env
import * as bd from "../database/index.js"; // inicializa a ligação e os models
import { limparSessoes, lerArgumentosSessoes } from "../services/LimpezaSessoesService.js";

// node src/scripts/limpar-sessoes.js [--simular]
// Para correr à mão ou a partir de um cron do sistema (em vez do temporizador do servidor).
const { simular, erros } = lerArgumentosSessoes(process.argv.slice(2));
if (erros.length > 0) {
  console.error(erros.join("\n"));
  console.error("Uso: node src/scripts/limpar-sessoes.js [--simular]");
  process.exit(1);
}

try {
  const r = await limparSessoes({ simular });
  console.log(
    simular
      ? `Simulação: ${r.expiradas} sessão(ões) expirada(s) e ${r.revogadas} revogada(s) há mais de 7 dias seriam apagadas.`
      : `${r.apagadas} sessão(ões) apagada(s): ${r.expiradas} expirada(s) e ${r.revogadas} revogada(s) há mais de 7 dias.`,
  );
  await bd.default?.close?.(); // fecha a ligação para o processo poder terminar
} catch (erro) {
  console.error("A limpeza falhou:", erro.message);
  process.exit(1);
}
