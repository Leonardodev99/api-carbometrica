// Teste de carga (autocannon) contra o servidor de carga (node loadtest/servidor.js).
//   node loadtest/carga.js [--duracao=15] [--conexoes=50] [--cenario=nome[,nome]] [--p99=500]
//                          [--url=http://localhost:3100] [--aquecimento=3]
// Cenários: base, catalogo, receitas, consumos, escrita, misto, login, interferencia
import autocannon from "autocannon";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { FICHEIRO_USUARIOS, PASTA_RESULTADOS, PORTA, PORTA_METRICAS } from "./lib/ambiente.js";

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? true];
  }),
);
const inteiro = (nome, padrao) => {
  const n = parseInt(args[nome], 10);
  return Number.isInteger(n) && n > 0 ? n : padrao;
};

const URL_BASE = (args.url ?? `http://localhost:${PORTA}`).replace(/\/$/, "");
const URL_METRICAS = `http://127.0.0.1:${PORTA_METRICAS}`;
const DURACAO = inteiro("duracao", 15);
const CONEXOES = inteiro("conexoes", 50);
const AQUECIMENTO = inteiro("aquecimento", 3);
const LIMITE_P99_MS = inteiro("p99", 500);

if (!existsSync(FICHEIRO_USUARIOS)) {
  console.error("Falta loadtest/dados/usuarios.json. Corre primeiro: npm run carga:preparar");
  process.exit(2);
}
const dados = JSON.parse(readFileSync(FICHEIRO_USUARIOS, "utf8"));

