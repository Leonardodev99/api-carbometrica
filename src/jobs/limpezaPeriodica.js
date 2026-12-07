import { limparContasNaoConfirmadas, lerDias } from "../services/LimpezaContasService.js";
import { limparSessoes } from "../services/LimpezaSessoesService.js";

const HORA_MS = 60 * 60 * 1000;

// Limpeza periódica: contas nunca confirmadas e sessões (refresh tokens) expiradas ou revogadas.
// Cada tarefa corre à parte: se uma falhar, a outra corre na mesma. Chama-se UMA vez no arranque do servidor
// (no ficheiro que faz `listen`, nunca no app.js, que os testes também carregam):
//
//     import { iniciarLimpezaPeriodica } from "./src/jobs/limpezaPeriodica.js";
//     iniciarLimpezaPeriodica();
//
// Corre pouco depois de arrancar e depois de `intervaloHoras` em `intervaloHoras` (24 por omissão).
// Com várias instâncias do servidor cada uma corre o seu; não faz mal, apagar é idempotente.
//
// Variáveis de ambiente: LIMPEZA_DESLIGADA=true desliga; LIMPEZA_CONTAS_DIAS muda o prazo (7).
// Devolve `parar()`. O temporizador não impede o processo de terminar.
// `executar`, `executarSessoes` e `atrasoInicialMs` existem para os testes.
export function iniciarLimpezaPeriodica({
  intervaloHoras = 24,
  atrasoInicialMs = 60 * 1000,
  executar = limparContasNaoConfirmadas,
  executarSessoes = limparSessoes,
  env = process.env,
} = {}) {
  if (String(env.LIMPEZA_DESLIGADA).toLowerCase() === "true") return () => {};

  let emCurso = false;
  const correr = async () => {
    if (emCurso) return; // a anterior ainda não acabou
    emCurso = true;
    try {
      // só números no log: nunca emails nem nomes
      try {
        const r = await executar({ dias: lerDias(env.LIMPEZA_CONTAS_DIAS) });
        if (r.apagadas > 0)
          console.log(
            `Limpeza: ${r.apagadas} conta(s) nunca confirmada(s) apagada(s) (> ${r.dias} dias).`,
          );
      } catch (erro) {
        console.error("Limpeza de contas por confirmar falhou:", erro.message);
      }
      try {
        const r = await executarSessoes();
        if (r.apagadas > 0)
          console.log(
            `Limpeza: ${r.apagadas} sessão(ões) apagada(s) (${r.expiradas} expirada(s), ${r.revogadas} revogada(s)).`,
          );
      } catch (erro) {
        console.error("Limpeza de sessões falhou:", erro.message);
      }
    } finally {
      emCurso = false;
    }
  };

  const inicial = setTimeout(correr, atrasoInicialMs);
  const periodico = setInterval(correr, Math.max(intervaloHoras, 0.001) * HORA_MS);
  inicial.unref?.();
  periodico.unref?.();

  return () => {
    clearTimeout(inicial);
    clearInterval(periodico);
  };
}
