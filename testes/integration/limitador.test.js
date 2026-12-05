import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { criarReq, criarRes } from "../helpers/http.js";

// Cada teste importa o módulo de novo, para os contadores (em memória) começarem a zero.
async function carregar() {
  vi.resetModules();
  return import("../../../src/middlewares/limitador.js");
}

// res falso com o que o express-rate-limit usa
function resComCabecalhos() {
  const res = criarRes();
  res.headers = {};
  res.setHeader = vi.fn((k, v) => {
    res.headers[k.toLowerCase()] = v;
    return res;
  });
  res.getHeader = vi.fn((k) => res.headers[k.toLowerCase()]);
  res.append = vi.fn(() => res);
  return res;
}

// chama o middleware e diz se deixou passar (next) ou bloqueou
async function pedir(middleware, ip = "1.2.3.4") {
  const req = criarReq({ ip, method: "POST", body: {}, app: { get: () => false } });
  const res = resComCabecalhos();
  const next = vi.fn();
  await middleware(req, res, next);
  return { passou: next.mock.calls.length > 0, res };
}

beforeEach(() => vi.stubEnv("RATE_LIMIT_DISABLED", "false"));
afterEach(() => vi.unstubAllEnvs());

describe("limiteRegisto", () => {
  it("deixa passar 10 pedidos e bloqueia o 11.º com 429", async () => {
    const { limiteRegisto } = await carregar();
    for (let i = 0; i < 10; i++) {
      expect((await pedir(limiteRegisto)).passou).toBe(true);
    }
    const { passou, res } = await pedir(limiteRegisto);
    expect(passou).toBe(false);
    expect(res.statusCode).toBe(429);
    expect(res.corpo.erro).toMatch(/Demasiados pedidos/);
    expect(res.corpo.tentar_novamente_em_s).toBeGreaterThan(0);
  });

  it("o contador é por IP: outro IP não é afetado", async () => {
    const { limiteRegisto } = await carregar();
    for (let i = 0; i < 11; i++) await pedir(limiteRegisto, "1.1.1.1");
    expect((await pedir(limiteRegisto, "1.1.1.1")).passou).toBe(false);
    expect((await pedir(limiteRegisto, "2.2.2.2")).passou).toBe(true);
  });

  it("conta todos os pedidos, mesmo os que falham", async () => {
    const { limiteRegisto } = await carregar();
    for (let i = 0; i < 10; i++) {
      const req = criarReq({ ip: "3.3.3.3", method: "POST", body: {}, app: { get: () => false } });
      const res = resComCabecalhos();
      res.statusCode = 400; // pedido inválido
      await limiteRegisto(req, res, vi.fn());
    }
    expect((await pedir(limiteRegisto, "3.3.3.3")).passou).toBe(false);
  });

  it("RATE_LIMIT_DISABLED=true desliga o limite", async () => {
    vi.stubEnv("RATE_LIMIT_DISABLED", "true");
    const { limiteRegisto } = await carregar();
    for (let i = 0; i < 25; i++) {
      expect((await pedir(limiteRegisto)).passou).toBe(true);
    }
  });
});
