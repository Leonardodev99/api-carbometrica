import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import express from "express";
import { aplicarSeguranca, origensPermitidas } from "../../../src/middlewares/seguranca.js";

const ADMIN = "https://admin.carbometrica.com";

beforeEach(() => vi.spyOn(console, "warn").mockImplementation(() => {}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("origensPermitidas (CORS_ORIGINS)", () => {
  it("sem a variável, nenhuma origem é permitida", () => {
    vi.stubEnv("CORS_ORIGINS", "");
    expect(origensPermitidas().size).toBe(0);
  });

  it("lê uma lista separada por vírgulas e ignora espaços e itens vazios", () => {
    vi.stubEnv("CORS_ORIGINS", ` ${ADMIN} , http://localhost:5173,, `);
    expect([...origensPermitidas()]).toEqual([ADMIN, "http://localhost:5173"]);
  });

  it("normaliza: minúsculas, sem barra final e sem porta por omissão", () => {
    vi.stubEnv("CORS_ORIGINS", "HTTPS://Admin.CarboMetrica.com/,https://x.com:443,http://y.com:80");
    expect([...origensPermitidas()]).toEqual([ADMIN, "https://x.com", "http://y.com"]);
  });

  it.each([
    ["*"],
    ["admin.carbometrica.com"], // sem esquema
    ["https://admin.carbometrica.com/painel"], // com caminho
    ["https://admin.carbometrica.com?x=1"],
    ["ftp://admin.carbometrica.com"],
    ["https://user:pass@admin.carbometrica.com"],
  ])("recusa %j e avisa", (valor) => {
    vi.stubEnv("CORS_ORIGINS", `${valor},${ADMIN}`);
    expect([...origensPermitidas()]).toEqual([ADMIN]); // as válidas continuam a valer
    expect(console.warn).toHaveBeenCalled();
  });

  it("acompanha alterações da variável (não fica preso ao primeiro valor)", () => {
    vi.stubEnv("CORS_ORIGINS", ADMIN);
    expect(origensPermitidas().has(ADMIN)).toBe(true);
    vi.stubEnv("CORS_ORIGINS", "https://outro.com");
    expect(origensPermitidas().has(ADMIN)).toBe(false);
  });
});

// Mini-app só com a segurança aplicada, chamada por HTTP (sem base de dados).
describe("aplicarSeguranca (HTTP)", () => {
  let servidor, base;
  beforeAll(async () => {
    const app = express();
    aplicarSeguranca(app);
    app.get("/ping", (req, res) => res.json({ ok: true }));
    app.get("/images/a.png", (req, res) => res.type("png").send(Buffer.from("x")));
    app.use((req, res) => res.status(404).json({ erro: "nao" }));
    await new Promise((r) => (servidor = app.listen(0, r)));
    base = `http://localhost:${servidor.address().port}`;
  });
  afterAll(() => new Promise((r) => servidor.close(r)));

  const chamar = (caminho, { metodo = "GET", origem, headers = {} } = {}) =>
    fetch(base + caminho, {
      method: metodo,
      headers: { ...(origem && { Origin: origem }), ...headers },
    });

  describe("CORS", () => {
    beforeEach(() => vi.stubEnv("CORS_ORIGINS", `${ADMIN},http://localhost:5173`));

    it("origem autorizada: devolve o cabeçalho CORS com essa origem e Vary: Origin", async () => {
      const r = await chamar("/ping", { origem: ADMIN });
      expect(r.status).toBe(200);
      expect(r.headers.get("access-control-allow-origin")).toBe(ADMIN);
      expect(r.headers.get("vary")).toMatch(/Origin/i);
      expect(r.headers.get("access-control-allow-credentials")).toBeNull();
      expect(r.headers.get("access-control-expose-headers")).toMatch(/Retry-After/);
    });

    it("origem não autorizada: nenhum cabeçalho CORS (o browser bloqueia a leitura)", async () => {
      for (const origem of [
        "https://mau.com",
        "https://admin.carbometrica.com.mau.com",
        "http://admin.carbometrica.com",
        "null",
      ]) {
        const r = await chamar("/ping", { origem });
        expect(r.headers.get("access-control-allow-origin"), origem).toBeNull();
      }
    });

    it("sem Origin (app mobile, curl, Insomnia): funciona normalmente, sem cabeçalhos CORS", async () => {
      const r = await chamar("/ping");
      expect(r.status).toBe(200);
      expect(r.headers.get("access-control-allow-origin")).toBeNull();
    });

    it("nunca devolve '*'", async () => {
      const r = await chamar("/ping", { origem: ADMIN });
      expect(r.headers.get("access-control-allow-origin")).not.toBe("*");
    });

    it("preflight de origem autorizada: 204 com métodos, cabeçalhos e duração", async () => {
      const r = await chamar("/qualquer", {
        metodo: "OPTIONS",
        origem: ADMIN,
        headers: {
          "Access-Control-Request-Method": "PUT",
          "Access-Control-Request-Headers": "authorization,content-type",
        },
      });
      expect(r.status).toBe(204);
      expect(r.headers.get("access-control-allow-origin")).toBe(ADMIN);
      expect(r.headers.get("access-control-allow-methods")).toBe("GET,POST,PUT,DELETE");
      expect(r.headers.get("access-control-allow-headers")).toBe("Authorization,Content-Type");
      expect(r.headers.get("access-control-max-age")).toBe("600");
    });

    it("preflight de origem não autorizada: sem permissões", async () => {
      const r = await chamar("/qualquer", {
        metodo: "OPTIONS",
        origem: "https://mau.com",
        headers: { "Access-Control-Request-Method": "DELETE" },
      });
      expect(r.headers.get("access-control-allow-origin")).toBeNull();
      expect(r.headers.get("access-control-allow-methods")).toBeNull();
    });

    it("sem CORS_ORIGINS nenhuma origem é autorizada", async () => {
      vi.stubEnv("CORS_ORIGINS", "");
      const r = await chamar("/ping", { origem: ADMIN });
      expect(r.headers.get("access-control-allow-origin")).toBeNull();
    });

    it("as respostas de erro (404) também levam CORS", async () => {
      const r = await chamar("/nao-existe", { origem: ADMIN });
      expect(r.status).toBe(404);
      expect(r.headers.get("access-control-allow-origin")).toBe(ADMIN);
    });
  });

  describe("cabeçalhos de segurança", () => {
    it("helmet: nosniff, frame, HSTS, sem X-Powered-By", async () => {
      const r = await chamar("/ping");
      expect(r.headers.get("x-content-type-options")).toBe("nosniff");
      expect(r.headers.get("x-frame-options")).toBe("SAMEORIGIN");
      expect(r.headers.get("strict-transport-security")).toMatch(/max-age=\d+/);
      expect(r.headers.get("content-security-policy")).toMatch(/default-src 'self'/);
      expect(r.headers.get("x-powered-by")).toBeNull();
      expect(r.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    });

    it("a API não fica em cache (tokens e dados de saúde)", async () => {
      expect((await chamar("/ping")).headers.get("cache-control")).toBe("no-store");
      expect((await chamar("/nao-existe")).headers.get("cache-control")).toBe("no-store");
    });

    it("as imagens podem ser carregadas por outra origem e não levam no-store", async () => {
      const r = await chamar("/images/a.png");
      expect(r.status).toBe(200);
      expect(r.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
      expect(r.headers.get("x-content-type-options")).toBe("nosniff"); // continua a valer
      expect(r.headers.get("cache-control")).not.toBe("no-store");
    });
  });
});
