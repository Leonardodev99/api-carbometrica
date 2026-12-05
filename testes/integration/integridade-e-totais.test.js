import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import {
  iniciarServidor,
  criarCliente,
  limparBase,
  criarUsuario,
  criarCatalogo,
  fechar,
  Receita,
  RegistoConsumo,
  Ingrediente,
  CategoriaIngrediente,
  FonteDados,
  UUID_INEXISTENTE,
} from "./helpers/ambiente.js";

let req, ana, rui, adm, cat;

beforeAll(() => {
  req = criarCliente(iniciarServidor());
});
afterAll(fechar);
beforeEach(async () => {
  await limparBase();
  ana = await criarUsuario("Ana");
  rui = await criarUsuario("Rui");
  adm = await criarUsuario("Adm", "admin");
  cat = await criarCatalogo();
});

const num = (v) => Number(v);

describe("totais da receita (recalculados e gravados na base)", () => {
  it("carbo_total e carbo_por_porcao acompanham adicionar, alterar e remover ingredientes", async () => {
    const r = await req("POST", "/receitas", {
      token: ana.token,
      json: { nome: "Arroz", num_porcoes: 2 },
    });
    const id = r.corpo.id;

    const add = await req("POST", `/receitas/${id}/ingredientes`, {
      token: ana.token,
      json: { ingrediente_id: cat.arroz.id, quantidade: 200 },
    });
    expect(add.status).toBe(201);
    expect(num((await Receita.findByPk(id)).carbo_total_g)).toBeCloseTo(56, 1); // 28 g/100 g × 200 g
    expect(num((await Receita.findByPk(id)).carbo_por_porcao_g)).toBeCloseTo(28, 1);

    await req("PUT", `/receitas/${id}/ingredientes/${add.corpo.item.id}`, {
      token: ana.token,
      json: { quantidade: 100 },
    });
    expect(num((await Receita.findByPk(id)).carbo_total_g)).toBeCloseTo(28, 1);

    await req("DELETE", `/receitas/${id}/ingredientes/${add.corpo.item.id}`, { token: ana.token });
    expect(num((await Receita.findByPk(id)).carbo_total_g)).toBe(0);
  });

  it("mudar o número de porções recalcula o carbo por porção", async () => {
    const r = await req("POST", "/receitas", {
      token: ana.token,
      json: { nome: "Arroz", num_porcoes: 2 },
    });
    await req("POST", `/receitas/${r.corpo.id}/ingredientes`, {
      token: ana.token,
      json: { ingrediente_id: cat.arroz.id, quantidade: 200 },
    });
    await req("PUT", `/receitas/${r.corpo.id}`, { token: ana.token, json: { num_porcoes: 4 } });
    expect(num((await Receita.findByPk(r.corpo.id)).carbo_por_porcao_g)).toBeCloseTo(14, 1);
  });

  it("alterar o carbo do ingrediente NÃO muda receitas já gravadas até serem recalculadas", async () => {
    const r = await req("POST", "/receitas", {
      token: ana.token,
      json: { nome: "Arroz", num_porcoes: 1 },
    });
    await req("POST", `/receitas/${r.corpo.id}/ingredientes`, {
      token: ana.token,
      json: { ingrediente_id: cat.arroz.id, quantidade: 100 },
    });
    await Ingrediente.update({ carbo_100g: 50 }, { where: { id: cat.arroz.id } });
    expect(num((await Receita.findByPk(r.corpo.id)).carbo_total_g)).toBeCloseTo(28, 1);
  });
});

describe("consumo com receita", () => {
  it("calcula o carbo pelas porções comidas e guarda na base", async () => {
    const r = await req("POST", "/receitas", {
      token: ana.token,
      json: { nome: "Arroz", num_porcoes: 2 },
    });
    await req("POST", `/receitas/${r.corpo.id}/ingredientes`, {
      token: ana.token,
      json: { ingrediente_id: cat.arroz.id, quantidade: 200 },
    });
    const c = await req("POST", "/consumos", {
      token: ana.token,
      json: { refeicao: "almoco", receita_id: r.corpo.id, porcoes_consumidas: 1 },
    });
    expect(c.status).toBe(201);
    expect(num((await RegistoConsumo.findByPk(c.corpo.registo.id)).carbo_consumido_g)).toBeCloseTo(
      28,
      1,
    );
  });
});

