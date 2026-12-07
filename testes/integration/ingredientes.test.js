import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import {
  iniciarServidor,
  criarCliente,
  limparBase,
  criarUsuario,
  criarCatalogo,
  vigiarImagens,
  formComImagem,
  fechar,
  Ingrediente,
} from "./helpers/ambiente.js";

let req, ana, rui, nut, adm, cat, feijao;
const imagens = vigiarImagens();
const nomes = (corpo) =>
  (corpo.dados ?? corpo)
    .map((i) => i.nome_principal)
    .sort()
    .join(",");

beforeAll(() => {
  req = criarCliente(iniciarServidor());
});
afterAll(async () => {
  await imagens.limpar();
  await fechar();
});
beforeEach(async () => {
  await limparBase();
  await imagens.limpar();
  ana = await criarUsuario("Ana");
  rui = await criarUsuario("Rui");
  nut = await criarUsuario("Nut", "nutricionista");
  adm = await criarUsuario("Adm", "admin");
  cat = await criarCatalogo();
  feijao = (
    await req("POST", "/ingredientes", {
      token: ana.token,
      json: {
        nome_principal: "Feijão",
        carbo_100g: 20,
        categoria_id: cat.categoria.id,
        proposto_por: rui.usuario.id,
        status: "aprovado",
      },
    })
  ).corpo;
});

describe("propor", () => {
  it("entra como pendente e proposto pelo token (status e proposto_por do cliente ignorados)", () => {
    expect(feijao.status).toBe("pendente");
    expect(feijao.proposto_por).toBe(ana.usuario.id);
  });
});

describe("visibilidade de pendentes", () => {
  it("lista padrão: só aprovados", async () => {
    expect(nomes((await req("GET", "/ingredientes", { token: rui.token })).corpo)).toBe("Arroz");
  });

  it("pendentes: o dono e os curadores veem; outro usuário não", async () => {
    const ver = async (u) =>
      nomes((await req("GET", "/ingredientes?status=pendente", { token: u.token })).corpo);
    expect(await ver(ana)).toBe("Feijão");
    expect(await ver(nut)).toBe("Feijão");
    expect(await ver(adm)).toBe("Feijão");
    expect(await ver(rui)).toBe("");
  });

  it("pesquisa por texto respeita a mesma regra", async () => {
    expect(
      nomes((await req("GET", "/ingredientes?q=feij&status=pendente", { token: rui.token })).corpo),
    ).toBe("");
    expect(
      nomes((await req("GET", "/ingredientes?q=feij&status=pendente", { token: ana.token })).corpo),
    ).toBe("Feijão");
  });

  it("ver/calcular um pendente: estranho 404; dono e curador 200", async () => {
    expect((await req("GET", `/ingredientes/${feijao.id}`, { token: rui.token })).status).toBe(404);
    expect(
      (await req("GET", `/ingredientes/${feijao.id}/calcular?gramas=100`, { token: rui.token }))
        .status,
    ).toBe(404);
    expect((await req("GET", `/ingredientes/${feijao.id}`, { token: ana.token })).status).toBe(200);
    expect((await req("GET", `/ingredientes/${feijao.id}`, { token: nut.token })).status).toBe(200);
    expect(
      (await req("GET", `/ingredientes/${cat.arroz.id}/calcular?gramas=100`, { token: rui.token }))
        .status,
    ).toBe(200);
  });
});

