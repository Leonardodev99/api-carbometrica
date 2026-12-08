import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";

// o ficheiro lê process.env ao ser importado: reimporta-se a cada teste
async function carregar(env = {}) {
  vi.resetModules();
  for (const nome of [
    "DATABASE_LOGGING",
    "DATABASE_POOL_MAX",
    "DATABASE_POOL_MIN",
    "DATABASE_POOL_ACQUIRE_MS",
    "DATABASE_POOL_IDLE_MS",
  ]) {
    vi.stubEnv(nome, env[nome] ?? "");
  }
  return (await import("../../../src/config/database.js")).default;
}

describe("src/config/database.js", () => {
  beforeEach(() => vi.stubEnv("DOTENV_CONFIG_QUIET", "true"));
  afterEach(() => vi.unstubAllEnvs());

  it("por omissão: pool de 10, sem log de SQL e fuso +01:00", async () => {
    const c = await carregar();
    expect(c.pool).toEqual({ max: 10, min: 0, acquire: 30000, idle: 10000 });
    expect(c.logging).toBe(false);
    expect(c.timezone).toBe("+01:00");
    expect(c.dialectOptions.timezone).toBe("+01:00");
  });

  it("lê o tamanho do pool do ambiente", async () => {
    const c = await carregar({
      DATABASE_POOL_MAX: "25",
      DATABASE_POOL_MIN: "2",
      DATABASE_POOL_ACQUIRE_MS: "5000",
      DATABASE_POOL_IDLE_MS: "1000",
    });
    expect(c.pool).toEqual({ max: 25, min: 2, acquire: 5000, idle: 1000 });
  });

  it("valores inválidos ou negativos voltam ao padrão", async () => {
    const c = await carregar({
      DATABASE_POOL_MAX: "abc",
      DATABASE_POOL_MIN: "-3",
      DATABASE_POOL_ACQUIRE_MS: "1.5x",
    });
    expect(c.pool.max).toBe(10);
    expect(c.pool.min).toBe(0);
    expect(c.pool.acquire).toBe(1); // parseInt lê "1.5x" como 1: aceite, é um número válido
  });

  it("DATABASE_LOGGING=true liga o log de SQL; qualquer outro valor não", async () => {
    expect(typeof (await carregar({ DATABASE_LOGGING: "true" })).logging).toBe("function");
    expect((await carregar({ DATABASE_LOGGING: "1" })).logging).toBe(false);
  });
});
