import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import {
  iniciarServidor,
  criarCliente,
  limparBase,
  criarUsuario,
  fechar,
  CategoriaIngrediente,
  FonteDados,
  Ingrediente,
  Usuario,
  UUID_INEXISTENTE,
} from "./helpers/ambiente.js";

let req, ana, adm;
beforeAll(() => {
  req = criarCliente(iniciarServidor());
});
afterAll(fechar);
beforeEach(async () => {
  await limparBase();
  ana = await criarUsuario("Ana");
  adm = await criarUsuario("Adm", "admin");
});

const nome = (i) => `Pessoa${String(i).padStart(3, "0")}`;

// percorre todas as páginas e junta os ids por ordem
async function todasAsPaginas(rota, token, limit) {
  const ids = [];
  for (let pagina = 1; ; pagina++) {
    const r = await req("GET", `${rota}?page=${pagina}&limit=${limit}`, { token });
    expect(r.status).toBe(200);
    ids.push(...r.corpo.dados.map((d) => d.id));
    if (pagina >= r.corpo.paginas) return { ids, ultima: r.corpo };
  }
}

describe("paginação de GET /users", () => {
  const pedir = (qs = "", token = adm.token) => req("GET", `/users${qs}`, { token });

  it("continua só para admin (403 para os outros, 401 sem token)", async () => {
    expect((await pedir("", ana.token)).status).toBe(403);
    expect((await pedir("?page=2&limit=1", ana.token)).status).toBe(403);
    expect((await req("GET", "/users")).status).toBe(401);
  });

  it("responde { total, pagina, paginas, dados }, 20 por página por omissão", async () => {
    for (let i = 0; i < 43; i++) await criarUsuario(nome(i)); // + Ana e Adm = 45
    const r = await pedir();
    expect(r.status).toBe(200);
    expect(Object.keys(r.corpo).sort()).toEqual(["dados", "pagina", "paginas", "total"]);
    expect(r.corpo).toMatchObject({ total: 45, pagina: 1, paginas: 3 });
    expect(r.corpo.dados).toHaveLength(20);
    expect((await pedir("?page=3")).corpo.dados).toHaveLength(5);
  });

  it("os mais recentes primeiro; as páginas juntas dão todos, sem repetidos nem buracos", async () => {
    // datas distintas: a ordem esperada é a da data, do mais recente para o mais antigo
    const criados = [];
    for (let i = 0; i < 25; i++) {
      criados.push(
        (await criarUsuario(nome(i), "usuario", { criado_em: new Date(Date.UTC(2026, 0, 1 + i)) }))
          .usuario.id,
      );
    }
    const { ids } = await todasAsPaginas("/users", adm.token, 7);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(27); // 25 + Ana + Adm
    const dosCriados = ids.filter((id) => criados.includes(id));
    expect(dosCriados).toEqual([...criados].reverse());
  });

  it("contas criadas no mesmo instante: a ordem é estável (desempate pelo id) e nenhuma se perde", async () => {
    const instante = new Date(Date.UTC(2026, 5, 1));
    const iguais = [];
    for (let i = 0; i < 30; i++)
      iguais.push((await criarUsuario(nome(i), "usuario", { criado_em: instante })).usuario.id);
    const { ids } = await todasAsPaginas("/users", adm.token, 4);
    expect(new Set(ids).size).toBe(ids.length);
    const empatados = ids.filter((id) => iguais.includes(id));
    expect(empatados).toEqual([...iguais].sort());
  });

  it("nunca expõe senha_hash nem token_versao, em nenhuma página", async () => {
    for (let i = 0; i < 5; i++) await criarUsuario(nome(i));
    for (const qs of ["", "?limit=2", "?limit=2&page=2"]) {
      const texto = JSON.stringify((await pedir(qs)).corpo);
      expect(texto).not.toContain("senha_hash");
      expect(texto).not.toContain("token_versao");
    }
  });

  it("limit nunca passa de 100, mesmo pedindo mais", async () => {
    await Usuario.bulkCreate(
      Array.from({ length: 105 }, (_, i) => ({
        nome: nome(i),
        email: `${nome(i).toLowerCase()}@massa.com`,
        senha_hash: "x",
        papel: "usuario",
        email_confirmado_em: new Date(),
      })),
    );
    const r = await pedir("?limit=1000");
    expect(r.corpo).toMatchObject({ total: 107, paginas: 2 });
    expect(r.corpo.dados).toHaveLength(100);
    expect((await pedir("?limit=1000&page=2")).corpo.dados).toHaveLength(7);
  });

  it("limit tem máximo 100; valores inválidos voltam ao padrão; página para lá do fim é vazia", async () => {
    for (let i = 0; i < 4; i++) await criarUsuario(nome(i));
    expect((await pedir("?limit=1000")).corpo).toMatchObject({ total: 6, paginas: 1 });
    expect((await pedir("?limit=1")).corpo.dados).toHaveLength(1);
    expect((await pedir("?limit=1")).corpo.paginas).toBe(6);
    expect((await pedir("?limit=-5")).corpo.dados).toHaveLength(1);
    for (const qs of ["?page=abc", "?limit=abc", "?page=0", "?limit=0", "?page=-3"]) {
      const r = await pedir(qs);
      expect(r.status).toBe(200);
      expect(r.corpo.total).toBe(6);
    }
    const alem = await pedir("?page=50");
    expect(alem.status).toBe(200);
    expect(alem.corpo).toMatchObject({ total: 6, pagina: 50, dados: [] });
    expect((await pedir("?page=99999999999999999999")).status).toBe(200);
  });
});

