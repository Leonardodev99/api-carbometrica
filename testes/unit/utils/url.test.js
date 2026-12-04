import { describe, it, expect, afterEach } from "vitest";
import { vi } from "vitest";
import { urlPublica } from "../../../src/utils/url.js";

afterEach(() => vi.unstubAllEnvs());

describe("urlPublica", () => {
  it("junta BASE_URL ao caminho", () => {
    vi.stubEnv("BASE_URL", "http://localhost:3001");
    expect(urlPublica("/images/a.png")).toBe("http://localhost:3001/images/a.png");
  });

  it("tira a(s) barra(s) final(is) do BASE_URL", () => {
    vi.stubEnv("BASE_URL", "http://localhost:3001/");
    expect(urlPublica("/images/a.png")).toBe("http://localhost:3001/images/a.png");
    vi.stubEnv("BASE_URL", "https://api.exemplo.ao///");
    expect(urlPublica("/images/a.png")).toBe("https://api.exemplo.ao/images/a.png");
  });

  it("ignora espaços à volta do BASE_URL", () => {
    vi.stubEnv("BASE_URL", "  http://localhost:3001/  ");
    expect(urlPublica("/images/a.png")).toBe("http://localhost:3001/images/a.png");
  });

  it("sem BASE_URL devolve só o caminho", () => {
    vi.stubEnv("BASE_URL", "");
    expect(urlPublica("/images/a.png")).toBe("/images/a.png");
  });

  it("BASE_URL não definido devolve só o caminho", () => {
    delete process.env.BASE_URL;
    expect(urlPublica("/images/a.png")).toBe("/images/a.png");
  });

  it.each([null, undefined, ""])("caminho vazio (%j) devolve null", (valor) => {
    vi.stubEnv("BASE_URL", "http://localhost:3001");
    expect(urlPublica(valor)).toBeNull();
  });

  it("mantém o caminho como está (não acrescenta nem retira barras)", () => {
    vi.stubEnv("BASE_URL", "http://x.ao");
    expect(urlPublica("/images/b c.png")).toBe("http://x.ao/images/b c.png");
  });
});
