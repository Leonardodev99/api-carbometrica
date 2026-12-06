import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import {
  iniciarServidor,
  criarCliente,
  limparBase,
  criarUsuario,
  fechar,
  Vinculo,
  VinculoEvento,
  Usuario,
} from "./helpers/ambiente.js";

let req, ana, rui, nut, outraNut, adm;
const convidar = (quem, para) =>
  req("POST", "/vinculos", { token: quem.token, json: { email: para.usuario.email } });
const aceitar = (quem, id) => req("POST", `/vinculos/${id}/aceitar`, { token: quem.token });
const terminar = (quem, id) => req("DELETE", `/vinculos/${id}`, { token: quem.token });
const historico = (quem, consulta = "") =>
  req("GET", `/vinculos/historico${consulta}`, { token: quem.token });
const tipos = (r) => r.corpo.dados.map((e) => e.tipo);

beforeAll(() => {
  req = criarCliente(iniciarServidor());
});
afterAll(fechar);
afterEach(() => vi.restoreAllMocks());
beforeEach(async () => {
  await limparBase();
  [ana, rui, nut, outraNut, adm] = [
    await criarUsuario("Ana"),
    await criarUsuario("Rui"),
    await criarUsuario("Nut", "nutricionista"),
    await criarUsuario("Outra", "nutricionista"),
    await criarUsuario("Adm", "admin"),
  ];
});

describe("o que fica no histórico", () => {
  it("o convite aparece para os dois, do ponto de vista de cada um", async () => {
    const c = await convidar(nut, ana);
    const doNut = await historico(nut);
    expect(doNut.status).toBe(200);
    expect(doNut.corpo).toMatchObject({ total: 1, pagina: 1, paginas: 1 });
    expect(doNut.corpo.dados[0]).toMatchObject({
      vinculo_id: c.corpo.id,
      tipo: "convite",
      feito_por_mim: true,
      outro: { id: ana.usuario.id, nome: "Ana", papel: "usuario" },
    });
    const daAna = await historico(ana);
    expect(daAna.corpo.dados[0]).toMatchObject({
      tipo: "convite",
      feito_por_mim: false,
      outro: { id: nut.usuario.id, nome: "Nut", papel: "nutricionista" },
    });
    expect(JSON.stringify(daAna.corpo)).not.toMatch(/senha|token_versao/);
  });

  it("convite, aceitação e fim, do mais recente para o mais antigo, todos do mesmo vínculo", async () => {
    const id = (await convidar(nut, ana)).corpo.id;
    await aceitar(ana, id);
    await terminar(ana, id);
    const r = await historico(nut);
    expect(tipos(r)).toEqual(["terminado", "aceite", "convite"]);
    expect(r.corpo.dados.map((e) => e.feito_por_mim)).toEqual([false, false, true]);
    expect(new Set(r.corpo.dados.map((e) => e.vinculo_id))).toEqual(new Set([id]));
    expect(await Vinculo.count()).toBe(0); // o vínculo já não existe, o histórico ficou
  });

  it("distingue recusado, cancelado e terminado", async () => {
    const a = (await convidar(nut, ana)).corpo.id;
    await terminar(ana, a); // quem recebeu apaga: recusa
    const b = (await convidar(nut, rui)).corpo.id;
    await terminar(nut, b); // quem enviou apaga: cancela
    const c = (await convidar(rui, outraNut)).corpo.id;
    await aceitar(outraNut, c);
    await terminar(outraNut, c); // vínculo ativo: termina

    expect(tipos(await historico(ana))).toEqual(["recusado", "convite"]);
    expect((await historico(ana)).corpo.dados[0].feito_por_mim).toBe(true);
    expect(tipos(await historico(rui, "?tipo=cancelado"))).toEqual(["cancelado"]);
    expect((await historico(rui, "?tipo=cancelado")).corpo.dados[0].feito_por_mim).toBe(false);
    expect(tipos(await historico(rui))).toEqual([
      "terminado",
      "aceite",
      "convite",
      "cancelado",
      "convite",
    ]);
    const doRui = (await historico(rui)).corpo.dados;
    expect(doRui[0]).toMatchObject({
      tipo: "terminado",
      feito_por_mim: false,
      outro: { nome: "Outra" },
    });
  });

  it("convites cruzados: convite e aceitação (por quem convidou em segundo)", async () => {
    await convidar(nut, ana);
    const cruzado = await convidar(ana, nut);
    expect(cruzado.status).toBe(200);
    const r = await historico(ana);
    expect(tipos(r)).toEqual(["aceite", "convite"]);
    expect(r.corpo.dados[0].feito_por_mim).toBe(true);
  });

  it("convidar outra vez depois de terminar abre um vínculo novo no histórico", async () => {
    const primeiro = (await convidar(nut, ana)).corpo.id;
    await terminar(nut, primeiro);
    const segundo = (await convidar(nut, ana)).corpo.id;
    expect(segundo).not.toBe(primeiro);
    const r = await historico(nut);
    expect(tipos(r)).toEqual(["convite", "cancelado", "convite"]);
    expect(r.corpo.dados.map((e) => e.vinculo_id)).toEqual([segundo, primeiro, primeiro]);
  });

  it("pedidos recusados ou inválidos não deixam rasto", async () => {
    await convidar(nut, ana);
    expect((await convidar(nut, ana)).status).toBe(409);
    expect((await convidar(nut, rui)).status).toBe(201);
    expect((await convidar(nut, outraNut)).status).toBe(404);
    expect((await convidar(adm, ana)).status).toBe(403);
    expect((await aceitar(nut, (await Vinculo.findOne()).id)).status).toBe(403);
    expect((await terminar(rui, "nao-existe")).status).toBe(404);
    expect(await VinculoEvento.count()).toBe(2); // só os dois convites bons
  });
});

