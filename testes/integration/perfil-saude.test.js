import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import {
  iniciarServidor,
  criarCliente,
  limparBase,
  criarUsuario,
  fechar,
  PerfilSaude,
} from "./helpers/ambiente.js";

let req, ana, rui, nut, adm, bia;
const put = (alvo, quem, json) =>
  req("PUT", `/users/${alvo.usuario.id}/perfil`, { token: quem.token, json });

beforeAll(() => {
  req = criarCliente(iniciarServidor());
});
afterAll(fechar);
beforeEach(async () => {
  await limparBase();
  [ana, rui, nut, adm, bia] = [
    await criarUsuario("Ana"),
    await criarUsuario("Rui"),
    await criarUsuario("Nut", "nutricionista"),
    await criarUsuario("Adm", "admin"),
    await criarUsuario("Bia"),
  ];
});

describe("definido_por é decidido pelo servidor", () => {
  it("usuário comum nunca consegue 'medico', nem ao criar nem ao atualizar", async () => {
    const a = await put(ana, ana, {
      meta_carbo_dia_g: 150,
      meta_carbo_refeicao_g: 45,
      definido_por: "medico",
    });
    expect(a.status).toBe(201);
    expect(a.corpo.definido_por).toBe("proprio");
    const b = await put(ana, ana, { peso_kg: 70, definido_por: "medico" });
    expect(b.status).toBe(200);
    expect(b.corpo.definido_por).toBe("proprio");
    expect((await put(rui, rui, { peso_kg: 80, definido_por: "medico" })).corpo.definido_por).toBe(
      "proprio",
    );
  });

  it("admin define as metas de outra pessoa → 'medico'", async () => {
    await put(rui, rui, { peso_kg: 80 });
    const r = await put(rui, adm, { meta_carbo_dia_g: 180, meta_carbo_refeicao_g: 50 });
    expect(r.status).toBe(200);
    expect(r.corpo.definido_por).toBe("medico");
  });

  it("a própria pessoa mexer noutros campos, ou reenviar as MESMAS metas, mantém 'medico'", async () => {
    await put(rui, adm, { meta_carbo_dia_g: 180, meta_carbo_refeicao_g: 50 });
    expect((await put(rui, rui, { peso_kg: 79 })).corpo.definido_por).toBe("medico");
    expect(
      (await put(rui, rui, { meta_carbo_dia_g: "180", meta_carbo_refeicao_g: 50.0, peso_kg: 78 }))
        .corpo.definido_por,
    ).toBe("medico");
  });

  it("mudar uma meta pela própria pessoa → 'proprio'; o admin mexer só no peso não altera a origem", async () => {
    await put(rui, adm, { meta_carbo_dia_g: 180, meta_carbo_refeicao_g: 50 });
    expect((await put(rui, rui, { meta_carbo_dia_g: 170 })).corpo.definido_por).toBe("proprio");
    expect((await put(rui, adm, { peso_kg: 77 })).corpo.definido_por).toBe("proprio");
    expect((await put(rui, adm, { meta_carbo_refeicao_g: 40 })).corpo.definido_por).toBe("medico");
  });

  it("perfil criado pelo admin sem metas fica 'proprio'; ao definir metas passa a 'medico'", async () => {
    const c = await put(bia, adm, { tipo_diabetes: "tipo_2" });
    expect(c.status).toBe(201);
    expect(c.corpo.definido_por).toBe("proprio");
    expect((await put(bia, adm, { meta_carbo_dia_g: 200 })).corpo.definido_por).toBe("medico");
  });

  it("nutricionista/admin a editar as SUAS metas → 'proprio'", async () => {
    expect((await put(nut, nut, { meta_carbo_dia_g: 160 })).corpo.definido_por).toBe("proprio");
    expect((await put(adm, adm, { meta_carbo_dia_g: 190 })).corpo.definido_por).toBe("proprio");
  });

  it("o valor fica mesmo gravado na base (coluna ENUM)", async () => {
    await put(rui, adm, { meta_carbo_dia_g: 180 });
    expect(
      (await PerfilSaude.findOne({ where: { usuario_id: rui.usuario.id } })).definido_por,
    ).toBe("medico");
  });
});

describe("acesso ao perfil de outros", () => {
  it("nutricionista e outro usuário não editam o da Ana (403); metas intactas", async () => {
    await put(ana, ana, { meta_carbo_dia_g: 150 });
    expect((await put(ana, nut, { meta_carbo_dia_g: 100 })).status).toBe(403);
    expect((await put(ana, rui, { meta_carbo_dia_g: 100 })).status).toBe(403);
    expect(
      Number(
        (await PerfilSaude.findOne({ where: { usuario_id: ana.usuario.id } })).meta_carbo_dia_g,
      ),
    ).toBe(150);
  });

  it("meta inválida → 400", async () => {
    expect((await put(ana, ana, { meta_carbo_dia_g: -5 })).status).toBe(400);
  });
});
