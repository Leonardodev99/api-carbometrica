// Servidor SÓ para o teste de carga: a mesma app, ligada à base "<DATABASE>_carga", sem limites de
// pedidos, e com uma porta de métricas (127.0.0.1) que o carga.js consulta antes e depois de cada
// cenário: uso do pool de ligações, atraso do event loop, CPU e memória.
//   node loadtest/servidor.js        (porta CARGA_PORTA, por omissão 3100; métricas = porta + 1)
import http from "node:http";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { aplicarAmbiente, PORTA, PORTA_METRICAS, nomeBase } from "./lib/ambiente.js";

aplicarAmbiente();
const { default: app } = await import("../app.js");
const { default: conexao } = await import("../src/database/index.js");

const atrasoLoop = monitorEventLoopDelay({ resolution: 10 });
atrasoLoop.enable();

let inicioJanela = process.hrtime.bigint();
let cpuInicio = process.cpuUsage();
let amostras = 0;
let maxEmUso = 0;
let maxEspera = 0;
let amostrasComEspera = 0;

function reiniciar() {
  atrasoLoop.reset();
  inicioJanela = process.hrtime.bigint();
  cpuInicio = process.cpuUsage();
  amostras = maxEmUso = maxEspera = amostrasComEspera = 0;
}

const pool = () => conexao.connectionManager?.pool;

// o pool é amostrado a cada 100 ms para apanhar os picos
setInterval(() => {
  const p = pool();
  if (!p) return;
  amostras++;
  maxEmUso = Math.max(maxEmUso, p.using ?? 0);
  const espera = p.waiting ?? 0;
  maxEspera = Math.max(maxEspera, espera);
  if (espera > 0) amostrasComEspera++;
}, 100).unref();

function metricas() {
  const decorridoMs = Number(process.hrtime.bigint() - inicioJanela) / 1e6;
  const cpu = process.cpuUsage(cpuInicio);
  const ms = (ns) => Math.round((ns / 1e6) * 10) / 10;
  const p = pool();
  return {
    janela_ms: Math.round(decorridoMs),
    pool: {
      maximo: p?.maxSize ?? null,
      max_em_uso: maxEmUso,
      max_a_espera: maxEspera,
      percentagem_do_tempo_com_espera: amostras
        ? Math.round((amostrasComEspera / amostras) * 100)
        : 0,
    },
    event_loop_ms: {
      p50: ms(atrasoLoop.percentile(50)),
      p99: ms(atrasoLoop.percentile(99)),
      max: ms(atrasoLoop.max),
    },
    // 100 = um núcleo inteiro ocupado; o Node corre o JavaScript num só núcleo
    cpu_percentagem: Math.round(((cpu.user + cpu.system) / 1000 / decorridoMs) * 100),
    memoria_rss_mb: Math.round(process.memoryUsage().rss / 1048576),
  };
}

const servidorMetricas = http.createServer((req, res) => {
  if (req.method === "POST" && req.url === "/reset") {
    reiniciar();
    res.writeHead(204).end();
  } else if (req.method === "GET" && req.url === "/metricas") {
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(metricas()));
  } else {
    res.writeHead(404).end();
  }
});
servidorMetricas.listen(PORTA_METRICAS, "127.0.0.1");

const servidor = app.listen(PORTA, () => {
  console.log(
    `[carga] app em http://localhost:${PORTA}  (base "${nomeBase}", pool max = ${pool()?.maxSize ?? "n/d"})`,
  );
  console.log(
    `[carga] métricas em http://127.0.0.1:${PORTA_METRICAS}/metricas  — Ctrl+C para parar`,
  );
});

async function parar() {
  servidor.close();
  servidorMetricas.close();
  await conexao.close().catch(() => {});
  process.exit(0);
}
process.on("SIGINT", parar);
process.on("SIGTERM", parar);
