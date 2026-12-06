import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import {
  iniciarServidor,
  criarCliente,
  limparBase,
  criarUsuario,
  criarCatalogo,
  fechar,
  connection,
  Receita,
  DenunciaReceita,
  Usuario,
  UUID_INEXISTENTE,
} from "./helpers/ambiente.js";

let req, ana, rui, bia, nut, adm, cat;

const criar = async (autor, nome, { publica = true } = {}) => {
  const r = (await req("POST", "/receitas", { token: autor.token, json: { nome, num_porcoes: 2 } }))
    .corpo;
  await req("POST", `/receitas/${r.id}/ingredientes`, {
    token: autor.token,
    json: { ingrediente_id: cat.arroz.id, quantidade: 100 },
  });
  if (publica)
    expect((await req("POST", `/receitas/${r.id}/publicar`, { token: autor.token })).status).toBe(
      200,
    );
  return r.id;
};
const denunciar = (quem, id, motivo = "Conteúdo impróprio") =>
  req("POST", `/receitas/${id}/denunciar`, { token: quem.token, json: { motivo } });
const ocultar = (id, motivo = "Conteúdo enganoso", quem = adm) =>
  req("POST", `/moderacao/receitas/${id}/ocultar`, { token: quem.token, json: { motivo } });
const restaurar = (id, quem = adm) =>
  req("POST", `/moderacao/receitas/${id}/restaurar`, { token: quem.token });
const dispensar = (id, quem = adm) =>
  req("POST", `/moderacao/receitas/${id}/dispensar-denuncias`, { token: quem.token });
const fila = (consulta = "", quem = adm) =>
  req("GET", `/moderacao/receitas${consulta}`, { token: quem.token });
const detalhe = (id, quem = adm) => req("GET", `/moderacao/receitas/${id}`, { token: quem.token });
const ver = (quem, id) => req("GET", `/receitas/${id}`, { token: quem.token });
const pedirRevisao = (quem, id) =>
  req("POST", `/receitas/${id}/pedir-revisao`, { token: quem.token });
const nomes = (r) => r.corpo.dados.map((x) => x.nome);

beforeAll(() => {
  req = criarCliente(iniciarServidor());
});
afterAll(fechar);
afterEach(() => vi.unstubAllEnvs());
beforeEach(async () => {
  await limparBase();
  [ana, rui, bia, nut, adm] = [
    await criarUsuario("Ana"),
    await criarUsuario("Rui"),
    await criarUsuario("Bia"),
    await criarUsuario("Nut", "nutricionista"),
    await criarUsuario("Adm", "admin"),
  ];
  cat = await criarCatalogo();
});

