import { describe, it, expect, beforeAll } from "vitest";
import { iniciarModels, mensagensDeErro, UUID } from "../../helpers/models.js";

let MedidaCaseira;

beforeAll(() => {
  ({ MedidaCaseira } = iniciarModels());
});

const medida = (dados = {}) =>
  MedidaCaseira.build({
    ingrediente_id: UUID,
    descricao: "1 colher de sopa",
    gramas_equivalentes: 15,
    ...dados,
  });

describe("MedidaCaseira.paraGramas", () => {
  it("multiplica a quantidade pelo equivalente em gramas", () => {
    expect(medida().paraGramas(1)).toBe(15);
    expect(medida().paraGramas(2)).toBe(30);
    expect(medida().paraGramas(0.5)).toBe(7.5);
  });

  it("arredonda a 2 casas decimais", () => {
    expect(medida({ gramas_equivalentes: 10 }).paraGramas(0.333)).toBe(3.33);
  });

  it("aceita a quantidade como texto e o equivalente como texto (DECIMAL do MySQL)", () => {
    expect(medida({ gramas_equivalentes: "15.00" }).paraGramas("2")).toBe(30);
  });

  it("rejeita quantidade 0, negativa ou que não seja número", () => {
    expect(() => medida().paraGramas(0)).toThrow("maior que 0");
    expect(() => medida().paraGramas(-1)).toThrow("maior que 0");
    expect(() => medida().paraGramas("abc")).toThrow("maior que 0");
  });
});

describe("MedidaCaseira: validação", () => {
  it("aceita uma medida completa", async () => {
    expect(await mensagensDeErro(medida())).toEqual([]);
  });

  it("apara a descrição e rejeita descrições curtas", async () => {
    expect(medida({ descricao: "  1 xícara  " }).descricao).toBe("1 xícara");
    expect(await mensagensDeErro(medida({ descricao: "x" }))).toContain(
      "A descrição deve ter entre 2 e 100 caracteres",
    );
  });

  it("rejeita equivalente em gramas 0, negativo ou exagerado", async () => {
    expect(await mensagensDeErro(medida({ gramas_equivalentes: 0 }))).toContain(
      "gramas_equivalentes deve ser maior que 0",
    );
    expect(await mensagensDeErro(medida({ gramas_equivalentes: -3 }))).toContain(
      "gramas_equivalentes deve ser maior que 0",
    );
    expect(await mensagensDeErro(medida({ gramas_equivalentes: 100000 }))).toContain(
      "gramas_equivalentes é demasiado grande",
    );
  });
});
