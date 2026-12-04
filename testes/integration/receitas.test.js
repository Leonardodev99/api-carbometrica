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
  Receita,
  Ingrediente,
} from "./helpers/ambiente.js";

let req, ana, rui, cat, r1;
const imagens = vigiarImagens();
const nomes = (corpo) =>
  corpo.dados
    .map((r) => r.nome)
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
  cat = await criarCatalogo();
  r1 = (
    await req("POST", "/receitas", {
      token: ana.token,
      json: { nome: "Arroz de Ana", num_porcoes: 2, usuario_id: rui.usuario.id, publica: true },
    })
  ).corpo;
  // uma receita só pode ser publicada com pelo menos um ingrediente
  const funji = await Ingrediente.create({
    nome_principal: "Funji",
    estado: "cozido",
    carbo_100g: 30,
    categoria_id: cat.categoria.id,
    status: "aprovado",
  });
  await req("POST", `/receitas/${r1.id}/ingredientes`, {
    token: ana.token,
    json: { ingrediente_id: funji.id, quantidade: 100 },
  });
});

describe("criar e privacidade", () => {
  it("nome é obrigatório", async () => {
    expect((await req("POST", "/receitas", { token: ana.token, json: {} })).status).toBe(400);
  });

  it("nasce privada e da autora, mesmo que o cliente peça outra coisa", async () => {
    expect(r1.usuario_id).toBe(ana.usuario.id);
    expect(r1.publica).toBe(false);
  });

  it("privada: só a autora a vê, lista e edita; para o estranho é 404", async () => {
    expect(nomes((await req("GET", "/receitas", { token: rui.token })).corpo)).toBe("");
    expect(nomes((await req("GET", "/receitas", { token: ana.token })).corpo)).toBe("Arroz de Ana");
    expect((await req("GET", `/receitas/${r1.id}`, { token: rui.token })).status).toBe(404);
    expect(
      (await req("PUT", `/receitas/${r1.id}`, { token: rui.token, json: { nome: "Hack" } })).status,
    ).toBe(404);
    expect((await req("GET", `/receitas/${r1.id}`, { token: ana.token })).corpo).toHaveProperty(
      "percentagem_da_meta",
    );
  });

  it("a autora edita; usuario_id no corpo é ignorado", async () => {
    const r = await req("PUT", `/receitas/${r1.id}`, {
      token: ana.token,
      json: { nome: "Arroz Ana", usuario_id: rui.usuario.id },
    });
    expect(r.status).toBe(200);
    expect(r.corpo.nome).toBe("Arroz Ana");
    expect(r.corpo.usuario_id).toBe(ana.usuario.id);
  });
});

describe("publicar", () => {
  it("receita sem ingredientes não pode ser pública", async () => {
    const vazia = (
      await req("POST", "/receitas", { token: ana.token, json: { nome: "Receita vazia" } })
    ).corpo;
    const r = await req("POST", `/receitas/${vazia.id}/publicar`, { token: ana.token });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect((await Receita.findByPk(vazia.id)).publica).toBe(false);
  });

  it("só a autora publica; depois o estranho vê mas não altera (403)", async () => {
    expect((await req("POST", `/receitas/${r1.id}/publicar`, { token: rui.token })).status).toBe(
      404,
    );
    expect(
      (await req("POST", `/receitas/${r1.id}/publicar`, { token: ana.token })).corpo.publica,
    ).toBe(true);

    expect(nomes((await req("GET", "/receitas", { token: rui.token })).corpo)).toBe("Arroz de Ana");
    expect(nomes((await req("GET", "/receitas?minhas=true", { token: rui.token })).corpo)).toBe("");
    expect((await req("GET", `/receitas/${r1.id}`, { token: rui.token })).status).toBe(200);
    expect(
      (await req("PUT", `/receitas/${r1.id}`, { token: rui.token, json: { nome: "Hack" } })).status,
    ).toBe(403);
    expect((await req("DELETE", `/receitas/${r1.id}`, { token: rui.token })).status).toBe(403);
    expect((await Receita.findByPk(r1.id)).nome).toBe("Arroz de Ana");
  });
});

