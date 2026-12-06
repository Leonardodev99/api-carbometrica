import { describe, it, expect, beforeAll } from "vitest";
import { iniciarModels, mensagensDeErro, UUID } from "../../helpers/models.js";
import { tokenExpoValido, MAX_DISPOSITIVOS } from "../../../src/models/Dispositivo.js";
import { TIPOS_EVENTO } from "../../../src/models/VinculoEvento.js";

const NUT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PAC = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const OUTRO = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

let Dispositivo, VinculoEvento;
beforeAll(() => {
  ({ Dispositivo, VinculoEvento } = iniciarModels());
});

describe("tokenExpoValido", () => {
  it("aceita os dois formatos da Expo", () => {
    expect(tokenExpoValido("ExponentPushToken[abc123]")).toBe(true);
    expect(tokenExpoValido("ExpoPushToken[a-b_C]")).toBe(true);
  });

  it("recusa tudo o resto", () => {
    for (const t of [
      "",
      "abc",
      "ExponentPushToken[]",
      "ExponentPushToken[a b]",
      "ExponentPushToken[a]x",
      "xExponentPushToken[a]",
      "exponentpushtoken[a]",
      "ExponentPushToken[a\n]",
      `ExponentPushToken[${"a".repeat(300)}]`,
      null,
      undefined,
      5,
      [],
      {},
    ]) {
      expect(tokenExpoValido(t), String(t).slice(0, 30)).toBe(false);
    }
  });

  it("o máximo de aparelhos por pessoa é 10", () => {
    expect(MAX_DISPOSITIVOS).toBe(10);
  });
});

describe("validações do Dispositivo", () => {
  it("um aparelho normal é válido (plataforma é opcional)", async () => {
    expect(
      await mensagensDeErro(
        Dispositivo.build({ usuario_id: UUID, token: "ExponentPushToken[abc]" }),
      ),
    ).toEqual([]);
    expect(
      await mensagensDeErro(
        Dispositivo.build({ usuario_id: UUID, token: "ExponentPushToken[abc]", plataforma: "ios" }),
      ),
    ).toEqual([]);
  });

  it("token inválido, plataforma inválida e campos em falta", async () => {
    expect(
      await mensagensDeErro(Dispositivo.build({ usuario_id: UUID, token: "fcm:123" })),
    ).toContain("token de push inválido");
    expect(
      (
        await mensagensDeErro(
          Dispositivo.build({ usuario_id: UUID, token: "ExponentPushToken[a]", plataforma: "web" }),
        )
      ).length,
    ).toBeGreaterThan(0);
    expect(
      (await mensagensDeErro(Dispositivo.build({ token: "ExponentPushToken[a]" }))).length,
    ).toBeGreaterThan(0);
    expect((await mensagensDeErro(Dispositivo.build({ usuario_id: UUID }))).length).toBeGreaterThan(
      0,
    );
  });
});

describe("validações do VinculoEvento", () => {
  const evento = (extra = {}) =>
    VinculoEvento.build({
      vinculo_id: UUID,
      nutricionista_id: NUT,
      paciente_id: PAC,
      tipo: "convite",
      ator_id: PAC,
      ...extra,
    });

  it("um acontecimento normal é válido, para cada tipo", async () => {
    for (const tipo of TIPOS_EVENTO) expect(await mensagensDeErro(evento({ tipo }))).toEqual([]);
  });

  it("os tipos são exatamente estes cinco", () => {
    expect(TIPOS_EVENTO).toEqual(["convite", "aceite", "recusado", "cancelado", "terminado"]);
  });

  it("tipo inválido, ator de fora do par e campos em falta", async () => {
    expect((await mensagensDeErro(evento({ tipo: "apagado" }))).length).toBeGreaterThan(0);
    expect(await mensagensDeErro(evento({ ator_id: OUTRO }))).toContain(
      "O ator tem de ser um dos dois lados do vínculo",
    );
    for (const campo of ["vinculo_id", "nutricionista_id", "paciente_id", "ator_id", "tipo"]) {
      expect((await mensagensDeErro(evento({ [campo]: null }))).length, campo).toBeGreaterThan(0);
    }
  });
});