describe("denunciar uma receita pública", () => {
  it("outra pessoa denuncia (201) e a denúncia fica aberta", async () => {
    const id = await criar(ana, "Arroz da Ana");
    const r = await denunciar(rui, id, "  Receita copiada de outro site  ");
    expect(r.status).toBe(201);
    expect(r.corpo.mensagem).toMatch(/registada/i);
    const d = await DenunciaReceita.findOne();
    expect(d).toMatchObject({
      receita_id: id,
      usuario_id: rui.usuario.id,
      motivo: "Receita copiada de outro site",
      status: "aberta",
      resolucao: null,
    });
    expect((await Receita.findByPk(id)).publica).toBe(true); // denunciar não oculta nada
  });

  it("motivo em falta, curto, longo ou que não é texto → 400", async () => {
    const id = await criar(ana, "Arroz");
    for (const motivo of [undefined, "", "   ", "abc", "a".repeat(501), 12345, ["x"], { a: 1 }]) {
      const r = await req("POST", `/receitas/${id}/denunciar`, {
        token: rui.token,
        json: { motivo },
      });
      expect(r.status, JSON.stringify(motivo)?.slice(0, 30)).toBe(400);
    }
    expect((await req("POST", `/receitas/${id}/denunciar`, { token: rui.token })).status).toBe(400);
    expect(await DenunciaReceita.count()).toBe(0);
  });

  it("só se denuncia o que se vê: privada, inexistente ou ocultada → 404; a própria → 409; sem login → 401", async () => {
    const privada = await criar(ana, "Privada", { publica: false });
    expect((await denunciar(rui, privada)).status).toBe(404);
    expect((await denunciar(rui, UUID_INEXISTENTE)).status).toBe(404);
    expect((await denunciar(rui, "nao-e-id")).status).toBe(404);

    const publica = await criar(ana, "Pública");
    expect((await denunciar(ana, publica)).status).toBe(409);
    await ocultar(publica);
    expect((await denunciar(rui, publica)).status).toBe(404);
    expect(
      (await req("POST", `/receitas/${publica}/denunciar`, { json: { motivo: "qualquer coisa" } }))
        .status,
    ).toBe(401);
    expect(await DenunciaReceita.count()).toBe(0);
  });

  it("denunciar duas vezes → 409; depois de resolvida, denunciar outra vez reabre a mesma denúncia", async () => {
    const id = await criar(ana, "Arroz");
    await denunciar(rui, id, "Primeiro motivo");
    expect((await denunciar(rui, id, "Outro motivo")).status).toBe(409);
    expect(await DenunciaReceita.count()).toBe(1);
    expect((await DenunciaReceita.findOne()).motivo).toBe("Primeiro motivo");

    await dispensar(id);
    const primeira = await DenunciaReceita.findOne();
    expect(primeira.status).toBe("resolvida");
    await new Promise((r) => setTimeout(r, 20));
    const outra = await denunciar(rui, id, "Voltou a acontecer");
    expect(outra.status).toBe(200);
    expect(await DenunciaReceita.count()).toBe(1);
    expect(await DenunciaReceita.findOne()).toMatchObject({
      motivo: "Voltou a acontecer",
      status: "aberta",
      resolucao: null,
      resolvida_em: null,
      resolvida_por: null,
    });
    // conta como denúncia nova na fila: a data é a da nova denúncia
    expect((await DenunciaReceita.findOne()).criada_em.getTime()).toBeGreaterThan(
      primeira.criada_em.getTime(),
    );
  });

  it("limite de 20 denúncias por hora por usuário (contador próprio)", async () => {
    const id = await criar(ana, "Arroz");
    vi.stubEnv("RATE_LIMIT_DISABLED", "false");
    for (let i = 0; i < 20; i++) expect((await denunciar(rui, id)).status).toBeLessThan(429);
    const r = await denunciar(rui, id);
    expect(r.status).toBe(429);
    expect(r.corpo.tentar_novamente_em_s).toBeGreaterThan(0);
    expect((await denunciar(bia, id)).status).toBe(201);
  });
});

