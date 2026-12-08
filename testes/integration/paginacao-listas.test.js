import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import {
  iniciarServidor,
  criarCliente,
  limparBase,
  criarUsuario,
  fechar,
  CategoriaIngrediente,
  FonteDados,
} from "./helpers/ambiente.js";

let req, ana, adm;
const nome = (i) => `Item ${String(i).padStart(3, "0")}`; // ordena igual em JS e na base de dados

beforeAll(() => {
  req = criarCliente(iniciarServidor());
});
afterAll(fechar);
beforeEach(async () => {
  await limparBase();
  ana = await criarUsuario("Ana");
  adm = await criarUsuario("Adm", "admin");
});

const listas = [
  {
    rota: "/categorias",
    criar: (n) =>
      CategoriaIngrediente.bulkCreate(Array.from({ length: n }, (_, i) => ({ nome: nome(i + 1) }))),
  },
  {
    rota: "/fontes-dados",
    criar: (n) =>
      FonteDados.bulkCreate(
        Array.from({ length: n }, (_, i) => ({
          nome: nome(i + 1),
          nivel_confianca: i % 2 ? "alto" : "baixo",
        })),
      ),
  },
];

for (const { rota, criar } of listas) {
  describe(`paginação de GET ${rota}`, () => {
    const pedir = (qs = "", token = ana.token) => req("GET", `${rota}${qs}`, { token });

    it("responde { total, pagina, paginas, dados }, 50 por página por omissão", async () => {
      await criar(120);
      const r = await pedir();
      expect(r.status).toBe(200);
      expect(Object.keys(r.corpo).sort()).toEqual(["dados", "pagina", "paginas", "total"]);
      expect(r.corpo).toMatchObject({ total: 120, pagina: 1, paginas: 3 });
      expect(r.corpo.dados).toHaveLength(50);
      expect(r.corpo.dados[0].nome).toBe(nome(1));
    });

    it("as páginas juntas dão a lista completa, por ordem, sem repetidos nem buracos", async () => {
      await criar(120);
      const todos = [];
      for (let p = 1; p <= 3; p++)
        todos.push(...(await pedir(`?page=${p}`)).corpo.dados.map((x) => x.nome));
      expect(todos).toHaveLength(120);
      expect(todos).toEqual(Array.from({ length: 120 }, (_, i) => nome(i + 1)));
      expect((await pedir("?page=3")).corpo.dados).toHaveLength(20);
    });

    it("limit muda o tamanho; acima de 100 é cortado a 100", async () => {
      await criar(120);
      expect((await pedir("?limit=10")).corpo).toMatchObject({ total: 120, paginas: 12 });
      expect((await pedir("?limit=10&page=12")).corpo.dados.map((x) => x.nome)).toEqual(
        Array.from({ length: 10 }, (_, i) => nome(111 + i)),
      );
      const grande = await pedir("?limit=5000");
      expect(grande.corpo.dados).toHaveLength(100);
      expect(grande.corpo.paginas).toBe(2);
    });

    it("parâmetros inválidos não dão erro: voltam ao padrão", async () => {
      await criar(60);
      for (const qs of [
        "?page=abc",
        "?limit=abc",
        "?page=0&limit=0",
        "?page=-2",
        "?limit=1e3x",
        "?page=&limit=",
      ]) {
        const r = await pedir(qs);
        expect(r.status, qs).toBe(200);
        expect(r.corpo.dados.length, qs).toBeGreaterThan(0);
      }
      expect((await pedir("?limit=-5")).corpo.dados).toHaveLength(1);
      expect((await pedir("?limit=1&limit=9")).status).toBe(200);
    });

    it("página para lá do fim: 200 com dados vazios e o total certo; página gigante também", async () => {
      await criar(60);
      const r = await pedir("?page=99");
      expect(r.status).toBe(200);
      expect(r.corpo).toMatchObject({ total: 60, pagina: 99, dados: [] });
      expect((await pedir("?page=99999999999999999999")).status).toBe(200);
    });

    it("lista vazia: total 0, 0 páginas", async () => {
      expect((await pedir()).corpo).toEqual({ total: 0, pagina: 1, paginas: 0, dados: [] });
    });

    it("continua a exigir login e continua a ser acessível a qualquer papel", async () => {
      await criar(2);
      expect((await req("GET", rota)).status).toBe(401);
      expect((await pedir("", adm.token)).status).toBe(200);
    });
  });
}

describe("fontes de dados: o filtro continua a funcionar com a paginação", () => {
  it("nivel_confianca conta só as filtradas e valores inválidos continuam a dar 400", async () => {
    await listas[1].criar(60); // metade "alto", metade "baixo"
    const r = await req("GET", "/fontes-dados?nivel_confianca=alto&limit=10", { token: ana.token });
    expect(r.corpo).toMatchObject({ total: 30, paginas: 3 });
    expect(r.corpo.dados).toHaveLength(10);
    expect(r.corpo.dados.every((f) => f.nivel_confianca === "alto")).toBe(true);
    expect(
      (await req("GET", "/fontes-dados?nivel_confianca=xpto", { token: ana.token })).status,
    ).toBe(400);
  });
});

describe("o resto da API de categorias e fontes não mudou", () => {
  it("GET /categorias/:id e /fontes-dados/:id continuam a devolver o objeto", async () => {
    const c = (await req("POST", "/categorias", { token: adm.token, json: { nome: "Cereais" } }))
      .corpo;
    expect((await req("GET", `/categorias/${c.id}`, { token: ana.token })).corpo).toMatchObject({
      id: c.id,
      nome: "Cereais",
    });
    const f = (
      await req("POST", "/fontes-dados", {
        token: adm.token,
        json: { nome: "Tabela", nivel_confianca: "alto" },
      })
    ).corpo;
    expect((await req("GET", `/fontes-dados/${f.id}`, { token: ana.token })).corpo).toMatchObject({
      id: f.id,
      confiavel: true,
    });
  });
});
