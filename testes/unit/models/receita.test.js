import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import { iniciarModels, mensagensDeErro, UUID } from "../../helpers/models.js";

let Receita, PerfilSaude;

beforeAll(() => {
  ({ Receita, PerfilSaude } = iniciarModels());
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const receita = (dados = {}) =>
  Receita.build({ usuario_id: UUID, nome: "Arroz de feijão", ...dados });

describe("Receita.calcularCarboPorPorcao", () => {
  it("divide o total pelo número de porções", () => {
    expect(receita({ num_porcoes: 4, carbo_total_g: 100 }).calcularCarboPorPorcao()).toBe(25);
  });

  it("aceita um total diferente como argumento", () => {
    expect(receita({ num_porcoes: 4 }).calcularCarboPorPorcao(90)).toBe(22.5);
  });

  it("arredonda a 2 casas decimais", () => {
    expect(receita({ num_porcoes: 3, carbo_total_g: 100 }).calcularCarboPorPorcao()).toBe(33.33);
  });

  it("com 1 porção (valor por omissão), a porção tem todo o total", () => {
    expect(receita({ carbo_total_g: 80 }).calcularCarboPorPorcao()).toBe(80);
  });
});

describe("Receita.pesoPorPorcaoG", () => {
  it("divide o peso final pelo número de porções", () => {
    expect(receita({ peso_final_g: 600, num_porcoes: 4 }).pesoPorPorcaoG()).toBe(150);
    expect(receita({ peso_final_g: 500, num_porcoes: 3 }).pesoPorPorcaoG()).toBe(166.67);
  });

  it("devolve null quando o rendimento não foi indicado", () => {
    expect(receita({ num_porcoes: 4 }).pesoPorPorcaoG()).toBeNull();
  });
});

describe("Receita.calcularPercentagemDaMeta", () => {
  it("compara os carboidratos de uma porção com a meta por refeição", () => {
    const perfil = PerfilSaude.build({ usuario_id: UUID, meta_carbo_refeicao_g: 60 });
    expect(receita({ carbo_por_porcao_g: 30 }).calcularPercentagemDaMeta(perfil)).toBe(50);
  });

  it("devolve null sem perfil ou sem meta por refeição", () => {
    expect(receita({ carbo_por_porcao_g: 30 }).calcularPercentagemDaMeta(null)).toBeNull();
    const semMeta = PerfilSaude.build({ usuario_id: UUID });
    expect(receita({ carbo_por_porcao_g: 30 }).calcularPercentagemDaMeta(semMeta)).toBeNull();
  });
});

describe("Receita: valores por omissão e imagem", () => {
  it("nasce privada, com 1 porção e totais a zero", () => {
    const r = receita();
    expect(r.publica).toBe(false);
    expect(r.num_porcoes).toBe(1);
    expect(r.carbo_total_g).toBe(0);
    expect(r.carbo_por_porcao_g).toBe(0);
  });

  it("apara o nome", () => {
    expect(receita({ nome: "  Funge  " }).nome).toBe("Funge");
  });

  it("imagem_url é null sem imagem", () => {
    expect(receita().imagem_url).toBeNull();
  });

  it("imagem_url junta o BASE_URL ao nome do ficheiro", () => {
    vi.stubEnv("BASE_URL", "http://localhost:3001");
    expect(receita({ imagem: "abc.png" }).imagem_url).toBe("http://localhost:3001/images/abc.png");
  });

  it("imagem_url ignora a barra final do BASE_URL", () => {
    vi.stubEnv("BASE_URL", "http://localhost:3001///");
    expect(receita({ imagem: "abc.png" }).imagem_url).toBe("http://localhost:3001/images/abc.png");
  });

  it("sem BASE_URL devolve o caminho relativo", () => {
    vi.stubEnv("BASE_URL", "");
    expect(receita({ imagem: "abc.png" }).imagem_url).toBe("/images/abc.png");
  });
});

describe("Receita: validação", () => {
  it("aceita uma receita simples", async () => {
    expect(await mensagensDeErro(receita())).toEqual([]);
  });

  it("rejeita nome curto", async () => {
    expect(await mensagensDeErro(receita({ nome: "x" }))).toContain(
      "O nome deve ter entre 2 e 150 caracteres",
    );
  });

  it("rejeita número de porções inválido", async () => {
    expect(await mensagensDeErro(receita({ num_porcoes: 0 }))).toContain(
      "num_porcoes deve ser pelo menos 1",
    );
    expect(await mensagensDeErro(receita({ num_porcoes: 1001 }))).toContain(
      "num_porcoes não pode passar de 1000",
    );
    expect(await mensagensDeErro(receita({ num_porcoes: 2.5 }))).toContain(
      "num_porcoes deve ser um número inteiro",
    );
  });

  it("rejeita peso final 0 ou exagerado", async () => {
    expect(await mensagensDeErro(receita({ peso_final_g: 0 }))).toContain(
      "peso_final_g deve ser maior que 0",
    );
    expect(await mensagensDeErro(receita({ peso_final_g: 1000000 }))).toContain(
      "peso_final_g é demasiado grande",
    );
  });
});
