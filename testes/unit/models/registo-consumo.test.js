import { describe, it, expect, beforeAll } from "vitest";
import { iniciarModels, mensagensDeErro, UUID } from "../../helpers/models.js";

let RegistoConsumo, PerfilSaude;

beforeAll(() => {
  ({ RegistoConsumo, PerfilSaude } = iniciarModels());
});

const registo = (dados = {}) =>
  RegistoConsumo.build({ usuario_id: UUID, refeicao: "almoco", carbo_consumido_g: 40, ...dados });

describe("RegistoConsumo.excedeMeta", () => {
  const perfil = { meta_carbo_refeicao_g: 50 };

  it("é verdadeiro quando passa da meta por refeição", () => {
    expect(registo({ carbo_consumido_g: 60 }).excedeMeta(perfil)).toBe(true);
  });

  it("é falso quando fica abaixo ou exatamente na meta", () => {
    expect(registo({ carbo_consumido_g: 40 }).excedeMeta(perfil)).toBe(false);
    expect(registo({ carbo_consumido_g: 50 }).excedeMeta(perfil)).toBe(false);
  });

  it("é falso sem perfil ou sem meta por refeição", () => {
    expect(registo({ carbo_consumido_g: 999 }).excedeMeta(null)).toBe(false);
    expect(registo({ carbo_consumido_g: 999 }).excedeMeta({ meta_carbo_refeicao_g: null })).toBe(
      false,
    );
  });

  it("funciona com um PerfilSaude verdadeiro", () => {
    const real = PerfilSaude.build({ usuario_id: UUID, meta_carbo_refeicao_g: "45.00" });
    expect(registo({ carbo_consumido_g: 46 }).excedeMeta(real)).toBe(true);
    expect(registo({ carbo_consumido_g: 44 }).excedeMeta(real)).toBe(false);
  });
});

describe("RegistoConsumo.calcularCarboConsumido", () => {
  it("sem receita, devolve o valor indicado", async () => {
    expect(await registo({ carbo_consumido_g: 33 }).calcularCarboConsumido()).toBe(33);
  });

  it("com receita, multiplica os carboidratos por porção pelas porções consumidas", async () => {
    const r = registo({ receita_id: UUID, porcoes_consumidas: 1.5 });
    r.receita = { carbo_por_porcao_g: 30 }; // evita ir à base de dados buscar a receita
    expect(await r.calcularCarboConsumido()).toBe(45);
  });
});

describe("RegistoConsumo.intervaloDoDia", () => {
  it("devolve [00:00, 24:00) em UTC para uma data AAAA-MM-DD", () => {
    const { inicio, fim } = RegistoConsumo.intervaloDoDia("2026-12-01");
    expect(inicio.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(fim.toISOString()).toBe("2026-12-02T00:00:00.000Z");
  });

  it("uma hora qualquer do dia cai no mesmo intervalo", () => {
    const { inicio } = RegistoConsumo.intervaloDoDia(new Date("2026-12-01T23:59:59Z"));
    expect(inicio.toISOString()).toBe("2026-12-01T00:00:00.000Z");
  });

  it("o fim de um dia é o início do seguinte (mudança de mês)", () => {
    const { fim } = RegistoConsumo.intervaloDoDia("2026-12-31");
    expect(fim.toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });

  it("rejeita datas inválidas", () => {
    expect(() => RegistoConsumo.intervaloDoDia("ontem")).toThrow("Data inválida");
  });
});

describe("RegistoConsumo: validação", () => {
  it("aceita um registo avulso e usa 1 porção por omissão", async () => {
    const r = registo();
    expect(await mensagensDeErro(r)).toEqual([]);
    expect(r.porcoes_consumidas).toBe(1);
  });

  it("rejeita refeição inválida", async () => {
    expect(await mensagensDeErro(registo({ refeicao: "brunch" }))).toContain(
      "refeicao deve ser um de: pequeno_almoco, almoco, lanche, jantar, ceia",
    );
  });

  it("rejeita porções fora do intervalo", async () => {
    expect(await mensagensDeErro(registo({ porcoes_consumidas: 0 }))).toContain(
      "porcoes_consumidas deve ser maior que 0",
    );
    expect(await mensagensDeErro(registo({ porcoes_consumidas: 101 }))).toContain(
      "porcoes_consumidas não pode passar de 100",
    );
  });

  it("rejeita carboidratos negativos e exige o valor", async () => {
    expect(await mensagensDeErro(registo({ carbo_consumido_g: -1 }))).toContain(
      "carbo_consumido_g não pode ser negativo",
    );
    const semValor = RegistoConsumo.build({ usuario_id: UUID, refeicao: "almoco" });
    expect((await mensagensDeErro(semValor)).length).toBeGreaterThan(0);
  });
});
