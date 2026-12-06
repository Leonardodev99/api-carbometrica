import { describe, it, expect, beforeAll, vi, afterEach } from "vitest";
import { iniciarModels, mensagensDeErro, UUID } from "../../helpers/models.js";

const ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

let Receita, DenunciaReceita;
beforeAll(() => {
  ({ Receita, DenunciaReceita } = iniciarModels());
});
afterEach(() => vi.restoreAllMocks());

// receita "gravada" sem tocar na base de dados: save() é simulado
function receita(extra = {}) {
  const r = Receita.build(
    { usuario_id: UUID, nome: "Arroz", publica: true, ...extra },
    { isNewRecord: false },
  );
  vi.spyOn(r, "save").mockImplementation(async () => r);
  return r;
}

describe("Receita.ocultar", () => {
  it("tira a receita do público e guarda quem, quando e porquê", async () => {
    const r = receita();
    await r.ocultar(ADMIN, "  Conteúdo enganoso ");
    expect(r).toMatchObject({
      publica: false,
      ocultada_por: ADMIN,
      motivo_moderacao: "Conteúdo enganoso",
      revisao_pedida_em: null,
    });
    expect(r.ocultada_em).toBeInstanceOf(Date);
    expect(r.estaOcultada()).toBe(true);
    expect(r.save).toHaveBeenCalledTimes(1);
  });

  it("motivo obrigatório, de 3 a 500 caracteres, e texto: senão lança erro e não grava", async () => {
    for (const motivo of [undefined, null, "", "  ", "ab", "a".repeat(501), 42, ["abc"], {}]) {
      const r = receita();
      await expect(r.ocultar(ADMIN, motivo)).rejects.toThrow(/motivo/i);
      expect(r.save).not.toHaveBeenCalled();
      expect(r.publica).toBe(true);
      expect(r.estaOcultada()).toBe(false);
    }
    const r = receita();
    await r.ocultar(ADMIN, "abc"); // 3 caracteres: o mínimo
    await r.ocultar(ADMIN, "a".repeat(500)); // 500: o máximo
    expect(r.estaOcultada()).toBe(true);
  });

  it("ocultar uma receita com revisão pedida mantém-na oculta, muda o motivo e limpa o pedido", async () => {
    const r = receita({
      publica: false,
      ocultada_em: new Date("2026-03-01"),
      motivo_moderacao: "antigo",
      revisao_pedida_em: new Date("2026-03-02"),
    });
    await r.ocultar(ADMIN, "novo motivo");
    expect(r).toMatchObject({
      publica: false,
      motivo_moderacao: "novo motivo",
      revisao_pedida_em: null,
    });
    expect(r.ocultada_em.getTime()).toBeGreaterThan(new Date("2026-03-02").getTime());
  });
});

describe("Receita.restaurar e pedirRevisao", () => {
  it("restaurar volta a pôr a receita pública e apaga todo o rasto", async () => {
    const r = receita({
      publica: false,
      ocultada_em: new Date(),
      ocultada_por: ADMIN,
      motivo_moderacao: "x",
      revisao_pedida_em: new Date(),
    });
    await r.restaurar();
    expect(r).toMatchObject({
      publica: true,
      ocultada_em: null,
      ocultada_por: null,
      motivo_moderacao: null,
      revisao_pedida_em: null,
    });
    expect(r.estaOcultada()).toBe(false);
  });

  it("pedirRevisao regista o momento do pedido", async () => {
    const r = receita({ publica: false, ocultada_em: new Date() });
    await r.pedirRevisao();
    expect(r.revisao_pedida_em).toBeInstanceOf(Date);
    expect(r.estaOcultada()).toBe(true);
  });
});

describe("Receita.toJSON: o que o cliente vê da moderação", () => {
  it("receita sem moderação: moderacao é null e não há campos soltos (também numa receita acabada de criar)", () => {
    const j = receita().toJSON(); // sem os campos carregados: como depois de um create
    expect(j.moderacao).toBeNull();
    expect(receita({ ocultada_em: null }).toJSON().moderacao).toBeNull(); // como vinda da base de dados
    for (const campo of ["ocultada_em", "ocultada_por", "motivo_moderacao", "revisao_pedida_em"])
      expect(campo in j).toBe(false);
  });

  it("receita ocultada: objeto moderacao com o motivo, sem o id do admin", () => {
    const quando = new Date("2026-03-10T10:00:00Z");
    const j = receita({
      publica: false,
      ocultada_em: quando,
      ocultada_por: ADMIN,
      motivo_moderacao: "Sem fonte",
    }).toJSON();
    expect(j.moderacao).toEqual({
      ocultada_em: quando,
      motivo: "Sem fonte",
      revisao_pedida_em: null,
    });
    expect(JSON.stringify(j)).not.toContain(ADMIN);
    for (const campo of ["ocultada_em", "ocultada_por", "motivo_moderacao", "revisao_pedida_em"])
      expect(campo in j).toBe(false);
  });

  it("com revisão pedida, mostra quando", () => {
    const pedida = new Date("2026-03-11T10:00:00Z");
    const j = receita({
      publica: false,
      ocultada_em: new Date(),
      motivo_moderacao: "x",
      revisao_pedida_em: pedida,
    }).toJSON();
    expect(j.moderacao.revisao_pedida_em).toEqual(pedida);
  });

  it("se a consulta não carregou estes campos (ex.: só id e nome), não inventa moderacao: null", () => {
    const parcial = Receita.build(
      { id: UUID, nome: "Arroz" },
      { isNewRecord: false, raw: true, attributes: ["id", "nome"] },
    );
    expect("moderacao" in parcial.toJSON()).toBe(false);
  });
});

describe("validações da DenunciaReceita", () => {
  const denuncia = (extra = {}) =>
    DenunciaReceita.build({
      receita_id: UUID,
      usuario_id: UUID,
      motivo: "Conteúdo impróprio",
      ...extra,
    });

  it("uma denúncia normal é válida e nasce aberta, com o motivo sem espaços à volta", async () => {
    const d = denuncia({ motivo: "  Conteúdo impróprio  " });
    expect(await mensagensDeErro(d)).toEqual([]);
    expect(d).toMatchObject({ status: "aberta", motivo: "Conteúdo impróprio" });
  });

  it("motivo: de 5 a 500 caracteres e tem de ser texto", async () => {
    for (const motivo of [
      undefined,
      null,
      "",
      "    ",
      "abcd",
      "a".repeat(501),
      12345,
      ["abcde"],
      { a: 1 },
    ]) {
      expect(
        (await mensagensDeErro(denuncia({ motivo }))).length,
        JSON.stringify(motivo)?.slice(0, 20),
      ).toBeGreaterThan(0);
    }
    expect(await mensagensDeErro(denuncia({ motivo: "abcde" }))).toEqual([]);
    expect(await mensagensDeErro(denuncia({ motivo: "a".repeat(500) }))).toEqual([]);
  });

  it("receita e usuário são obrigatórios; resolução só ocultada ou dispensada", async () => {
    expect((await mensagensDeErro(denuncia({ receita_id: null }))).length).toBeGreaterThan(0);
    expect((await mensagensDeErro(denuncia({ usuario_id: null }))).length).toBeGreaterThan(0);
    expect((await mensagensDeErro(denuncia({ resolucao: "apagada" }))).length).toBeGreaterThan(0);
    expect(await mensagensDeErro(denuncia({ status: "resolvida", resolucao: "ocultada" }))).toEqual(
      [],
    );
    expect((await mensagensDeErro(denuncia({ status: "arquivada" }))).length).toBeGreaterThan(0);
  });
});
