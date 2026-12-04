import { describe, it, expect, beforeAll } from "vitest";
import { iniciarModels, mensagensDeErro } from "../../helpers/models.js";
import { NIVEIS_CONFIANCA } from "../../../src/models/FonteDados.js";

let FonteDados;

beforeAll(() => {
  ({ FonteDados } = iniciarModels());
});

const fonte = (dados = {}) => FonteDados.build({ nome: "Tabela Angola", ...dados });

describe("FonteDados.ehConfiavel", () => {
  it("só o nível 'alto' é confiável", () => {
    expect(fonte({ nivel_confianca: "alto" }).ehConfiavel()).toBe(true);
    expect(fonte({ nivel_confianca: "medio" }).ehConfiavel()).toBe(false);
    expect(fonte({ nivel_confianca: "baixo" }).ehConfiavel()).toBe(false);
  });
});

describe("FonteDados: validação", () => {
  it("lista os níveis de confiança possíveis", () => {
    expect(NIVEIS_CONFIANCA).toEqual(["alto", "medio", "baixo"]);
  });

  it("aceita uma fonte só com o nome e exige o nome", async () => {
    expect(await mensagensDeErro(fonte())).toEqual([]);
    expect((await mensagensDeErro(FonteDados.build({}))).length).toBeGreaterThan(0);
  });

  it("rejeita um nível de confiança que não existe", async () => {
    expect((await mensagensDeErro(fonte({ nivel_confianca: "enorme" }))).length).toBeGreaterThan(0);
  });
});
