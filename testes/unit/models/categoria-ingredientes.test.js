import { describe, it, expect, vi } from "vitest";
import CategoriaIngrediente from "../../../src/models/CategoriaIngrediente.js";

// uma categoria sem base de dados: só interessa o que os métodos pedem às associações
function categoria() {
  const c = Object.create(CategoriaIngrediente.prototype);
  c.getIngredientes = vi.fn().mockResolvedValue(["x"]);
  c.countIngredientes = vi.fn().mockResolvedValue(7);
  return c;
}

describe("CategoriaIngrediente.listarIngredientes / contarIngredientes", () => {
  it("sem argumentos: todos os aprovados, por nome e id, sem limite", async () => {
    const c = categoria();
    expect(await c.listarIngredientes()).toEqual(["x"]);
    const opcoes = c.getIngredientes.mock.calls[0][0];
    expect(opcoes.where).toEqual({ status: "aprovado" });
    expect(opcoes.order).toEqual([
      ["nome_principal", "ASC"],
      ["id", "ASC"],
    ]);
    expect(opcoes).not.toHaveProperty("limit");
    expect(opcoes).not.toHaveProperty("offset");
  });

  it("com limit e offset: pede só essa página", async () => {
    const c = categoria();
    await c.listarIngredientes({ limit: 20, offset: 40 });
    expect(c.getIngredientes.mock.calls[0][0]).toMatchObject({ limit: 20, offset: 40 });
  });

  it("offset por omissão é 0", async () => {
    const c = categoria();
    await c.listarIngredientes({ limit: 5 });
    expect(c.getIngredientes.mock.calls[0][0].offset).toBe(0);
  });

  it("contarIngredientes conta só os aprovados", async () => {
    const c = categoria();
    expect(await c.contarIngredientes()).toBe(7);
    expect(c.countIngredientes).toHaveBeenCalledWith({ where: { status: "aprovado" } });
  });
});
