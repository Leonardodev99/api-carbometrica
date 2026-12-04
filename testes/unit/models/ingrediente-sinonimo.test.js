import { describe, it, expect, beforeAll } from "vitest";
import { iniciarModels, mensagensDeErro, UUID } from "../../helpers/models.js";

let IngredienteSinonimo;

beforeAll(() => {
  ({ IngredienteSinonimo } = iniciarModels());
});

const sinonimo = (dados = {}) =>
  IngredienteSinonimo.build({ ingrediente_id: UUID, nome: "Mandioca", idioma: "pt", ...dados });

describe("IngredienteSinonimo.corresponde", () => {
  it("ignora maiúsculas e minúsculas", () => {
    expect(sinonimo().corresponde("mandioca")).toBe(true);
    expect(sinonimo().corresponde("MANDIOCA")).toBe(true);
  });

  it("ignora acentos nos dois lados", () => {
    expect(sinonimo({ nome: "Feijão" }).corresponde("feijao")).toBe(true);
    expect(sinonimo({ nome: "Feijao" }).corresponde("FEIJÃO")).toBe(true);
  });

  it("aceita correspondência parcial", () => {
    expect(sinonimo().corresponde("mand")).toBe(true);
    expect(sinonimo().corresponde("dioc")).toBe(true);
  });

  it("não corresponde a outro nome", () => {
    expect(sinonimo().corresponde("batata")).toBe(false);
  });

  it("um termo vazio ou só com espaços nunca corresponde", () => {
    expect(sinonimo().corresponde("")).toBe(false);
    expect(sinonimo().corresponde("   ")).toBe(false);
    expect(sinonimo().corresponde(undefined)).toBe(false);
  });
});

describe("IngredienteSinonimo: validação", () => {
  it("aceita um sinónimo completo", async () => {
    expect(await mensagensDeErro(sinonimo())).toEqual([]);
  });

  it("exige o nome", async () => {
    expect(
      (await mensagensDeErro(IngredienteSinonimo.build({ ingrediente_id: UUID }))).length,
    ).toBeGreaterThan(0);
  });
});
