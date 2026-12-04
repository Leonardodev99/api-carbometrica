import { describe, it, expect, vi } from "vitest";
import exigirPapel from "../../../src/middlewares/papel.js";
import { criarReq, criarRes } from "../../helpers/http.js";

function executar(papeis, usuario) {
  const req = criarReq({ usuario });
  const res = criarRes();
  const next = vi.fn();
  exigirPapel(...papeis)(req, res, next);
  return { res, next };
}

describe("middleware exigirPapel", () => {
  it("deixa passar o papel permitido", () => {
    const { res, next } = executar(["admin"], { papel: "admin" });
    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
  });

  it("aceita qualquer um dos papéis listados", () => {
    expect(
      executar(["admin", "nutricionista"], { papel: "nutricionista" }).next,
    ).toHaveBeenCalled();
    expect(executar(["admin", "nutricionista"], { papel: "admin" }).next).toHaveBeenCalled();
  });

  it("bloqueia outro papel com 403", () => {
    const { res, next } = executar(["admin"], { papel: "usuario" });
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
  });

  it("a mensagem diz que papéis são aceites", () => {
    const { res } = executar(["admin", "nutricionista"], { papel: "usuario" });
    expect(res.corpo.erro).toBe("Acesso reservado a: admin ou nutricionista");
  });

  it("bloqueia se não houver req.usuario (auth em falta)", () => {
    const { res, next } = executar(["admin"], undefined);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
  });

  it("sem papéis configurados ninguém passa", () => {
    const { next } = executar([], { papel: "admin" });
    expect(next).not.toHaveBeenCalled();
  });

  it("a comparação é exata (maiúsculas não passam)", () => {
    const { next } = executar(["admin"], { papel: "Admin" });
    expect(next).not.toHaveBeenCalled();
  });
});