describe("restrições de chave estrangeira (RESTRICT) vistas pela API", () => {
  it("categoria com ingredientes não se apaga (409)", async () => {
    const r = await req("DELETE", `/categorias/${cat.categoria.id}`, { token: adm.token });
    expect(r.status).toBe(409);
    expect(await CategoriaIngrediente.findByPk(cat.categoria.id)).not.toBeNull();
  });

  it("categoria vazia apaga-se", async () => {
    const vazia = await CategoriaIngrediente.create({ nome: "Vazia" });
    expect((await req("DELETE", `/categorias/${vazia.id}`, { token: adm.token })).status).toBe(204);
  });

  it("fonte de dados com ingredientes não se apaga (409)", async () => {
    const r = await req("DELETE", `/fontes-dados/${cat.fonte.id}`, { token: adm.token });
    expect(r.status).toBe(409);
    expect(await FonteDados.findByPk(cat.fonte.id)).not.toBeNull();
  });

  it("ingrediente usado numa receita não se apaga (409)", async () => {
    const r = await req("POST", "/receitas", { token: ana.token, json: { nome: "Arroz" } });
    await req("POST", `/receitas/${r.corpo.id}/ingredientes`, {
      token: ana.token,
      json: { ingrediente_id: cat.arroz.id, quantidade: 100 },
    });
    const del = await req("DELETE", `/ingredientes/${cat.arroz.id}`, { token: adm.token });
    expect(del.status).toBe(409);
    expect(await Ingrediente.findByPk(cat.arroz.id)).not.toBeNull();
  });

  it("referências a registos que não existem → erro tratado, não 500", async () => {
    const a = await req("POST", "/ingredientes", {
      token: ana.token,
      json: { nome_principal: "X", carbo_100g: 1, categoria_id: UUID_INEXISTENTE },
    });
    expect([400, 404, 409, 422]).toContain(a.status);
    const b = await req("POST", "/receitas", { token: ana.token, json: { nome: "Receita R" } });
    const c = await req("POST", `/receitas/${b.corpo.id}/ingredientes`, {
      token: ana.token,
      json: { ingrediente_id: UUID_INEXISTENTE, quantidade: 10 },
    });
    expect([400, 404, 409, 422]).toContain(c.status);
  });
});

