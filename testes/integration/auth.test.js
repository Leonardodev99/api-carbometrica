import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import jwt from "jsonwebtoken";
import auth from "../../src/middlewares/auth.js";
import Usuario from "../../src/models/Usuario.js";
import { criarReq, criarRes } from "../helpers/http.js";

const SEGREDO = "segredo-de-teste-com-tamanho-suficiente";
const ID = "11111111-1111-4111-8111-111111111111";

function token(payload = { id: ID }, opcoes = {}, segredo = SEGREDO) {
  return jwt.sign(payload, segredo, { algorithm: "HS256", ...opcoes });
}

async function executar(authorization) {
  const req = criarReq({ headers: authorization === undefined ? {} : { authorization } });
  const res = criarRes();
  const next = vi.fn();
  await auth(req, res, next);
  return { req, res, next };
}

beforeEach(() => {
  vi.stubEnv("TOKEN_SECRET", SEGREDO);
  vi.spyOn(Usuario, "findByPk").mockResolvedValue({ id: ID, papel: "usuario", token_versao: 0 });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("middleware auth — pedido sem credenciais válidas", () => {
  it("sem cabeçalho Authorization → 401", async () => {
    const { res, next } = await executar(undefined);
    expect(res.statusCode).toBe(401);
    expect(res.corpo.erro).toBe("Token não enviado");
    expect(next).not.toHaveBeenCalled();
    expect(Usuario.findByPk).not.toHaveBeenCalled();
  });

  it("esquema diferente de Bearer → 401", async () => {
    const { res, next } = await executar(`Basic ${token()}`);
    expect(res.statusCode).toBe(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("Bearer sem token → 401", async () => {
    const { res } = await executar("Bearer");
    expect(res.statusCode).toBe(401);
    expect(res.corpo.erro).toBe("Token não enviado");
  });

  it("token sem o esquema → 401", async () => {
    const { res } = await executar(token());
    expect(res.statusCode).toBe(401);
  });

  it("lixo como token → 401 token inválido", async () => {
    const { res, next } = await executar("Bearer isto.nao.e-um-jwt");
    expect(res.statusCode).toBe(401);
    expect(res.corpo.erro).toBe("Token inválido");
    expect(next).not.toHaveBeenCalled();
  });

  it("assinado com outro segredo → 401 token inválido", async () => {
    const { res } = await executar(`Bearer ${token({ id: ID }, {}, "outro-segredo-qualquer")}`);
    expect(res.statusCode).toBe(401);
    expect(res.corpo.erro).toBe("Token inválido");
  });

  it("token expirado → 401 token expirado", async () => {
    const { res, next } = await executar(`Bearer ${token({ id: ID }, { expiresIn: -10 })}`);
    expect(res.statusCode).toBe(401);
    expect(res.corpo.erro).toBe("Token expirado");
    expect(next).not.toHaveBeenCalled();
  });

  it("rejeita o algoritmo 'none' (token sem assinatura)", async () => {
    const cabecalho = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString(
      "base64url",
    );
    const corpo = Buffer.from(JSON.stringify({ id: ID })).toString("base64url");
    const { res, next } = await executar(`Bearer ${cabecalho}.${corpo}.`);
    expect(res.statusCode).toBe(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("rejeita outro algoritmo HMAC (só HS256 é aceite)", async () => {
    const { res, next } = await executar(`Bearer ${token({ id: ID }, { algorithm: "HS512" })}`);
    expect(res.statusCode).toBe(401);
    expect(next).not.toHaveBeenCalled();
  });
});

describe("middleware auth — token válido", () => {
  it("carrega o utilizador em req.usuario e chama next()", async () => {
    const { req, res, next } = await executar(`Bearer ${token()}`);
    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
    expect(req.usuario).toEqual({ id: ID, papel: "usuario", token_versao: 0 });
  });

  it("procura o utilizador pelo id do token, sem a senha_hash", async () => {
    await executar(`Bearer ${token()}`);
    expect(Usuario.findByPk).toHaveBeenCalledWith(ID, {
      attributes: { exclude: ["senha_hash"] },
    });
  });

  it("o papel vem da base de dados, não do token", async () => {
    Usuario.findByPk.mockResolvedValue({ id: ID, papel: "usuario", token_versao: 0 });
    const { req } = await executar(`Bearer ${token({ id: ID, papel: "admin" })}`);
    expect(req.usuario.papel).toBe("usuario");
  });

  it("utilizador apagado depois de emitido o token → 401", async () => {
    Usuario.findByPk.mockResolvedValue(null);
    const { res, next, req } = await executar(`Bearer ${token()}`);
    expect(res.statusCode).toBe(401);
    expect(res.corpo.erro).toBe("Usuário do token não existe");
    expect(next).not.toHaveBeenCalled();
    expect(req.usuario).toBeUndefined();
  });
});

describe("middleware auth — sessão terminada pela mudança de senha", () => {
  const comVersao = (n) =>
    Usuario.findByPk.mockResolvedValue({ id: ID, papel: "usuario", token_versao: n });

  it("token com a versão atual passa", async () => {
    comVersao(3);
    const { next } = await executar(`Bearer ${token({ id: ID, tv: 3 })}`);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("token de uma versão anterior → 401 (senha mudou depois)", async () => {
    comVersao(4);
    const { res, next, req } = await executar(`Bearer ${token({ id: ID, tv: 3 })}`);
    expect(res.statusCode).toBe(401);
    expect(res.corpo.erro).toBe("Sessão terminada. Entra novamente");
    expect(next).not.toHaveBeenCalled();
    expect(req.usuario).toBeUndefined();
  });

  it("token antigo sem 'tv' vale como versão 0 enquanto a senha não mudou", async () => {
    comVersao(0);
    expect((await executar(`Bearer ${token({ id: ID })}`)).next).toHaveBeenCalled();
  });

  it("token antigo sem 'tv' deixa de valer depois da primeira mudança de senha", async () => {
    comVersao(1);
    expect((await executar(`Bearer ${token({ id: ID })}`)).res.statusCode).toBe(401);
  });

  it("token de versão FUTURA também é recusado", async () => {
    comVersao(1);
    expect((await executar(`Bearer ${token({ id: ID, tv: 2 })}`)).res.statusCode).toBe(401);
  });
});

describe("middleware auth — erros inesperados", () => {
  it("falha da base de dados → 500 (não 401)", async () => {
    Usuario.findByPk.mockRejectedValue(new Error("ECONNREFUSED"));
    const { res, next } = await executar(`Bearer ${token()}`);
    expect(res.statusCode).toBe(500);
    expect(res.corpo.erro).toBe("Erro interno do servidor");
    expect(next).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalled();
  });

  it("não revela a mensagem do erro interno ao cliente", async () => {
    Usuario.findByPk.mockRejectedValue(new Error("senha do banco: 1234"));
    const { res } = await executar(`Bearer ${token()}`);
    expect(JSON.stringify(res.corpo)).not.toContain("1234");
  });
});
