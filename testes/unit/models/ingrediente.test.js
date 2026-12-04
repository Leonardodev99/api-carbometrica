import { describe, it, expect, beforeAll, vi } from "vitest";
import { iniciarModels, mensagensDeErro, UUID } from "../../helpers/models.js";

let Ingrediente, Usuario;

beforeAll(() => {
  ({ Ingrediente, Usuario } = iniciarModels());
});

const ingrediente = (dados = {}) =>
  Ingrediente.build({ nome_principal: "Arroz", carbo_100g: 28, categoria_id: UUID, ...dados });

describe("Ingrediente.calcularCarbo", () => {
  it("calcula os carboidratos de uma porção", () => {
    expect(ingrediente({ carbo_100g: 28 }).calcularCarbo(150)).toBe(42);
  });

  it("devolve 0 para 0 gramas", () => {
    expect(ingrediente().calcularCarbo(0)).toBe(0);
  });

  it("arredonda a 2 casas decimais", () => {
    expect(ingrediente({ carbo_100g: 7 }).calcularCarbo(33)).toBe(2.31);
    expect(ingrediente({ carbo_100g: 33.33 }).calcularCarbo(100)).toBe(33.33);
  });

  it("aceita gramas como texto numérico (vindas de uma query string)", () => {
    expect(ingrediente({ carbo_100g: 28 }).calcularCarbo("150")).toBe(42);
  });

  it("aceita carbo_100g vindo como texto (o MySQL devolve DECIMAL como string)", () => {
    expect(ingrediente({ carbo_100g: "28.00" }).calcularCarbo(100)).toBe(28);
  });

  it("rejeita gramas negativas ou que não sejam número", () => {
    expect(() => ingrediente().calcularCarbo(-1)).toThrow("positivo");
    expect(() => ingrediente().calcularCarbo("abc")).toThrow("positivo");
  });
});

describe("Ingrediente.calcularCarboLiquido", () => {
  it("desconta a fibra", () => {
    expect(ingrediente({ carbo_100g: 20, fibra_100g: 5 }).calcularCarboLiquido(100)).toBe(15);
    expect(ingrediente({ carbo_100g: 20, fibra_100g: 5 }).calcularCarboLiquido(250)).toBe(37.5);
  });

  it("nunca devolve negativo (fibra maior que os carboidratos)", () => {
    expect(ingrediente({ carbo_100g: 2, fibra_100g: 5 }).calcularCarboLiquido(100)).toBe(0);
  });

  it("assume fibra 0 quando não é indicada", () => {
    expect(ingrediente({ carbo_100g: 20 }).calcularCarboLiquido(100)).toBe(20);
  });

  it("rejeita gramas negativas", () => {
    expect(() => ingrediente().calcularCarboLiquido(-5)).toThrow("positivo");
  });
});

describe("Ingrediente: estado e valores por omissão", () => {
  it("nasce pendente, cru e sem origem de Angola", () => {
    const i = ingrediente();
    expect(i.status).toBe("pendente");
    expect(i.estado).toBe("cru");
    expect(i.origem_angola).toBe(false);
  });

  it("estaAprovado só é verdadeiro para 'aprovado'", () => {
    expect(ingrediente({ status: "aprovado" }).estaAprovado()).toBe(true);
    expect(ingrediente({ status: "pendente" }).estaAprovado()).toBe(false);
    expect(ingrediente({ status: "rejeitado" }).estaAprovado()).toBe(false);
  });

  it("apara os espaços do nome", () => {
    expect(ingrediente({ nome_principal: "  Feijão  " }).nome_principal).toBe("Feijão");
  });
});

describe("Ingrediente: validação", () => {
  it("aceita um ingrediente completo", async () => {
    expect(await mensagensDeErro(ingrediente())).toEqual([]);
  });

  it("exige nome, carbo_100g e categoria", async () => {
    const erros = await mensagensDeErro(Ingrediente.build({}));
    expect(erros.length).toBeGreaterThanOrEqual(3);
  });

  it("rejeita nome curto, estado inválido e valores fora do intervalo", async () => {
    expect(await mensagensDeErro(ingrediente({ nome_principal: "A" }))).toContain(
      "O nome deve ter entre 2 e 150 caracteres",
    );
    expect(await mensagensDeErro(ingrediente({ estado: "assado" }))).toContain(
      "estado deve ser um de: cru, cozido, seco, frito",
    );
    expect(await mensagensDeErro(ingrediente({ carbo_100g: -1 }))).toContain(
      "carbo_100g não pode ser negativo",
    );
    expect(await mensagensDeErro(ingrediente({ carbo_100g: 101 }))).toContain(
      "carbo_100g não pode passar de 100",
    );
    expect(await mensagensDeErro(ingrediente({ fibra_100g: 101 }))).toContain(
      "fibra_100g não pode passar de 100",
    );
    expect(await mensagensDeErro(ingrediente({ indice_glicemico: 111 }))).toContain(
      "indice_glicemico não pode passar de 110",
    );
    expect(await mensagensDeErro(ingrediente({ status: "outro" }))).toContain(
      "status deve ser um de: pendente, aprovado, rejeitado",
    );
  });
});

describe("Ingrediente: revisão (aprovar / rejeitar)", () => {
  const nutricionista = () => Usuario.build({ id: UUID, papel: "nutricionista" });
  const admin = () => Usuario.build({ id: UUID, papel: "admin" });
  const usuarioNormal = () => Usuario.build({ id: UUID, papel: "usuario" });

  it("um usuário normal não pode aprovar nem rejeitar", async () => {
    const i = ingrediente();
    const guardar = vi.spyOn(i, "save").mockResolvedValue(i);
    await expect(i.aprovar(usuarioNormal())).rejects.toThrow();
    await expect(i.rejeitar(usuarioNormal(), "motivo")).rejects.toThrow();
    expect(guardar).not.toHaveBeenCalled();
    expect(i.status).toBe("pendente");
  });

  it("aprovar marca o revisor e limpa um motivo de rejeição anterior", async () => {
    const i = ingrediente({ status: "rejeitado", motivo_rejeicao: "Valor duvidoso" });
    vi.spyOn(i, "save").mockResolvedValue(i);
    await i.aprovar(nutricionista());
    expect(i.status).toBe("aprovado");
    expect(i.revisado_por).toBe(UUID);
    expect(i.motivo_rejeicao).toBeNull();
  });

  it("rejeitar exige motivo e guarda-o sem espaços nas pontas", async () => {
    const i = ingrediente();
    const guardar = vi.spyOn(i, "save").mockResolvedValue(i);

    await expect(i.rejeitar(admin(), "   ")).rejects.toThrow("motivo");
    await expect(i.rejeitar(admin())).rejects.toThrow("motivo");
    expect(guardar).not.toHaveBeenCalled();

    await i.rejeitar(admin(), "  Valor duvidoso  ");
    expect(i.status).toBe("rejeitado");
    expect(i.motivo_rejeicao).toBe("Valor duvidoso");
    expect(i.revisado_por).toBe(UUID);
  });
});