describe("unicidade", () => {
  it("sinónimo repetido (mesmo nome e idioma) no mesmo ingrediente → 409", async () => {
    const sin = { nome: "Rice", idioma: "en" };
    expect(
      (
        await req("POST", `/ingredientes/${cat.arroz.id}/sinonimos`, {
          token: adm.token,
          json: sin,
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await req("POST", `/ingredientes/${cat.arroz.id}/sinonimos`, {
          token: adm.token,
          json: sin,
        })
      ).status,
    ).toBe(409);
  });

  it("medida caseira repetida no mesmo ingrediente → 409", async () => {
    const med = { descricao: "1 colher", gramas_equivalentes: 15 };
    expect(
      (await req("POST", `/ingredientes/${cat.arroz.id}/medidas`, { token: adm.token, json: med }))
        .status,
    ).toBe(201);
    expect(
      (await req("POST", `/ingredientes/${cat.arroz.id}/medidas`, { token: adm.token, json: med }))
        .status,
    ).toBe(409);
  });

  it("categoria com nome repetido → 409", async () => {
    expect(
      (await req("POST", "/categorias", { token: adm.token, json: { nome: "Cereais" } })).status,
    ).toBe(409);
  });
});

describe("ingredientes duplicados (índice único: nome + estado + fonte)", () => {
  const corpo = (extra = {}) => ({
    nome_principal: "Arroz",
    estado: "cozido",
    carbo_100g: 28,
    categoria_id: cat.categoria.id,
    fonte_dados_id: cat.fonte.id,
    ...extra,
  });
  const criar = (quem, extra) =>
    req("POST", "/ingredientes", { token: quem.token, json: corpo(extra) });

  it("mesmo nome, estado e fonte → 409 com mensagem clara; só fica um na base", async () => {
    const r = await criar(adm);
    expect(r.status).toBe(409);
    expect(r.corpo.erro).toMatch(/Já existe um ingrediente com este nome e estado nesta fonte/);
    expect(await Ingrediente.count({ where: { nome_principal: "Arroz" } })).toBe(1);
  });

  it("não distingue maiúsculas nem espaços à volta do nome", async () => {
    expect((await criar(adm, { nome_principal: "ARROZ" })).status).toBe(409);
    expect((await criar(adm, { nome_principal: "  arroz  " })).status).toBe(409);
  });

  it("estado diferente é outro ingrediente", async () => {
    expect((await criar(adm, { estado: "cru", carbo_100g: 80 })).status).toBe(201);
  });

  it("fonte diferente é outro ingrediente", async () => {
    const outra = await FonteDados.create({ nome: "Outra fonte", nivel_confianca: "medio" });
    expect((await criar(adm, { fonte_dados_id: outra.id })).status).toBe(201);
  });

  it("sem fonte também conta: dois propostos iguais sem fonte → 409 (o NULL não escapa)", async () => {
    const sem = { fonte_dados_id: undefined, nome_principal: "Funji" };
    expect((await criar(ana, sem)).status).toBe(201);
    expect((await criar(rui, sem)).status).toBe(409);
  });

  it("um pendente de outra pessoa também bloqueia (não se propõe o que já foi proposto)", async () => {
    const sem = { fonte_dados_id: undefined, nome_principal: "Batata" };
    const r1 = await criar(ana, sem);
    expect(r1.corpo.status).toBe("pendente");
    expect((await criar(rui, sem)).status).toBe(409);
  });

  it("editar o nome para um que já existe → 409", async () => {
    const outro = (await criar(adm, { nome_principal: "Massa" })).corpo;
    const r = await req("PUT", `/ingredientes/${outro.id}`, {
      token: adm.token,
      json: { nome_principal: "Arroz" },
    });
    expect(r.status).toBe(409);
    expect((await Ingrediente.findByPk(outro.id)).nome_principal).toBe("Massa");
  });

  it("um rejeitado NÃO bloqueia: pode voltar a propor-se o ingrediente corrigido", async () => {
    const sem = { fonte_dados_id: undefined, nome_principal: "Inhame" };
    const velho = (await criar(ana, sem)).corpo;
    const nut = await criarUsuario("Nut", "nutricionista");
    expect(
      (
        await req("POST", `/ingredientes/${velho.id}/rejeitar`, {
          token: nut.token,
          json: { motivo: "Valor errado" },
        })
      ).status,
    ).toBe(200);

    const novo = await criar(ana, { ...sem, carbo_100g: 24 });
    expect(novo.status).toBe(201);
    expect(await Ingrediente.count({ where: { nome_principal: "Inhame" } })).toBe(2);
  });

  it("e aprovar o rejeitado antigo, havendo já outro igual ativo, → 409", async () => {
    const sem = { fonte_dados_id: undefined, nome_principal: "Inhame" };
    const velho = (await criar(ana, sem)).corpo;
    const nut = await criarUsuario("Nut", "nutricionista");
    await req("POST", `/ingredientes/${velho.id}/rejeitar`, {
      token: nut.token,
      json: { motivo: "Valor errado" },
    });
    await criar(ana, sem);
    const r = await req("POST", `/ingredientes/${velho.id}/aprovar`, {
      token: nut.token,
      json: {},
    });
    expect(r.status).toBe(409);
    expect((await Ingrediente.findByPk(velho.id)).status).toBe("rejeitado");
  });

  it("rejeitar um ingrediente liberta o nome; apagar também", async () => {
    const meu = (await criar(ana, { fonte_dados_id: undefined, nome_principal: "Taro" })).corpo;
    expect((await req("DELETE", `/ingredientes/${meu.id}`, { token: ana.token })).status).toBe(204);
    expect((await criar(rui, { fonte_dados_id: undefined, nome_principal: "Taro" })).status).toBe(
      201,
    );
  });

  it("a coluna calculada não aparece nas respostas", async () => {
    const r = await req("GET", `/ingredientes/${cat.arroz.id}`, { token: ana.token });
    expect(JSON.stringify(r.corpo)).not.toContain("chave_duplicado");
  });
});
