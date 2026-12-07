import { describe, it, expect, beforeAll } from "vitest";
import { iniciarModels, UUID } from "../../helpers/models.js";

let Ingrediente;
beforeAll(() => {
  ({ Ingrediente } = iniciarModels());
});

const novo = (status, extra = {}) =>
  Ingrediente.build({
    nome_principal: "Feijão",
    carbo_100g: 20,
    categoria_id: UUID,
    status,
    revisado_por: UUID,
    motivo_rejeicao: "x",
    ...extra,
  });

describe("Ingrediente.resubmeter", () => {
  it("recusa quando não está rejeitado", async () => {
    for (const s of ["pendente", "aprovado"]) {
      await expect(novo(s).resubmeter()).rejects.toThrow(/rejeitado/);
    }
  });

  it("passa a pendente e limpa revisor e motivo (antes de gravar)", async () => {
    const ing = novo("rejeitado");
    ing.save = async function () {
      return this;
    }; // sem base de dados
    await ing.resubmeter({ carbo_100g: 21 });
    expect(ing).toMatchObject({ status: "pendente", revisado_por: null, motivo_rejeicao: null });
    expect(Number(ing.carbo_100g)).toBe(21);
  });
});
