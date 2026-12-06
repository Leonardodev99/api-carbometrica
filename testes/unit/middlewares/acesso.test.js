import { describe, it, expect, vi, afterEach } from "vitest";
import Vinculo from "../../../src/models/Vinculo.js";
import {
  soProprio,
  proprioOuAdmin,
  proprioAdminOuNutricionistaVinculado,
  soNutricionistaVinculado,
} from "../../../src/middlewares/acesso.js";
import { criarReq, criarRes } from "../../helpers/http.js";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function executar(mw, usuario, params) {
  const req = criarReq({ usuario, params });
  const res = criarRes();
  const next = vi.fn();
  mw(req, res, next);
  return { res, next };
}

describe("middleware soProprio", () => {
  it("passa quando o id da rota é o do utilizador", () => {
    const { next } = executar(soProprio(), { id: A, papel: "usuario" }, { id: A });
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("bloqueia o id de outra pessoa com 403", () => {
    const { res, next } = executar(soProprio(), { id: A, papel: "usuario" }, { id: B });
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
  });

  it("nem o admin passa no id de outra pessoa", () => {
    const { next } = executar(soProprio(), { id: A, papel: "admin" }, { id: B });
    expect(next).not.toHaveBeenCalled();
  });

  it("usa o nome de parâmetro indicado", () => {
    const mw = soProprio("usuarioId");
    expect(executar(mw, { id: A }, { usuarioId: A }).next).toHaveBeenCalled();
    expect(executar(mw, { id: A }, { usuarioId: B }).next).not.toHaveBeenCalled();
  });

  it("sem req.usuario ou sem parâmetro não passa", () => {
    expect(executar(soProprio(), undefined, { id: A }).next).not.toHaveBeenCalled();
    expect(executar(soProprio(), { id: A }, {}).next).not.toHaveBeenCalled();
  });
});

describe("middleware proprioOuAdmin", () => {
  it("passa o próprio utilizador", () => {
    const { next } = executar(proprioOuAdmin(), { id: A, papel: "usuario" }, { id: A });
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("passa o admin em qualquer id", () => {
    const { next } = executar(proprioOuAdmin(), { id: A, papel: "admin" }, { id: B });
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("bloqueia usuario comum no id de outra pessoa", () => {
    const { res, next } = executar(proprioOuAdmin(), { id: A, papel: "usuario" }, { id: B });
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
    expect(res.corpo.erro).toBeTruthy();
  });

  it("nutricionista NÃO tem acesso a dados de outros (só admin)", () => {
    const { next } = executar(proprioOuAdmin(), { id: A, papel: "nutricionista" }, { id: B });
    expect(next).not.toHaveBeenCalled();
  });

  it("usa o nome de parâmetro indicado", () => {
    const mw = proprioOuAdmin("usuarioId");
    expect(executar(mw, { id: A, papel: "usuario" }, { usuarioId: A }).next).toHaveBeenCalled();
    expect(executar(mw, { id: A, papel: "usuario" }, { usuarioId: B }).next).not.toHaveBeenCalled();
  });

  it("sem req.usuario não passa", () => {
    const { res, next } = executar(proprioOuAdmin(), undefined, { id: A });
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
  });
});

describe("middleware proprioAdminOuNutricionistaVinculado", () => {
  afterEach(() => vi.restoreAllMocks());

  async function correr(usuario, params, vinculoAtivo = false) {
    const espiao = vi.spyOn(Vinculo, "ativo").mockResolvedValue(vinculoAtivo);
    const req = criarReq({ usuario, params });
    const res = criarRes();
    const next = vi.fn();
    await proprioAdminOuNutricionistaVinculado("usuarioId")(req, res, next);
    return { res, next, espiao };
  }

  it("passa o próprio e o admin sem consultar a base de dados", async () => {
    const a = await correr({ id: A, papel: "usuario" }, { usuarioId: A });
    expect(a.next).toHaveBeenCalledTimes(1);
    expect(a.espiao).not.toHaveBeenCalled();
    const b = await correr({ id: A, papel: "admin" }, { usuarioId: B });
    expect(b.next).toHaveBeenCalledTimes(1);
    expect(b.espiao).not.toHaveBeenCalled();
  });

  it("nutricionista com vínculo ativo passa; consulta o par certo", async () => {
    const { next, espiao } = await correr(
      { id: A, papel: "nutricionista" },
      { usuarioId: B },
      true,
    );
    expect(next).toHaveBeenCalledTimes(1);
    expect(espiao).toHaveBeenCalledWith(A, B);
  });

  it("nutricionista sem vínculo ativo → 403", async () => {
    const { res, next } = await correr({ id: A, papel: "nutricionista" }, { usuarioId: B }, false);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
  });

  it("usuário comum nunca passa, mesmo que houvesse vínculo, e nem consulta a base de dados", async () => {
    const { res, next, espiao } = await correr({ id: A, papel: "usuario" }, { usuarioId: B }, true);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
    expect(espiao).not.toHaveBeenCalled();
  });

  it("sem req.usuario → 403", async () => {
    const { res, next } = await correr(undefined, { usuarioId: B }, true);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
  });
});

describe("middleware soNutricionistaVinculado", () => {
  afterEach(() => vi.restoreAllMocks());

  async function correr(usuario, params, vinculoAtivo = false) {
    const espiao = vi.spyOn(Vinculo, "ativo").mockResolvedValue(vinculoAtivo);
    const res = criarRes();
    const next = vi.fn();
    await soNutricionistaVinculado("usuarioId")(criarReq({ usuario, params }), res, next);
    return { res, next, espiao };
  }

  it("nutricionista com vínculo ativo passa; consulta o par certo", async () => {
    const { next, espiao } = await correr(
      { id: A, papel: "nutricionista" },
      { usuarioId: B },
      true,
    );
    expect(next).toHaveBeenCalledTimes(1);
    expect(espiao).toHaveBeenCalledWith(A, B);
  });

  it("nutricionista sem vínculo ativo → 403", async () => {
    const { res, next } = await correr({ id: A, papel: "nutricionista" }, { usuarioId: B }, false);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
  });

  it("nem o próprio, nem o admin, nem um usuário comum passam (e nem consultam a base de dados)", async () => {
    for (const [usuario, alvo] of [
      [{ id: A, papel: "usuario" }, A],
      [{ id: A, papel: "admin" }, B],
      [{ id: A, papel: "usuario" }, B],
    ]) {
      const { res, next, espiao } = await correr(usuario, { usuarioId: alvo }, true);
      expect(next).not.toHaveBeenCalled();
      expect(res.statusCode).toBe(403);
      expect(espiao).not.toHaveBeenCalled();
    }
  });

  it("sem req.usuario → 403", async () => {
    const { res, next } = await correr(undefined, { usuarioId: B }, true);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
  });
});