describe("a fila do admin", () => {
  it("só o admin entra (403) e é preciso login (401), em todas as rotas", async () => {
    const id = await criar(ana, "Arroz");
    const rotas = [
      ["GET", "/moderacao/receitas"],
      ["GET", `/moderacao/receitas/${id}`],
      ["POST", `/moderacao/receitas/${id}/ocultar`],
      ["POST", `/moderacao/receitas/${id}/restaurar`],
      ["POST", `/moderacao/receitas/${id}/dispensar-denuncias`],
    ];
    for (const [metodo, caminho] of rotas) {
      const json = metodo === "POST" ? { motivo: "teste de acesso" } : undefined;
      for (const quem of [ana, rui, nut])
        expect(
          (await req(metodo, caminho, { token: quem.token, json })).status,
          `${metodo} ${caminho}`,
        ).toBe(403);
      expect((await req(metodo, caminho)).status).toBe(401);
    }
    expect((await Receita.findByPk(id)).publica).toBe(true);
  });

  it("por omissão mostra as denunciadas: as mais denunciadas primeiro, só públicas com denúncias abertas", async () => {
    const a = await criar(ana, "Receita com 1 denúncia");
    const b = await criar(ana, "Receita com 2 denúncias (antigas)");
    const c = await criar(rui, "Receita com 2 denúncias (recentes)");
    await criar(rui, "Receita sem denúncias");
    await criar(ana, "Receita privada", { publica: false });
    await denunciar(rui, a);
    await denunciar(rui, b);
    await denunciar(bia, b);
    await denunciar(ana, c);
    await denunciar(bia, c);

    const r = await fila();
    expect(r.status).toBe(200);
    expect(r.corpo).toMatchObject({ total: 3, pagina: 1, paginas: 1 });
    // duas denúncias valem mais do que uma; em empate, a denúncia mais recente primeiro
    expect(nomes(r)).toEqual([
      "Receita com 2 denúncias (recentes)",
      "Receita com 2 denúncias (antigas)",
      "Receita com 1 denúncia",
    ]);
    expect(r.corpo.dados.map((x) => x.denuncias_abertas)).toEqual([2, 2, 1]);
    expect(r.corpo.dados[0]).toMatchObject({
      autor: { id: rui.usuario.id, nome: "Rui", email: rui.usuario.email },
      publica: true,
      moderacao: null,
    });
    expect(JSON.stringify(r.corpo)).not.toMatch(/senha/);
  });

  it("as denúncias resolvidas saem da fila das denunciadas", async () => {
    const a = await criar(ana, "Receita A");
    const b = await criar(ana, "Receita B");
    await denunciar(rui, a);
    await denunciar(rui, b);
    await dispensar(a);
    expect(nomes(await fila())).toEqual(["Receita B"]);
    await ocultar(b);
    expect(nomes(await fila())).toEqual([]);
  });

  it("estado=publicas lista todas as públicas; filtra por nome e pagina; estado inválido → 400", async () => {
    await criar(ana, "Arroz de coco");
    await criar(rui, "Funji");
    await criar(rui, "Arroz_doce 100%");
    await criar(bia, "Privada", { publica: false });
    const todas = await fila("?estado=publicas");
    expect(nomes(todas).sort()).toEqual(["Arroz de coco", "Arroz_doce 100%", "Funji"]);
    expect(nomes(await fila("?estado=publicas&q=arroz")).sort()).toEqual([
      "Arroz de coco",
      "Arroz_doce 100%",
    ]);
    const p1 = await fila("?estado=publicas&limit=2&page=1");
    const p2 = await fila("?estado=publicas&limit=2&page=2");
    expect(p1.corpo).toMatchObject({ total: 3, pagina: 1, paginas: 2 });
    expect(p1.corpo.dados).toHaveLength(2);
    expect(p2.corpo.dados).toHaveLength(1);
    expect((await fila("?estado=outra")).status).toBe(400);
  });

  it.skipIf(connection.getDialect() !== "mysql")(
    "a pesquisa trata % e _ como texto, não como curingas",
    async () => {
      await criar(ana, "Arroz_doce 100%");
      await criar(rui, "Arroz de coco");
      expect(nomes(await fila("?estado=publicas&q=_doce"))).toEqual(["Arroz_doce 100%"]);
      expect(nomes(await fila("?estado=publicas&q=%25"))).toEqual(["Arroz_doce 100%"]);
      expect(nomes(await fila("?estado=publicas&q=Arroz_d"))).toEqual(["Arroz_doce 100%"]);
    },
  );

  it("estado=ocultadas e estado=revisao_pedida (a mais antiga primeiro)", async () => {
    const a = await criar(ana, "Receita A");
    const b = await criar(ana, "Receita B");
    const c = await criar(rui, "Receita C");
    await ocultar(a, "motivo A");
    await ocultar(b, "motivo B");
    expect(nomes(await fila("?estado=ocultadas"))).toEqual(["Receita B", "Receita A"]); // a mais recente primeiro
    expect(nomes(await fila("?estado=revisao_pedida"))).toEqual([]);
    await pedirRevisao(ana, b);
    await new Promise((r) => setTimeout(r, 1100)); // as datas guardam segundos
    await pedirRevisao(ana, a);
    const r = await fila("?estado=revisao_pedida");
    expect(nomes(r)).toEqual(["Receita B", "Receita A"]); // pediu primeiro: mais antigo primeiro
    expect(r.corpo.dados[0].moderacao).toMatchObject({
      motivo: "motivo B",
      ocultada_por: adm.usuario.id,
    });
    expect(r.corpo.dados[0].moderacao.revisao_pedida_em).not.toBeNull();
    expect(nomes(await fila("?estado=publicas"))).toEqual(["Receita C"]);
    expect(c).toBeDefined();
  });

  it("o detalhe mostra a receita, o autor, os itens e as denúncias (com quem denunciou)", async () => {
    const id = await criar(ana, "Arroz de Ana");
    await denunciar(rui, id, "Motivo do Rui");
    await denunciar(bia, id, "Motivo da Bia");
    const r = await detalhe(id);
    expect(r.status).toBe(200);
    expect(r.corpo).toMatchObject({
      id,
      nome: "Arroz de Ana",
      autor: { nome: "Ana", email: ana.usuario.email },
      denuncias_abertas: 2,
      publica: true,
    });
    expect(r.corpo.itens).toHaveLength(1);
    expect(r.corpo.itens[0].ingrediente).toMatchObject({ nome_principal: "Arroz" });
    expect(r.corpo.denuncias.map((d) => d.denunciante.nome).sort()).toEqual(["Bia", "Rui"]);
    expect(r.corpo.denuncias.find((d) => d.denunciante.nome === "Rui")).toMatchObject({
      motivo: "Motivo do Rui",
      status: "aberta",
    });
    expect(JSON.stringify(r.corpo)).not.toMatch(/senha|rui@teste|bia@teste/); // o denunciante não mostra o email
  });

  it("o admin não vê receitas privadas de outras pessoas, nem ids inexistentes (404)", async () => {
    const privada = await criar(ana, "Privada", { publica: false });
    for (const id of [privada, UUID_INEXISTENTE, "nao-e-id"]) {
      expect((await detalhe(id)).status).toBe(404);
      expect((await ocultar(id)).status).toBe(404);
      expect((await dispensar(id)).status).toBe(404);
      expect((await restaurar(id)).status).toBe(404);
    }
    expect(nomes(await fila("?estado=publicas"))).toEqual([]);
    expect((await Receita.findByPk(privada)).ocultada_em).toBeNull();
  });
});

