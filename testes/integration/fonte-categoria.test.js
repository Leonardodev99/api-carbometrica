import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import {
  iniciarServidor,
  criarCliente,
  limparBase,
  criarUsuario,
  fechar,
  CategoriaIngrediente,
  Ingrediente,
  IngredienteSinonimo,
  UUID_INEXISTENTE,
} from "./helpers/ambiente.js";

let req, ana, nut, adm, fonte;

const CSV = [
  "nome_principal;estado;carbo_100g;fibra_100g;indice_glicemico;origem_angola;categoria;sinonimos",
  "Mandioca;cozido;38,1;1,8;46;Sim;Tubérculos;kassawa:kimbundu|macaxeira",
  "Arroz;cozido;28;0,4;73;Não;Cereais;",
  "Funji;cozido;30;1;;sim;Cereais;",
  "Linha má;cozido;abc;;;sim;Cereais;",
  "Sem categoria;cozido;10;;;sim;Inexistente;",
].join("\n");

const formCsv = (texto = CSV, tipo = "text/csv", nome = "i.csv") => {
  const f = new FormData();
  f.append("ficheiro", new Blob([texto], { type: tipo }), nome);
  return f;
};

beforeAll(() => {
  req = criarCliente(iniciarServidor());
});
afterAll(fechar);
beforeEach(async () => {
  await limparBase();
  ana = await criarUsuario("Ana");
  nut = await criarUsuario("Nut", "nutricionista");
  adm = await criarUsuario("Adm", "admin");
  fonte = (
    await req("POST", "/fontes-dados", {
      token: adm.token,
      json: { nome: "Tabela Angola", nivel_confianca: "alto" },
    })
  ).corpo;
  await CategoriaIngrediente.bulkCreate([{ nome: "Tubérculos" }, { nome: "Cereais" }]);
});

describe("fontes de dados", () => {
  it("todos leem; só admin cria, edita e apaga", async () => {
    expect((await req("GET", "/fontes-dados")).status).toBe(401);
    expect((await req("GET", "/fontes-dados", { token: ana.token })).status).toBe(200);
    expect(
      (await req("POST", "/fontes-dados", { token: ana.token, json: { nome: "X" } })).status,
    ).toBe(403);
    expect(
      (await req("POST", "/fontes-dados", { token: nut.token, json: { nome: "X" } })).status,
    ).toBe(403);
    expect(
      (await req("PUT", `/fontes-dados/${fonte.id}`, { token: ana.token, json: { ano: 2020 } }))
        .status,
    ).toBe(403);
    expect(
      (await req("PUT", `/fontes-dados/${fonte.id}`, { token: adm.token, json: { ano: 2020 } }))
        .status,
    ).toBe(200);
    expect((await req("DELETE", `/fontes-dados/${fonte.id}`, { token: ana.token })).status).toBe(
      403,
    );
  });
});

describe("categorias", () => {
  it("todos leem; só admin escreve; nome repetido → 409", async () => {
    expect((await req("GET", "/categorias", { token: ana.token })).status).toBe(200);
    expect(
      (await req("POST", "/categorias", { token: ana.token, json: { nome: "Frutas" } })).status,
    ).toBe(403);
    expect(
      (await req("POST", "/categorias", { token: nut.token, json: { nome: "Frutas" } })).status,
    ).toBe(403);
    const c = await req("POST", "/categorias", { token: adm.token, json: { nome: "Frutas" } });
    expect(c.status).toBe(201);
    expect(
      (await req("POST", "/categorias", { token: adm.token, json: { nome: "Frutas" } })).status,
    ).toBe(409);
    expect(
      (await req("PUT", `/categorias/${c.corpo.id}`, { token: ana.token, json: { nome: "Z" } }))
        .status,
    ).toBe(403);
    expect(
      (
        await req("PUT", `/categorias/${c.corpo.id}`, {
          token: adm.token,
          json: { nome: "Frutas frescas" },
        })
      ).status,
    ).toBe(200);
    expect((await req("DELETE", `/categorias/${c.corpo.id}`, { token: ana.token })).status).toBe(
      403,
    );
    expect((await req("DELETE", `/categorias/${c.corpo.id}`, { token: adm.token })).status).toBe(
      204,
    );
  });
});

describe("importar CSV", () => {
  const importar = (quem, opcoes = {}, alvo = fonte.id, form = formCsv()) =>
    req("POST", `/fontes-dados/${alvo}/importar${opcoes.simular ? "?simular=true" : ""}`, {
      token: quem?.token,
      form,
    });

  it("sem token 401; usuário comum e nutricionista 403", async () => {
    expect((await importar(null)).status).toBe(401);
    expect((await importar(ana, { simular: true })).status).toBe(403);
    expect((await importar(nut, { simular: true })).status).toBe(403);
  });

  it("simular valida tudo sem gravar nada", async () => {
    const r = await importar(adm, { simular: true });
    expect(r.status).toBe(200);
    expect(await Ingrediente.count()).toBe(0);
  });

  it("importa as linhas válidas, reporta as inválidas e grava o revisor do token", async () => {
    const r = await importar(adm);
    expect(r.status).toBe(200);
    expect(r.corpo.criados).toBe(3);
    expect(JSON.stringify(r.corpo)).toMatch(/carbo_100g inválido/);
    expect(JSON.stringify(r.corpo)).toMatch(/Inexistente/);

    const mandioca = await Ingrediente.findOne({ where: { nome_principal: "Mandioca" } });
    expect(mandioca.status).toBe("aprovado");
    expect(Number(mandioca.carbo_100g)).toBeCloseTo(38.1, 2); // vírgula decimal
    expect(mandioca.origem_angola).toBeTruthy();
    expect(mandioca.revisado_por).toBe(adm.usuario.id);
    expect(mandioca.fonte_dados_id).toBe(fonte.id);
    expect(await IngredienteSinonimo.count({ where: { ingrediente_id: mandioca.id } })).toBe(2);
  });

  it("importar duas vezes não duplica (ignora o que já existe na fonte)", async () => {
    await importar(adm);
    const segunda = await importar(adm);
    expect(segunda.status).toBe(422); // nada criado e só as 2 linhas más com erro: 422 por desenho
    expect(segunda.corpo.criados).toBe(0);
    expect(segunda.corpo.ignorados).toHaveLength(3);
    expect(await Ingrediente.count()).toBe(3);
  });

  it("fonte inexistente → 404; ficheiro que não é CSV → 400; sem ficheiro → 400", async () => {
    expect((await importar(adm, {}, UUID_INEXISTENTE)).status).toBe(404);
    expect(
      (await importar(adm, {}, fonte.id, formCsv(CSV, "application/pdf", "i.pdf"))).status,
    ).toBe(400);
    expect(
      (
        await req("POST", `/fontes-dados/${fonte.id}/importar`, {
          token: adm.token,
          form: new FormData(),
        })
      ).status,
    ).toBe(400);
  });

  it("CSV sem as colunas obrigatórias → 400 e nada gravado", async () => {
    const r = await importar(adm, {}, fonte.id, formCsv("nome_principal;fibra_100g\nArroz;1"));
    expect(r.status).toBe(400);
    expect(await Ingrediente.count()).toBe(0);
  });
});