describe("quem vê o histórico", () => {
  it("cada pessoa só vê os seus; o admin e terceiros não veem nada dos outros", async () => {
    await convidar(nut, ana);
    await convidar(outraNut, rui);
    expect((await historico(ana)).corpo.total).toBe(1);
    expect((await historico(rui)).corpo.dados[0].outro.nome).toBe("Outra");
    expect((await historico(nut)).corpo.dados.map((e) => e.outro.nome)).toEqual(["Ana"]);
    expect((await historico(adm)).corpo.total).toBe(0);
  });

  it("sem token → 401", async () => {
    expect((await req("GET", "/vinculos/historico")).status).toBe(401);
  });

  it("filtra por tipo, valida o filtro e pagina", async () => {
    const a = (await convidar(nut, ana)).corpo.id;
    await aceitar(ana, a);
    await convidar(nut, rui);
    expect((await historico(nut, "?tipo=convite")).corpo.total).toBe(2);
    expect((await historico(nut, "?tipo=aceite")).corpo.total).toBe(1);
    expect((await historico(nut, "?tipo=apagado")).status).toBe(400);
    const p1 = await historico(nut, "?limit=2&page=1");
    const p2 = await historico(nut, "?limit=2&page=2");
    expect(p1.corpo).toMatchObject({ total: 3, pagina: 1, paginas: 2 });
    expect(p1.corpo.dados).toHaveLength(2);
    expect(p2.corpo.dados).toHaveLength(1);
    expect(new Set([...p1.corpo.dados, ...p2.corpo.dados].map((e) => e.id)).size).toBe(3);
  });

  it("a rota /vinculos/historico não é confundida com um id de vínculo", async () => {
    expect((await historico(ana)).status).toBe(200);
    expect((await req("DELETE", "/vinculos/historico", { token: ana.token })).status).toBe(404);
  });
});

describe("integridade", () => {
  it("se o histórico falhar, a mudança do vínculo é desfeita (transação)", async () => {
    // convite
    const espiao = vi.spyOn(VinculoEvento, "create").mockRejectedValue(new Error("falha de teste"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await convidar(nut, ana)).status).toBe(500);
    expect(await Vinculo.count()).toBe(0);
    espiao.mockRestore();

    // aceitar
    const id = (await convidar(nut, ana)).corpo.id;
    vi.spyOn(VinculoEvento, "create").mockRejectedValue(new Error("falha de teste"));
    expect((await aceitar(ana, id)).status).toBe(500);
    expect((await Vinculo.findByPk(id)).status).toBe("pendente");

    // terminar
    expect((await terminar(ana, id)).status).toBe(500);
    expect(await Vinculo.count()).toBe(1);
  });

  it("apagar a conta de uma pessoa apaga o histórico que a envolve, nos dois lados", async () => {
    const a = (await convidar(nut, ana)).corpo.id;
    await aceitar(ana, a);
    await convidar(nut, rui);
    expect((await historico(nut)).corpo.total).toBe(3);

    expect(
      (await req("DELETE", `/users/${ana.usuario.id}`, { token: ana.token })).status,
    ).toBeLessThan(300);
    const depois = await historico(nut);
    expect(depois.corpo.total).toBe(1);
    expect(depois.corpo.dados[0].outro.nome).toBe("Rui");

    await Usuario.destroy({ where: { id: nut.usuario.id } });
    expect(await VinculoEvento.count()).toBe(0);
  });
});
