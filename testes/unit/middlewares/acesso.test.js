import { describe, it, expect, vi } from "vitest";
import { soProprio, proprioOuAdmin } from "../../../src/middlewares/acesso.js";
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