// ---------- 1) login de todos os utilizadores (fora da medição) ----------
async function iniciarSessoes() {
  const tokens = [];
  const fila = [...dados.emails];
  async function trabalhador() {
    while (fila.length) {
      const email = fila.pop();
      const r = await fetch(`${URL_BASE}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, senha: dados.senha }),
      });
      if (!r.ok) throw new Error(`Login de ${email} falhou (${r.status}): ${await r.text()}`);
      tokens.push((await r.json()).token);
    }
  }
  await Promise.all(Array.from({ length: 4 }, trabalhador)); // poucos de cada vez: o bcrypt gasta CPU
  return tokens;
}

// ---------- 2) cenários ----------
const hoje = new Date(Date.now() + 3_600_000).toISOString().slice(0, 10); // dia em Luanda (UTC+1)
const antes = new Date(Date.now() + 3_600_000 - 7 * 86_400_000).toISOString().slice(0, 10);
const escolher = (lista) => lista[Math.floor(Math.random() * lista.length)];
const JSON_H = { "content-type": "application/json" };

// cada ligação do autocannon fica com o token de um utilizador (escolhido ao acaso)
const comToken = (tokens, req) => ({
  ...req,
  setupRequest: (pedido, contexto) => {
    contexto.token ??= escolher(tokens);
    pedido.headers = { ...pedido.headers, authorization: `Bearer ${contexto.token}` };
    return pedido;
  },
});

const get = (tokens, path) => comToken(tokens, { method: "GET", path });
const getReceitaPublica = (tokens) => ({
  method: "GET",
  path: "/receitas/x",
  setupRequest: (pedido, contexto) => {
    contexto.token ??= escolher(tokens);
    pedido.path = `/receitas/${escolher(dados.receitas_publicas)}`;
    pedido.headers = { ...pedido.headers, authorization: `Bearer ${contexto.token}` };
    return pedido;
  },
});
const postConsumo = (tokens) => ({
  method: "POST",
  path: "/consumos",
  headers: JSON_H,
  setupRequest: (pedido, contexto) => {
    contexto.token ??= escolher(tokens);
    pedido.headers = { ...pedido.headers, authorization: `Bearer ${contexto.token}` };
    pedido.body = JSON.stringify({
      refeicao: escolher(["almoco", "jantar", "lanche"]),
      carbo_consumido_g: 10 + Math.floor(Math.random() * 60),
    });
    return pedido;
  },
});

const CENARIOS = {
  // só autenticação + 1 consulta à base: mede o custo fixo de cada pedido autenticado
  base: {
    descricao: "GET /auth/me (custo fixo de autenticação)",
    pedidos: (t) => [get(t, "/auth/me")],
  },
  catalogo: {
    descricao: "listas de catálogo e pesquisa de ingredientes",
    pedidos: (t) => [
      get(t, "/categorias"),
      get(t, "/fontes-dados"),
      get(t, "/ingredientes?limit=50"),
      get(t, "/ingredientes?q=arroz"),
    ],
  },
  receitas: {
    descricao: "listar, pesquisar e abrir receitas",
    pedidos: (t) => [
      get(t, "/receitas"),
      get(t, "/receitas?q=carga&limit=20"),
      getReceitaPublica(t),
    ],
  },
  consumos: {
    descricao: "consumos do dia, resumo e resumo do período",
    pedidos: (t) => [
      get(t, `/consumos?data=${hoje}`),
      get(t, `/consumos/resumo?data=${hoje}`),
      get(t, `/consumos/resumo-periodo?de=${antes}&ate=${hoje}`),
    ],
  },
  escrita: { descricao: "registar consumos (POST /consumos)", pedidos: (t) => [postConsumo(t)] },
  misto: {
    descricao: "uso típico: 80% leitura, 20% registar consumos",
    pedidos: (t) => [
      get(t, `/consumos/resumo?data=${hoje}`),
      get(t, `/consumos?data=${hoje}`),
      get(t, "/receitas"),
      get(t, "/ingredientes?limit=50"),
      postConsumo(t),
    ],
  },
  // CPU: o bcrypt é lento de propósito; mede quantos logins por segundo o servidor aguenta.
  login: {
    descricao: "POST /auth/login (bcrypt, informativo: não entra nos limites)",
    informativo: true,
    conexoes: Math.min(CONEXOES, 10),
    pedidos: () => [
      {
        method: "POST",
        path: "/auth/login",
        headers: JSON_H,
        setupRequest: (pedido) => {
          pedido.body = JSON.stringify({ email: escolher(dados.emails), senha: dados.senha });
          return pedido;
        },
      },
    ],
  },
  // leituras normais ENQUANTO outros utilizadores fazem login: mostra se o bcrypt atrasa toda a gente
  interferencia: {
    descricao: "uso misto com 3 utilizadores a fazer login ao mesmo tempo (informativo)",
    informativo: true,
    paralelo: "login",
    conexoesParalelo: 3,
    pedidos: (t) => CENARIOS.misto.pedidos(t),
  },
};

// ---------- 3) execução ----------
const metricasServidor = async (acao) => {
  try {
    const r = await fetch(`${URL_METRICAS}/${acao}`, { method: acao === "reset" ? "POST" : "GET" });
    return acao === "metricas" ? await r.json() : null;
  } catch {
    return null; // servidor sem porta de métricas (por exemplo, remoto)
  }
};

function correr(pedidos, { duracao, conexoes }) {
  return new Promise((resolver, rejeitar) => {
    autocannon(
      { url: URL_BASE, connections: conexoes, duration: duracao, requests: pedidos, timeout: 30 },
      (erro, r) => (erro ? rejeitar(erro) : resolver(r)),
    );
  });
}

function resumir(nome, cenario, r, servidor, conexoes) {
  const naoDois = r.non2xx;
  const falhas = r.errors + r.timeouts + naoDois;
  const motivos = [];
  if (!cenario.informativo) {
    if (falhas > 0)
      motivos.push(
        `${falhas} pedidos falhados (erros ${r.errors}, timeouts ${r.timeouts}, não-2xx ${naoDois})`,
      );
    if (r.latency.p99 > LIMITE_P99_MS)
      motivos.push(`p99 ${r.latency.p99} ms > ${LIMITE_P99_MS} ms`);
  }
  return {
    cenario: nome,
    descricao: cenario.descricao,
    conexoes,
    duracao_s: r.duration,
    pedidos_total: r.requests.total,
    pedidos_por_segundo: Math.round(r.requests.average),
    latencia_ms: {
      p50: r.latency.p50,
      p90: r.latency.p90,
      p97_5: r.latency.p97_5,
      p99: r.latency.p99,
      max: r.latency.max,
    },
    respostas_2xx: r["2xx"],
    nao_2xx: naoDois,
    erros: r.errors,
    timeouts: r.timeouts,
    codigos: r.statusCodeStats ?? {},
    servidor,
    passou: motivos.length === 0,
    motivos,
  };
}

async function main() {
  // o servidor está a correr?
  try {
    await fetch(`${URL_BASE}/auth/me`);
  } catch {
    console.error(`Não consegui ligar a ${URL_BASE}. Arranca primeiro: npm run carga:servidor`);
    process.exit(2);
  }

  const escolhidos =
    args.cenario && args.cenario !== true ? String(args.cenario).split(",") : Object.keys(CENARIOS);
  for (const nome of escolhidos) {
    if (!CENARIOS[nome]) {
      console.error(
        `Cenário desconhecido: "${nome}". Disponíveis: ${Object.keys(CENARIOS).join(", ")}`,
      );
      process.exit(2);
    }
  }

  console.log(`A iniciar sessão de ${dados.emails.length} utilizadores...`);
  const tokens = await iniciarSessoes();

  if (AQUECIMENTO > 0) {
    console.log(`Aquecimento (${AQUECIMENTO} s)...`);
    await correr(CENARIOS.misto.pedidos(tokens), {
      duracao: AQUECIMENTO,
      conexoes: Math.min(CONEXOES, 20),
    });
  }

  const resultados = [];
  for (const nome of escolhidos) {
    const cenario = CENARIOS[nome];
    const conexoes = cenario.conexoes ?? CONEXOES;
    console.log(`\n▶ ${nome} — ${cenario.descricao} (${conexoes} ligações, ${DURACAO} s)`);
    await metricasServidor("reset");
    const emParalelo = cenario.paralelo
      ? correr(CENARIOS[cenario.paralelo].pedidos(tokens), {
          duracao: DURACAO,
          conexoes: cenario.conexoesParalelo,
        })
      : null;
    const r = await correr(cenario.pedidos(tokens), { duracao: DURACAO, conexoes });
    await emParalelo;
    const servidor = await metricasServidor("metricas");
    const resumo = resumir(nome, cenario, r, servidor, conexoes);
    resultados.push(resumo);

    const l = resumo.latencia_ms;
    console.log(
      `  ${resumo.pedidos_por_segundo} pedidos/s | latência p50 ${l.p50} · p97.5 ${l.p97_5} · p99 ${l.p99} · máx ${l.max} ms | ` +
        `2xx ${resumo.respostas_2xx} · não-2xx ${resumo.nao_2xx} · erros ${resumo.erros} · timeouts ${resumo.timeouts}`,
    );
    if (servidor) {
      console.log(
        `  servidor: pool ${servidor.pool.max_em_uso}/${servidor.pool.maximo ?? "?"} em uso (espera máx ${servidor.pool.max_a_espera}, ` +
          `${servidor.pool.percentagem_do_tempo_com_espera}% do tempo com espera) | event loop p99 ${servidor.event_loop_ms.p99} ms | ` +
          `CPU ${servidor.cpu_percentagem}% | ${servidor.memoria_rss_mb} MB`,
      );
    }
    if (!resumo.passou) console.log(`  ✗ ${resumo.motivos.join("; ")}`);
    else console.log(cenario.informativo ? "  (informativo)" : "  ✓ dentro dos limites");
  }

  mkdirSync(PASTA_RESULTADOS, { recursive: true });
  const ficheiro = `${PASTA_RESULTADOS}/carga-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  writeFileSync(
    ficheiro,
    JSON.stringify(
      {
        quando: new Date().toISOString(),
        url: URL_BASE,
        duracao_s: DURACAO,
        conexoes: CONEXOES,
        limite_p99_ms: LIMITE_P99_MS,
        resultados,
      },
      null,
      2,
    ),
  );
  console.log(`\nResultados guardados em ${ficheiro}`);

  const falhou = resultados.filter((r) => !r.passou);
  console.log(
    falhou.length
      ? `\n✗ ${falhou.length} cenário(s) fora dos limites: ${falhou.map((r) => r.cenario).join(", ")}`
      : "\n✓ Todos os cenários dentro dos limites.",
  );
  process.exit(falhou.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(2);
});
