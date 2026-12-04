import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import carregarReceitaDoAutor from "../../../src/middlewares/receita.js";
import Receita from "../../../src/models/Receita.js";
import { criarReq, criarRes } from "../../helpers/http.js";

const EU = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OUTRO = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

async function executar(receita) {
  vi.spyOn(Receita, "findByPk").mockResolvedValue(receita);
  const req = criarReq({ usuario: { id: EU }, params: { id: "r1" } });
  const res = criarRes();
  const next = vi.fn();
  await carregarReceitaDoAutor(req, res, next);
  return { req, res, next };
}

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

describe("middleware carregarReceitaDoAutor", () => {
  it("autor passa e a receita fica em req.receita (privada)", async () => {
    const receita = { usuario_id: EU, publica: false };
    const { req, next } = await executar(receita);
    expect(next).toHaveBeenCalledTimes(1);
    expect(req.receita).toBe(receita);
  });

  it("autor passa também numa receita pública", async () => {
    const { next } = await executar({ usuario_id: EU, publica: true });
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("procura pelo id da rota", async () => {
    await executar({ usuario_id: EU, publica: false });
    expect(Receita.findByPk).toHaveBeenCalledWith("r1");
  });

  it("receita inexistente → 404", async () => {
    const { res, next } = await executar(null);
    expect(res.statusCode).toBe(404);
    expect(next).not.toHaveBeenCalled();
  });

  it("privada de outra pessoa → 404 (não revela que existe)", async () => {
    const { res, next } = await executar({ usuario_id: OUTRO, publica: false });
    expect(res.statusCode).toBe(404);
    expect(res.corpo.erro).toBe("Receita não encontrada");
    expect(next).not.toHaveBeenCalled();
  });

  it("pública de outra pessoa → 403", async () => {
    const { res, next, req } = await executar({ usuario_id: OUTRO, publica: true });
    expect(res.statusCode).toBe(403);
    expect(next).not.toHaveBeenCalled();
    expect(req.receita).toBeUndefined();
  });

  it("erro da base de dados → 500", async () => {
    vi.spyOn(Receita, "findByPk").mockRejectedValue(new Error("boom"));
    const req = criarReq({ usuario: { id: EU }, params: { id: "r1" } });
    const res = criarRes();
    const next = vi.fn();
    await carregarReceitaDoAutor(req, res, next);
    expect(res.statusCode).toBe(500);
    expect(next).not.toHaveBeenCalled();
  });
});