describe("paginação de GET /categorias/:id/ingredientes", () => {
  let categoria, outra, fonte;
  const pedir = (qs = "", id = categoria.id, token = ana.token) =>
    req("GET", `/categorias/${id}/ingredientes${qs}`, { token });
  const ingrediente = (n, extra = {}) =>
    Ingrediente.create({
      nome_principal: n,
      estado: "cru",
      carbo_100g: 10,
      categoria_id: categoria.id,
      fonte_dados_id: fonte.id,
      status: "aprovado",
      ...extra,
    });
  const muitos = async (n, extra) => {
    for (let i = 0; i < n; i++) await ingrediente(`Ingr ${String(i).padStart(3, "0")}`, extra);
  };

  beforeEach(async () => {
    categoria = await CategoriaIngrediente.create({ nome: "Cereais" });
    outra = await CategoriaIngrediente.create({ nome: "Frutas" });
    fonte = await FonteDados.create({ nome: "Fonte", nivel_confianca: "alto" });
  });

  it("401 sem token e 404 para categoria inexistente", async () => {
    expect((await req("GET", `/categorias/${categoria.id}/ingredientes`)).status).toBe(401);
    expect((await pedir("", UUID_INEXISTENTE)).status).toBe(404);
    expect((await pedir("?page=2", UUID_INEXISTENTE)).status).toBe(404);
  });

  it("responde { total, pagina, paginas, dados }, 20 por página por omissão", async () => {
    await muitos(45);
    const r = await pedir();
    expect(r.status).toBe(200);
    expect(Object.keys(r.corpo).sort()).toEqual(["dados", "pagina", "paginas", "total"]);
    expect(r.corpo).toMatchObject({ total: 45, pagina: 1, paginas: 3 });
    expect(r.corpo.dados).toHaveLength(20);
    expect(r.corpo.dados[0]).toMatchObject({ nome_principal: "Ingr 000", estado: "cru" });
    expect((await pedir("?page=3")).corpo.dados).toHaveLength(5);
  });

  it("só aprovados e só desta categoria: o total não conta o resto", async () => {
    await muitos(3);
    await ingrediente("Pendente", { status: "pendente" });
    await ingrediente("Rejeitado", { status: "rejeitado" });
    await ingrediente("De outra categoria", { categoria_id: outra.id });
    const r = await pedir();
    expect(r.corpo.total).toBe(3);
    expect(r.corpo.dados.map((i) => i.nome_principal)).toEqual([
      "Ingr 000",
      "Ingr 001",
      "Ingr 002",
    ]);
    expect((await pedir("", outra.id)).corpo.dados.map((i) => i.nome_principal)).toEqual([
      "De outra categoria",
    ]);
  });

  it("ordem alfabética; as páginas juntas dão todos, sem repetidos nem buracos", async () => {
    await muitos(30);
    const { ids } = await todasAsPaginas(`/categorias/${categoria.id}/ingredientes`, ana.token, 7);
    expect(ids).toHaveLength(30);
    expect(new Set(ids).size).toBe(30);
    const todos = (await pedir("?limit=100")).corpo.dados.map((i) => i.nome_principal);
    expect(todos).toEqual([...todos].sort());
  });

  it("o mesmo nome em vários estados: ordem estável entre páginas (desempate pelo id)", async () => {
    const estados = ["cru", "cozido", "seco", "frito"];
    const esperados = [];
    for (let n = 0; n < 8; n++) {
      for (const estado of estados)
        esperados.push((await ingrediente(`Arroz ${n}`, { estado })).id);
    }
    const { ids } = await todasAsPaginas(`/categorias/${categoria.id}/ingredientes`, ana.token, 3);
    expect(new Set(ids).size).toBe(32);
    // dentro de cada nome (4 seguidos), os ids vêm por ordem crescente
    for (let g = 0; g < 8; g++) {
      const grupo = ids.slice(g * 4, g * 4 + 4);
      expect(grupo).toEqual([...grupo].sort());
      expect(new Set(grupo)).toEqual(new Set(esperados.slice(g * 4, g * 4 + 4)));
    }
  });

  it("categoria sem ingredientes: lista vazia com total 0", async () => {
    const r = await pedir("", outra.id);
    expect(r.status).toBe(200);
    expect(r.corpo).toEqual({ total: 0, pagina: 1, paginas: 0, dados: [] });
  });

  it("limit nunca passa de 100, mesmo pedindo mais", async () => {
    await muitos(105);
    const r = await pedir("?limit=1000");
    expect(r.corpo).toMatchObject({ total: 105, paginas: 2 });
    expect(r.corpo.dados).toHaveLength(100);
  });

  it("limit tem máximo 100; valores inválidos voltam ao padrão; página para lá do fim é vazia", async () => {
    await muitos(25);
    expect((await pedir("?limit=1000")).corpo.dados).toHaveLength(25);
    expect((await pedir("?limit=1")).corpo).toMatchObject({ total: 25, paginas: 25 });
    expect((await pedir("?limit=-5")).corpo.dados).toHaveLength(1);
    for (const qs of ["?page=abc", "?limit=abc", "?page=0", "?limit=0", "?page=-3"]) {
      const r = await pedir(qs);
      expect(r.status).toBe(200);
      expect(r.corpo.total).toBe(25);
    }
    expect((await pedir("?page=50")).corpo).toMatchObject({ total: 25, pagina: 50, dados: [] });
    expect((await pedir("?page=99999999999999999999")).status).toBe(200);
  });
});