describe("ocultar", () => {
  it("a receita deixa de ser pública para os outros, mas a autora continua a vê-la com o motivo", async () => {
    const id = await criar(ana, "Arroz de Ana");
    await denunciar(rui, id);
    await denunciar(bia, id);
    const r = await ocultar(id, "  Sem fonte e com quantidades perigosas  ");
    expect(r.status).toBe(200);
    expect(r.corpo).toMatchObject({
      id,
      publica: false,
      moderacao: {
        motivo: "Sem fonte e com quantidades perigosas",
        ocultada_por: adm.usuario.id,
        revisao_pedida_em: null,
      },
    });

    // os outros: 404 em tudo
    expect((await ver(rui, id)).status).toBe(404);
    expect((await ver(nut, id)).status).toBe(404);
    expect((await req("POST", `/receitas/${id}/duplicar`, { token: rui.token })).status).toBe(404);
    expect(nomes(await req("GET", "/receitas", { token: rui.token }))).toEqual([]);

    // a autora: vê, lista, tem o motivo, mas não o id do admin
    const dela = await ver(ana, id);
    expect(dela.status).toBe(200);
    expect(dela.corpo.publica).toBe(false);
    expect(dela.corpo.moderacao).toMatchObject({
      motivo: "Sem fonte e com quantidades perigosas",
      revisao_pedida_em: null,
    });
    expect(dela.corpo.moderacao.ocultada_em).toBeTruthy();
    expect(JSON.stringify(dela.corpo)).not.toContain(adm.usuario.id);
    expect(nomes(await req("GET", "/receitas?minhas=true", { token: ana.token }))).toEqual([
      "Arroz de Ana",
    ]);
    expect(
      (await req("GET", "/receitas?minhas=true", { token: ana.token })).corpo.dados[0].moderacao,
    ).toMatchObject({ motivo: expect.any(String) });
    // receitas sem moderação trazem moderacao: null
    const outra = await criar(ana, "Outra");
    expect((await ver(ana, outra)).corpo.moderacao).toBeNull();
    const nova = await req("POST", "/receitas", {
      token: ana.token,
      json: { nome: "Acabada de criar" },
    });
    expect(nova.corpo.moderacao).toBeNull();

    // as denúncias abertas ficaram resolvidas como "ocultada"
    const ds = await DenunciaReceita.findAll();
    expect(ds).toHaveLength(2);
    for (const d of ds)
      expect(d).toMatchObject({
        status: "resolvida",
        resolucao: "ocultada",
        resolvida_por: adm.usuario.id,
      });
    expect(ds[0].resolvida_em).not.toBeNull();
  });

  it("o motivo é obrigatório (3 a 500 caracteres) e, se falhar, nada muda", async () => {
    const id = await criar(ana, "Arroz");
    await denunciar(rui, id);
    for (const motivo of [undefined, "", "  ", "ab", "a".repeat(501), 7, ["x"]]) {
      expect(
        (
          await req("POST", `/moderacao/receitas/${id}/ocultar`, {
            token: adm.token,
            json: { motivo },
          })
        ).status,
      ).toBe(400);
    }
    const receita = await Receita.findByPk(id);
    expect(receita.publica).toBe(true);
    expect(receita.ocultada_em).toBeNull();
    expect((await DenunciaReceita.findOne()).status).toBe("aberta");
  });

  it("se resolver as denúncias falhar, a receita não fica ocultada (transação)", async () => {
    const id = await criar(ana, "Arroz");
    vi.spyOn(DenunciaReceita, "resolverAbertas").mockRejectedValue(new Error("falha de teste"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await ocultar(id)).status).toBe(500);
    vi.restoreAllMocks();
    const receita = await Receita.findByPk(id);
    expect(receita.publica).toBe(true);
    expect(receita.ocultada_em).toBeNull();
  });

  it("a autora corrige a receita ocultada, mas não a consegue voltar a publicar", async () => {
    const id = await criar(ana, "Arroz");
    await ocultar(id);
    expect(
      (await req("PUT", `/receitas/${id}`, { token: ana.token, json: { nome: "Arroz corrigido" } }))
        .status,
    ).toBe(200);
    expect((await ver(ana, id)).corpo).toMatchObject({ nome: "Arroz corrigido", publica: false });
    expect((await req("POST", `/receitas/${id}/publicar`, { token: ana.token })).status).toBe(409);
    // nem passando por privada
    await req("PUT", `/receitas/${id}`, { token: ana.token, json: { publica: false } });
    expect((await req("POST", `/receitas/${id}/publicar`, { token: ana.token })).status).toBe(409);
    expect((await Receita.findByPk(id)).publica).toBe(false);
    // o cliente não consegue mexer na moderação pelo corpo do pedido
    await req("PUT", `/receitas/${id}`, {
      token: ana.token,
      json: { ocultada_em: null, motivo_moderacao: null, publica: true },
    });
    expect(await Receita.findByPk(id)).toMatchObject({
      publica: false,
      motivo_moderacao: "Conteúdo enganoso",
    });
  });

  it("os consumos que usaram a receita não mudam", async () => {
    const id = await criar(ana, "Arroz");
    const c = await req("POST", "/consumos", {
      token: rui.token,
      json: { refeicao: "almoco", receita_id: id, porcoes_consumidas: 1 },
    });
    expect(c.status).toBe(201);
    await ocultar(id);
    const depois = await req("GET", `/consumos/${c.corpo.id ?? c.corpo.registo?.id}`, {
      token: rui.token,
    });
    expect(depois.status).toBe(200);
    expect(depois.corpo.carbo_consumido_g).toBe(
      c.corpo.carbo_consumido_g ?? c.corpo.registo?.carbo_consumido_g,
    );
  });
});