describe("ingredientes da receita", () => {
  it("autora adiciona/altera/remove; outros não (404 privada, 403 pública)", async () => {
    const add = await req("POST", `/receitas/${r1.id}/ingredientes`, {
      token: ana.token,
      json: { ingrediente_id: cat.arroz.id, quantidade: 200 },
    });
    expect(add.status).toBe(201);
    expect(Number(add.corpo.receita.carbo_total_g)).toBeGreaterThan(0);

    expect(
      (
        await req("POST", `/receitas/${r1.id}/ingredientes`, {
          token: rui.token,
          json: { ingrediente_id: cat.arroz.id, quantidade: 1 },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await req("PUT", `/receitas/${r1.id}/ingredientes/${add.corpo.item.id}`, {
          token: ana.token,
          json: { quantidade: 100 },
        })
      ).status,
    ).toBe(200);

    await req("POST", `/receitas/${r1.id}/publicar`, { token: ana.token });
    expect(
      (
        await req("DELETE", `/receitas/${r1.id}/ingredientes/${add.corpo.item.id}`, {
          token: rui.token,
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await req("DELETE", `/receitas/${r1.id}/ingredientes/${add.corpo.item.id}`, {
          token: ana.token,
        })
      ).status,
    ).toBe(200);
  });
});

describe("duplicar", () => {
  it("pública: o estranho fica com a sua cópia privada", async () => {
    await req("POST", `/receitas/${r1.id}/publicar`, { token: ana.token });
    const c = await req("POST", `/receitas/${r1.id}/duplicar`, { token: rui.token });
    expect(c.status).toBe(201);
    expect(c.corpo.usuario_id).toBe(rui.usuario.id);
    expect(c.corpo.publica).toBe(false);
  });

  it("privada: o estranho → 404; a autora consegue", async () => {
    expect((await req("POST", `/receitas/${r1.id}/duplicar`, { token: rui.token })).status).toBe(
      404,
    );
    expect((await req("POST", `/receitas/${r1.id}/duplicar`, { token: ana.token })).status).toBe(
      201,
    );
  });
});

describe("imagem da receita", () => {
  beforeEach(() => req("POST", `/receitas/${r1.id}/publicar`, { token: ana.token }));

  it("pedidos recusados (sem token, estranho) não gravam ficheiros", async () => {
    expect((await req("POST", `/receitas/${r1.id}/imagem`, { form: formComImagem() })).status).toBe(
      401,
    );
    expect(
      (await req("POST", `/receitas/${r1.id}/imagem`, { token: rui.token, form: formComImagem() }))
        .status,
    ).toBe(403);
    expect(imagens.novos()).toEqual([]);
  });

  it("a autora envia, o URL é público, e apagar a receita apaga o ficheiro", async () => {
    const up = await req("POST", `/receitas/${r1.id}/imagem`, {
      token: ana.token,
      form: formComImagem(),
    });
    expect(up.status).toBe(200);
    expect(up.corpo.imagem_url.startsWith(process.env.BASE_URL + "/images/")).toBe(true);
    expect(imagens.novos()).toHaveLength(1);

    const pub = await fetch(up.corpo.imagem_url);
    expect(pub.status).toBe(200);
    expect(pub.headers.get("content-type")).toBe("image/png");

    expect((await req("DELETE", `/receitas/${r1.id}`, { token: ana.token })).status).toBe(204);
    expect(imagens.novos()).toEqual([]);
    expect((await req("DELETE", `/receitas/${r1.id}`, { token: ana.token })).status).toBe(404);
  });

  it("ficheiro que diz ser PNG mas não é → recusado e nada fica no disco", async () => {
    const r = await req("POST", `/receitas/${r1.id}/imagem`, {
      token: ana.token,
      form: formComImagem("imagem", Buffer.from("isto é texto, não imagem!!"), "image/png"),
    });
    expect(r.status).toBe(400);
    expect(imagens.novos()).toEqual([]);
  });

  it("apagar a imagem: estranho 403, autora 204", async () => {
    await req("POST", `/receitas/${r1.id}/imagem`, { token: ana.token, form: formComImagem() });
    expect((await req("DELETE", `/receitas/${r1.id}/imagem`, { token: rui.token })).status).toBe(
      403,
    );
    expect((await req("DELETE", `/receitas/${r1.id}/imagem`, { token: ana.token })).status).toBe(
      204,
    );
    expect(imagens.novos()).toEqual([]);
  });
});