describe("edição", () => {
  it("pendente: dono edita, estranho 404", async () => {
    const e = await req("PUT", `/ingredientes/${feijao.id}`, {
      token: ana.token,
      json: { carbo_100g: 21 },
    });
    expect(Number(e.corpo.carbo_100g)).toBe(21);
    expect(
      (
        await req("PUT", `/ingredientes/${feijao.id}`, {
          token: rui.token,
          json: { carbo_100g: 99 },
        })
      ).status,
    ).toBe(404);
  });

  it("aprovado: só curadores (usuário comum 403)", async () => {
    expect(
      (
        await req("PUT", `/ingredientes/${cat.arroz.id}`, {
          token: rui.token,
          json: { carbo_100g: 99 },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await req("PUT", `/ingredientes/${cat.arroz.id}`, {
          token: nut.token,
          json: { carbo_100g: 29 },
        })
      ).status,
    ).toBe(200);
    expect(Number((await Ingrediente.findByPk(cat.arroz.id)).carbo_100g)).toBe(29);
  });

  it("sinónimos e medidas seguem a mesma regra", async () => {
    const sin = { nome: "Rice", idioma: "en" };
    expect(
      (
        await req("POST", `/ingredientes/${cat.arroz.id}/sinonimos`, {
          token: rui.token,
          json: sin,
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await req("POST", `/ingredientes/${cat.arroz.id}/sinonimos`, {
          token: nut.token,
          json: sin,
        })
      ).status,
    ).toBe(201);
    const med = { descricao: "1 colher", gramas_equivalentes: 15 };
    expect(
      (await req("POST", `/ingredientes/${feijao.id}/medidas`, { token: ana.token, json: med }))
        .status,
    ).toBe(201);
    expect(
      (await req("POST", `/ingredientes/${cat.arroz.id}/medidas`, { token: rui.token, json: med }))
        .status,
    ).toBe(403);
  });
});

describe("curadoria", () => {
  it("usuário comum não aprova nem rejeita", async () => {
    expect(
      (await req("POST", `/ingredientes/${feijao.id}/aprovar`, { token: ana.token, json: {} }))
        .status,
    ).toBe(403);
    expect(
      (
        await req("POST", `/ingredientes/${feijao.id}/rejeitar`, {
          token: ana.token,
          json: { motivo: "x" },
        })
      ).status,
    ).toBe(403);
  });

  it("rejeitar exige motivo; revisor vem do token", async () => {
    expect(
      (await req("POST", `/ingredientes/${feijao.id}/rejeitar`, { token: nut.token, json: {} }))
        .status,
    ).toBe(400);
    const r = await req("POST", `/ingredientes/${feijao.id}/rejeitar`, {
      token: nut.token,
      json: { motivo: "Valor duvidoso", revisor_id: adm.usuario.id },
    });
    expect(r.status).toBe(200);
    expect(r.corpo).toMatchObject({
      status: "rejeitado",
      revisado_por: nut.usuario.id,
      motivo_rejeicao: "Valor duvidoso",
    });
  });

  it("rejeitado: o dono ainda o vê mas não o edita; aprovar limpa o motivo", async () => {
    await req("POST", `/ingredientes/${feijao.id}/rejeitar`, {
      token: nut.token,
      json: { motivo: "Valor duvidoso" },
    });
    expect(
      nomes((await req("GET", "/ingredientes?status=rejeitado", { token: ana.token })).corpo),
    ).toBe("Feijão");
    expect(
      (
        await req("PUT", `/ingredientes/${feijao.id}`, {
          token: ana.token,
          json: { carbo_100g: 22 },
        })
      ).status,
    ).toBe(403);

    const ap = await req("POST", `/ingredientes/${feijao.id}/aprovar`, {
      token: adm.token,
      json: { revisor_id: nut.usuario.id },
    });
    expect(ap.corpo).toMatchObject({
      status: "aprovado",
      revisado_por: adm.usuario.id,
      motivo_rejeicao: null,
    });
    expect(
      (
        await req("PUT", `/ingredientes/${feijao.id}`, {
          token: ana.token,
          json: { carbo_100g: 22 },
        })
      ).status,
    ).toBe(403);
  });
});

describe("resubmeter", () => {
  const rejeitar = () =>
    req("POST", `/ingredientes/${feijao.id}/rejeitar`, {
      token: nut.token,
      json: { motivo: "Valor duvidoso" },
    });
  const resub = (token, json = {}) =>
    req("POST", `/ingredientes/${feijao.id}/resubmeter`, { token, json });

  it("o dono volta a propor: fica pendente, sem revisor nem motivo", async () => {
    await rejeitar();
    const r = await resub(ana.token);
    expect(r.status).toBe(200);
    expect(r.corpo).toMatchObject({
      status: "pendente",
      revisado_por: null,
      motivo_rejeicao: null,
      proposto_por: ana.usuario.id,
    });
    // pendente: o dono volta a poder editar
    expect(
      (
        await req("PUT", `/ingredientes/${feijao.id}`, {
          token: ana.token,
          json: { carbo_100g: 22 },
        })
      ).status,
    ).toBe(200);
  });

  it("aceita correções (só campos permitidos) na mesma operação", async () => {
    await rejeitar();
    const r = await resub(ana.token, {
      carbo_100g: 21,
      status: "aprovado",
      proposto_por: rui.usuario.id,
      revisado_por: adm.usuario.id,
    });
    expect(r.status).toBe(200);
    expect(r.corpo).toMatchObject({
      carbo_100g: 21,
      status: "pendente",
      proposto_por: ana.usuario.id,
      revisado_por: null,
    });
  });

  it("sem corpo também funciona", async () => {
    await rejeitar();
    expect(
      (await req("POST", `/ingredientes/${feijao.id}/resubmeter`, { token: ana.token })).status,
    ).toBe(200);
  });

  it("só o dono: estranho 404, curador 403; admin também não", async () => {
    await rejeitar();
    expect((await resub(rui.token)).status).toBe(404);
    expect((await resub(nut.token)).status).toBe(403);
    expect((await resub(adm.token)).status).toBe(403);
    expect((await Ingrediente.findByPk(feijao.id)).status).toBe("rejeitado");
  });

  it("só se estiver rejeitado: pendente ou aprovado dão 409", async () => {
    expect((await resub(ana.token)).status).toBe(409); // pendente
    await req("POST", `/ingredientes/${feijao.id}/aprovar`, { token: nut.token, json: {} });
    expect((await resub(ana.token)).status).toBe(409); // aprovado
  });

  it("sem login 401; id inexistente 404", async () => {
    expect((await req("POST", `/ingredientes/${feijao.id}/resubmeter`, { json: {} })).status).toBe(
      401,
    );
    expect(
      (await req("POST", "/ingredientes/99999999/resubmeter", { token: ana.token, json: {} }))
        .status,
    ).toBe(404);
  });

  it("colisão com outro aprovado/pendente igual: 409 e continua rejeitado", async () => {
    await rejeitar();
    await req("POST", "/ingredientes", {
      token: rui.token,
      json: { nome_principal: "Feijão", carbo_100g: 20, categoria_id: cat.categoria.id },
    });
    const r = await resub(ana.token);
    expect(r.status).toBe(409);
    const atual = await Ingrediente.findByPk(feijao.id);
    expect(atual.status).toBe("rejeitado");
    expect(atual.motivo_rejeicao).toBe("Valor duvidoso");
  });

  it("correção que dá colisão: 409 sem gravar a correção; correção válida passa", async () => {
    await rejeitar();
    await req("POST", "/ingredientes", {
      token: rui.token,
      json: { nome_principal: "Feijão", carbo_100g: 20, categoria_id: cat.categoria.id },
    });
    const mudar = await resub(ana.token, { nome_principal: "Feijão", carbo_100g: 30 });
    expect(mudar.status).toBe(409);
    expect(Number((await Ingrediente.findByPk(feijao.id)).carbo_100g)).toBe(20);
    expect((await resub(ana.token, { nome_principal: "Feijão preto" })).status).toBe(200);
  });

  it("dados inválidos nas correções: 400 e nada muda", async () => {
    await rejeitar();
    const r = await resub(ana.token, { carbo_100g: -5 });
    expect([400]).toContain(r.status);
    expect((await Ingrediente.findByPk(feijao.id)).status).toBe("rejeitado");
  });

  it("pode ser rejeitado outra vez e voltar a submeter", async () => {
    await rejeitar();
    await resub(ana.token);
    const r2 = await req("POST", `/ingredientes/${feijao.id}/rejeitar`, {
      token: nut.token,
      json: { motivo: "Ainda duvidoso" },
    });
    expect(r2.corpo.motivo_rejeicao).toBe("Ainda duvidoso");
    expect((await resub(ana.token)).status).toBe(200);
  });
});

describe("imagem", () => {
  it("recusados não gravam; curador grava e remove", async () => {
    expect(
      (await req("POST", `/ingredientes/${cat.arroz.id}/imagem`, { form: formComImagem() })).status,
    ).toBe(401);
    expect(
      (
        await req("POST", `/ingredientes/${cat.arroz.id}/imagem`, {
          token: rui.token,
          form: formComImagem(),
        })
      ).status,
    ).toBe(403);
    expect(imagens.novos()).toEqual([]);

    const up = await req("POST", `/ingredientes/${cat.arroz.id}/imagem`, {
      token: nut.token,
      form: formComImagem(),
    });
    expect(up.status).toBe(200);
    expect(up.corpo.imagem_url).not.toBeNull();
    expect(
      (await req("DELETE", `/ingredientes/${cat.arroz.id}/imagem`, { token: rui.token })).status,
    ).toBe(403);
    expect(
      (await req("DELETE", `/ingredientes/${cat.arroz.id}/imagem`, { token: nut.token })).status,
    ).toBe(204);
    expect(imagens.novos()).toEqual([]);
  });
});

describe("apagar", () => {
  it("pendente: só o dono (estranho 404); aprovado: só admin", async () => {
    const meu = (
      await req("POST", "/ingredientes", {
        token: rui.token,
        json: { nome_principal: "Batata", carbo_100g: 17, categoria_id: cat.categoria.id },
      })
    ).corpo;
    expect((await req("DELETE", `/ingredientes/${meu.id}`, { token: ana.token })).status).toBe(404);
    expect((await req("DELETE", `/ingredientes/${meu.id}`, { token: rui.token })).status).toBe(204);
    expect(
      (await req("DELETE", `/ingredientes/${cat.arroz.id}`, { token: rui.token })).status,
    ).toBe(403);
    expect(
      (await req("DELETE", `/ingredientes/${cat.arroz.id}`, { token: adm.token })).status,
    ).toBe(204);
  });
});