describe("pedir revisão", () => {
  it("a autora pede (200) uma vez; depois o admin vê o pedido", async () => {
    const id = await criar(ana, "Arroz");
    await ocultar(id);
    const r = await pedirRevisao(ana, id);
    expect(r.status).toBe(200);
    expect(r.corpo.moderacao.revisao_pedida_em).not.toBeNull();
    expect((await pedirRevisao(ana, id)).status).toBe(409);
    expect(nomes(await fila("?estado=revisao_pedida"))).toEqual(["Arroz"]);
  });

  it("só se pede revisão de uma receita ocultada; só a autora pede", async () => {
    const id = await criar(ana, "Pública");
    expect((await pedirRevisao(ana, id)).status).toBe(409); // não foi ocultada
    const privada = await criar(ana, "Privada", { publica: false });
    expect((await pedirRevisao(ana, privada)).status).toBe(409);
    expect((await pedirRevisao(rui, id)).status).toBe(403); // pública de outra pessoa
    await ocultar(id);
    expect((await pedirRevisao(rui, id)).status).toBe(404); // ocultada: não existe para os outros
    expect((await pedirRevisao(ana, UUID_INEXISTENTE)).status).toBe(404);
    expect((await req("POST", `/receitas/${id}/pedir-revisao`)).status).toBe(401);
  });

  it("manter oculta (ocultar outra vez) atualiza o motivo e deixa a autora pedir de novo", async () => {
    const id = await criar(ana, "Arroz");
    await ocultar(id, "Primeiro motivo");
    await pedirRevisao(ana, id);
    const r = await ocultar(id, "Continua sem fonte");
    expect(r.status).toBe(200);
    expect(r.corpo.moderacao).toMatchObject({
      motivo: "Continua sem fonte",
      revisao_pedida_em: null,
    });
    expect(nomes(await fila("?estado=revisao_pedida"))).toEqual([]);
    expect((await pedirRevisao(ana, id)).status).toBe(200);
  });
});

