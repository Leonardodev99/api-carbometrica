import { describe, it, expect, beforeAll } from "vitest";
import { iniciarModels, mensagensDeErro, UUID } from "../../helpers/models.js";

let PerfilSaude;

beforeAll(() => {
  ({ PerfilSaude } = iniciarModels());
});

const perfil = (dados = {}) => PerfilSaude.build({ usuario_id: UUID, ...dados });

describe("PerfilSaude.percentagemDaMeta", () => {
  it("calcula a percentagem da meta por refeição (padrão)", () => {
    expect(perfil({ meta_carbo_refeicao_g: 50 }).percentagemDaMeta(25)).toBe(50);
    expect(perfil({ meta_carbo_refeicao_g: 50 }).percentagemDaMeta(50)).toBe(100);
  });

  it("passa dos 100% quando a meta é ultrapassada", () => {
    expect(perfil({ meta_carbo_refeicao_g: 50 }).percentagemDaMeta(62.5)).toBe(125);
  });

  it("calcula a percentagem da meta diária", () => {
    expect(perfil({ meta_carbo_dia_g: 200 }).percentagemDaMeta(100, "dia")).toBe(50);
  });

  it("arredonda a 2 casas decimais", () => {
    expect(perfil({ meta_carbo_refeicao_g: 30 }).percentagemDaMeta(10)).toBe(33.33);
  });

  it("devolve null quando a meta correspondente não está definida", () => {
    expect(perfil().percentagemDaMeta(10)).toBeNull();
    expect(perfil().percentagemDaMeta(10, "dia")).toBeNull();
    expect(perfil({ meta_carbo_dia_g: 200 }).percentagemDaMeta(10)).toBeNull(); // falta a da refeição
  });

  it("aceita a meta vinda como texto (DECIMAL do MySQL)", () => {
    expect(perfil({ meta_carbo_refeicao_g: "50.00" }).percentagemDaMeta(25)).toBe(50);
  });
});

describe("PerfilSaude.metaRestanteHoje", () => {
  it("devolve quanto falta para a meta diária", () => {
    expect(perfil({ meta_carbo_dia_g: 200 }).metaRestanteHoje(150)).toBe(50);
    expect(perfil({ meta_carbo_dia_g: 200 }).metaRestanteHoje(0)).toBe(200);
  });

  it("devolve valor negativo quando a meta é ultrapassada", () => {
    expect(perfil({ meta_carbo_dia_g: 200 }).metaRestanteHoje(250)).toBe(-50);
  });

  it("devolve null sem meta diária", () => {
    expect(perfil().metaRestanteHoje(100)).toBeNull();
  });
});

describe("PerfilSaude.metasDefinidas", () => {
  it("só é verdadeiro quando as duas metas existem", () => {
    expect(perfil({ meta_carbo_dia_g: 200, meta_carbo_refeicao_g: 50 }).metasDefinidas()).toBe(
      true,
    );
    expect(perfil({ meta_carbo_dia_g: 200 }).metasDefinidas()).toBe(false);
    expect(perfil({ meta_carbo_refeicao_g: 50 }).metasDefinidas()).toBe(false);
    expect(perfil().metasDefinidas()).toBe(false);
  });
});

describe("PerfilSaude: validação", () => {
  it("aceita um perfil completo e um perfil só com o usuário", async () => {
    expect(
      await mensagensDeErro(
        perfil({
          tipo_diabetes: "tipo_2",
          meta_carbo_dia_g: 200,
          meta_carbo_refeicao_g: 50,
          peso_kg: 72.5,
        }),
      ),
    ).toEqual([]);
    expect(await mensagensDeErro(perfil())).toEqual([]);
  });

  it("o definido_por é 'proprio' por omissão", () => {
    expect(perfil().definido_por).toBe("proprio");
  });

  it("rejeita tipo de diabetes e definido_por inválidos", async () => {
    expect(await mensagensDeErro(perfil({ tipo_diabetes: "tipo_9" }))).toContain(
      "Tipo de diabetes inválido",
    );
    expect(await mensagensDeErro(perfil({ definido_por: "vizinho" }))).toContain(
      "definido_por deve ser 'proprio' ou 'medico'",
    );
  });

  it("rejeita metas fora do intervalo", async () => {
    expect(await mensagensDeErro(perfil({ meta_carbo_dia_g: 0 }))).toContain(
      "A meta diária deve ser maior que 0",
    );
    expect(await mensagensDeErro(perfil({ meta_carbo_dia_g: 1001 }))).toContain(
      "A meta diária não pode passar de 1000 g",
    );
    expect(await mensagensDeErro(perfil({ meta_carbo_refeicao_g: 0 }))).toContain(
      "A meta por refeição deve ser maior que 0",
    );
    expect(await mensagensDeErro(perfil({ meta_carbo_refeicao_g: 501 }))).toContain(
      "A meta por refeição não pode passar de 500 g",
    );
  });

  it("rejeita peso inválido", async () => {
    expect(await mensagensDeErro(perfil({ peso_kg: 0 }))).toContain("Peso inválido");
    expect(await mensagensDeErro(perfil({ peso_kg: 501 }))).toContain("Peso inválido");
  });
});
