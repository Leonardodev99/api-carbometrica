import { describe, it, expect, beforeAll } from "vitest";
// eslint-disable-next-line no-unused-vars
import { iniciarModels, mensagensDeErro, UUID } from "../../helpers/models.js";

const NUT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PAC = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const OUTRO = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

let Vinculo;
beforeAll(() => {
  ({ Vinculo } = iniciarModels());
});

const criar = (extra = {}) =>
  Vinculo.build({ nutricionista_id: NUT, paciente_id: PAC, convidado_por: PAC, ...extra });

describe("validações do Vinculo", () => {
  it("um vínculo normal é válido e nasce pendente", async () => {
    const v = criar();
    expect(await mensagensDeErro(v)).toEqual([]);
    expect(v.status).toBe("pendente");
  });

  it("ninguém se vincula a si próprio", async () => {
    const msgs = await mensagensDeErro(criar({ paciente_id: NUT, convidado_por: NUT }));
    expect(msgs).toContain("Não podes vincular-te a ti próprio");
  });

  it("o convite tem de partir de um dos dois lados", async () => {
    const msgs = await mensagensDeErro(criar({ convidado_por: OUTRO }));
    expect(msgs).toContain("O convite tem de partir de um dos dois lados");
  });

  it("status só aceita pendente ou ativo", async () => {
    expect((await mensagensDeErro(criar({ status: "recusado" }))).length).toBeGreaterThan(0);
    expect(await mensagensDeErro(criar({ status: "ativo" }))).toEqual([]);
  });

  it("os três ids são obrigatórios", async () => {
    for (const campo of ["nutricionista_id", "paciente_id", "convidado_por"]) {
      expect((await mensagensDeErro(criar({ [campo]: null }))).length).toBeGreaterThan(0);
    }
  });
});

describe("métodos do Vinculo", () => {
  it("envolve: só os dois do par", () => {
    const v = criar();
    expect(v.envolve(NUT)).toBe(true);
    expect(v.envolve(PAC)).toBe(true);
    expect(v.envolve(OUTRO)).toBe(false);
    expect(v.envolve(undefined)).toBe(false);
  });

  it("outraParte devolve o outro lado", () => {
    const v = criar();
    expect(v.outraParte(NUT)).toBe(PAC);
    expect(v.outraParte(PAC)).toBe(NUT);
  });

  it("podeAceitar: só o lado que não convidou, e só se estiver pendente", () => {
    const v = criar({ convidado_por: PAC });
    expect(v.podeAceitar(NUT)).toBe(true);
    expect(v.podeAceitar(PAC)).toBe(false);
    expect(v.podeAceitar(OUTRO)).toBe(false);
    expect(criar({ convidado_por: NUT }).podeAceitar(PAC)).toBe(true);
    expect(criar({ convidado_por: NUT }).podeAceitar(NUT)).toBe(false);
    expect(criar({ status: "ativo" }).podeAceitar(NUT)).toBe(false);
  });
});