describe("restaurar e dispensar denúncias", () => {
  it("restaurar volta a pôr a receita pública e apaga o rasto da moderação", async () => {
    const id = await criar(ana, "Arroz");
    await ocultar(id);
    await pedirRevisao(ana, id);
    const r = await restaurar(id);
    expect(r.status).toBe(200);
    expect(r.corpo).toMatchObject({ id, publica: true, moderacao: null });
    expect(await Receita.findByPk(id)).toMatchObject({
      publica: true,
      ocultada_em: null,
      ocultada_por: null,
      motivo_moderacao: null,
      revisao_pedida_em: null,
    });
    expect((await ver(rui, id)).status).toBe(200);
    expect((await ver(ana, id)).corpo.moderacao).toBeNull();
    expect(nomes(await fila("?estado=ocultadas"))).toEqual([]);
    // já não está ocultada: nem restaurar de novo, nem pedir revisão
    expect((await restaurar(id)).status).toBe(409);
    expect((await pedirRevisao(ana, id)).status).toBe(409);
    // e a autora pode voltar a publicar/privar como antes
    expect((await req("POST", `/receitas/${id}/publicar`, { token: ana.token })).status).toBe(200);
  });

  it("restaurar uma receita que nunca foi ocultada → 409 e não mexe em nada", async () => {
    const id = await criar(ana, "Arroz");
    expect((await restaurar(id)).status).toBe(409);
    expect((await Receita.findByPk(id)).publica).toBe(true);
  });

  it("dispensar fecha as denúncias abertas e a receita continua pública; sem denúncias → 409", async () => {
    const id = await criar(ana, "Arroz");
    expect((await dispensar(id)).status).toBe(409);
    await denunciar(rui, id);
    await denunciar(bia, id);
    const r = await dispensar(id);
    expect(r.status).toBe(200);
    expect(r.corpo.denuncias_dispensadas).toBe(2);
    for (const d of await DenunciaReceita.findAll()) {
      expect(d).toMatchObject({
        status: "resolvida",
        resolucao: "dispensada",
        resolvida_por: adm.usuario.id,
      });
    }
    expect((await Receita.findByPk(id)).publica).toBe(true);
    expect((await dispensar(id)).status).toBe(409);
  });
});

describe("integridade", () => {
  it("apagar a receita apaga as denúncias; apagar a conta de quem denunciou apaga a denúncia", async () => {
    const a = await criar(ana, "Receita A");
    const b = await criar(ana, "Receita B");
    await denunciar(rui, a);
    await denunciar(bia, b);
    expect((await req("DELETE", `/receitas/${a}`, { token: ana.token })).status).toBe(204);
    expect(await DenunciaReceita.count()).toBe(1);
    await Usuario.destroy({ where: { id: bia.usuario.id } });
    expect(await DenunciaReceita.count()).toBe(0);
  });

  it("apagar a conta do admin não apaga a moderação (só deixa de saber quem a fez)", async () => {
    const id = await criar(ana, "Arroz");
    await denunciar(rui, id);
    const outroAdm = await criarUsuario("Adm2", "admin");
    await ocultar(id, "Motivo", outroAdm);
    await Usuario.destroy({ where: { id: outroAdm.usuario.id } });
    expect(await Receita.findByPk(id)).toMatchObject({
      publica: false,
      motivo_moderacao: "Motivo",
      ocultada_por: null,
    });
    expect((await DenunciaReceita.findOne()).resolvida_por).toBeNull();
    expect((await ver(ana, id)).status).toBe(200);
  });
});
