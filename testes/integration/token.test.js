import { describe, it, expect, afterEach, vi } from "vitest";
import jwt from "jsonwebtoken";
import { gerarToken } from "../../src/utils/token";

const SEGREDO = "segredo-de-teste-com-tamanho-suficiente";
const ID = "11111111-1111-4111-8111-111111111111";

afterEach(() => vi.unstubAllEnvs());

describe("gerarToken", () => {
  it("leva o id e a versão da sessão, assinado com HS256", () => {
    vi.stubEnv("TOKEN_SECRET", SEGREDO);
    const t = gerarToken({ id: ID, token_versao: 4 });
    const carga = jwt.verify(t, SEGREDO, { algorithms: ["HS256"] });
    expect(carga).toMatchObject({ id: ID, tv: 4 });
    expect(jwt.decode(t, { complete: true }).header.alg).toBe("HS256");
  });

  it("versão em falta conta como 0", () => {
    vi.stubEnv("TOKEN_SECRET", SEGREDO);
    expect(jwt.decode(gerarToken({ id: ID })).tv).toBe(0);
  });

  it("não leva papel nem dados pessoais", () => {
    vi.stubEnv("TOKEN_SECRET", SEGREDO);
    const carga = jwt.decode(
      gerarToken({ id: ID, papel: "admin", email: "a@a.com", token_versao: 0 }),
    );
    expect(Object.keys(carga).sort()).toEqual(["exp", "iat", "id", "tv"]);
  });

  it("usa TOKEN_EXPIRATION (por omissão 15 minutos: a app renova com o refresh token)", () => {
    vi.stubEnv("TOKEN_SECRET", SEGREDO);
    vi.stubEnv("TOKEN_EXPIRATION", "1h");
    const a = jwt.decode(gerarToken({ id: ID }));
    expect(a.exp - a.iat).toBe(3600);
    vi.stubEnv("TOKEN_EXPIRATION", "");
    const b = jwt.decode(gerarToken({ id: ID }));
    expect(b.exp - b.iat).toBe(15 * 60);
  });
});
