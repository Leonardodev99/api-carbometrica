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
  Vinculo,
  UUID_INEXISTENTE,
} from "./helpers/ambiente.js";

let req, ana, rui, nut, outraNut, adm, vinculoId;

const consumir = (quem, json) => req("POST", "/consumos", { token: quem.token, json });
const lista = (quem, alvo, consulta = "") =>
  req("GET", `/users/${alvo.usuario.id}/consumos${consulta}`, { token: quem.token });
const resumo = (quem, alvo, consulta = "") =>
  req("GET", `/users/${alvo.usuario.id}/consumos/resumo${consulta}`, { token: quem.token });

async function vincular(n, p) {
  const c = await req("POST", "/vinculos", { token: n.token, json: { email: p.usuario.email } });
  await req("POST", `/vinculos/${c.corpo.id}/aceitar`, { token: p.token });
  return c.corpo.id;
}

beforeAll(() => {
  req = criarCliente(iniciarServidor());
});
afterAll(fechar);
beforeEach(async () => {
  await limparBase();
  [ana, rui, nut, outraNut, adm] = [
    await criarUsuario("Ana"),
    await criarUsuario("Rui"),
    await criarUsuario("Nut", "nutricionista"),
    await criarUsuario("Outra", "nutricionista"),
    await criarUsuario("Adm", "admin"),
  ];
  const { arroz } = await criarCatalogo();
  const receita = await Receita.create({
    nome: "Arroz da Ana",
    usuario_id: ana.usuario.id,
    num_porcoes: 2,
  });
  await req("POST", `/receitas/${receita.id}/ingredientes`, {
    token: ana.token,
    json: { ingrediente_id: arroz.id, quantidade: 200 },
  });

  // a Ana: 30 g ao almoço + 20 g ao jantar no dia 2026-03-10; 10 g no dia 11. Rui e Nut têm os seus.
  await consumir(ana, {
    refeicao: "almoco",
    carbo_consumido_g: 30,
    data_hora: "2026-03-10T11:00:00Z",
  });
  await consumir(ana, {
    refeicao: "jantar",
    receita_id: receita.id,
    porcoes_consumidas: 1,
    data_hora: "2026-03-10T19:00:00Z",
  });
  await consumir(ana, {
    refeicao: "lanche",
    carbo_consumido_g: 10,
    data_hora: "2026-03-11T12:00:00Z",
  });
  await consumir(rui, {
    refeicao: "almoco",
    carbo_consumido_g: 99,
    data_hora: "2026-03-10T11:00:00Z",
  });
  await consumir(nut, {
    refeicao: "almoco",
    carbo_consumido_g: 77,
    data_hora: "2026-03-10T11:00:00Z",
  });
  await req("PUT", `/users/${ana.usuario.id}/perfil`, {
    token: ana.token,
    json: { meta_carbo_dia_g: 200, meta_carbo_refeicao_g: 60 },
  });
});

describe("sem vínculo ativo, ninguém de fora vê os consumos (403)", () => {
  it("nutricionista sem vínculo ou com convite pendente, outro paciente e o admin", async () => {
    for (const quem of [nut, outraNut, rui, adm]) {
      expect((await lista(quem, ana)).status).toBe(403);
      expect((await resumo(quem, ana)).status).toBe(403);
    }
    await req("POST", "/vinculos", { token: nut.token, json: { email: ana.usuario.email } });
    expect((await lista(nut, ana)).status).toBe(403);
    expect((await resumo(nut, ana)).status).toBe(403);
  });

  it("sem token → 401", async () => {
    expect((await req("GET", `/users/${ana.usuario.id}/consumos`)).status).toBe(401);
    expect((await req("GET", `/users/${ana.usuario.id}/consumos/resumo`)).status).toBe(401);
  });
});

const periodo = (quem, alvo, consulta = "") =>
  req("GET", `/users/${alvo.usuario.id}/consumos/resumo-periodo${consulta}`, { token: quem.token });

describe("resumo de vários dias (gráficos semanais)", () => {
  beforeEach(async () => {
    vinculoId = await vincular(nut, ana);
  });

  it("dia a dia, só do paciente, com os dias sem registos a zero", async () => {
    const r = await periodo(nut, ana, "?de=2026-03-09&ate=2026-03-12");
    expect(r.status).toBe(200);
    expect(r.corpo).toMatchObject({
      de: "2026-03-09",
      ate: "2026-03-12",
      total_dias: 4,
      meta_carbo_dia_g: 200,
      meta_carbo_refeicao_g: 60,
    });
    expect(r.corpo.dias.map((d) => d.data)).toEqual([
      "2026-03-09",
      "2026-03-10",
      "2026-03-11",
      "2026-03-12",
    ]);
    const [d9, d10, d11, d12] = r.corpo.dias;
    expect(d9).toMatchObject({ total_g: 0, num_registos: 0, por_refeicao_g: {} });
    expect(d10.num_registos).toBe(2);
    expect(d10.por_refeicao_g.almoco).toBe(30);
    expect(d10.total_g).toBeGreaterThan(30);
    expect(d11).toMatchObject({
      total_g: 10,
      por_refeicao_g: { lanche: 10 },
      percentagem_da_meta: 5,
      acima_da_meta: false,
    });
    expect(d12.total_g).toBe(0);
    // os 99 g do Rui e os 77 g do nutricionista não entram
    expect(r.corpo.totais.total_g).toBe(d10.total_g + 10);
    expect(r.corpo.totais).toMatchObject({ dias_com_registo: 2, dias_acima_da_meta: 0 });
    expect(r.corpo.totais.maximo).toMatchObject({ data: "2026-03-10" });
  });

  it("assinala dias e refeições acima das metas", async () => {
    await consumir(ana, {
      refeicao: "jantar",
      carbo_consumido_g: 70,
      data_hora: "2026-03-12T19:00:00Z",
    });
    await consumir(ana, {
      refeicao: "almoco",
      carbo_consumido_g: 150,
      data_hora: "2026-03-12T11:00:00Z",
    });
    const d12 = (await periodo(nut, ana, "?de=2026-03-12&ate=2026-03-12")).corpo.dias[0];
    expect(d12).toMatchObject({ total_g: 220, percentagem_da_meta: 110, acima_da_meta: true });
    expect(d12.refeicoes_acima_da_meta).toEqual(["almoco", "jantar"]);
  });

  it("o dia conta em Angola: 23:30 UTC já é o dia seguinte", async () => {
    await consumir(ana, {
      refeicao: "ceia",
      carbo_consumido_g: 40,
      data_hora: "2026-03-11T23:30:00Z",
    });
    const r = await periodo(nut, ana, "?de=2026-03-11&ate=2026-03-12");
    expect(r.corpo.dias.map((d) => d.total_g)).toEqual([10, 40]);
  });

  it("sem datas: os últimos 7 dias até hoje, e o que se registou agora aparece no último", async () => {
    await consumir(ana, { refeicao: "lanche", carbo_consumido_g: 12 });
    const r = await periodo(nut, ana);
    expect(r.status).toBe(200);
    expect(r.corpo.total_dias).toBe(7);
    const hoje = new Date(Date.now() + 3600 * 1000).toISOString().slice(0, 10);
    expect(r.corpo.ate).toBe(hoje);
    expect(r.corpo.dias.at(-1)).toMatchObject({ data: hoje, total_g: 12 });
  });

  it("paciente sem perfil nem consumos: zeros e metas nulas, sem erro", async () => {
    const nova = await criarUsuario("Nova");
    await vincular(nut, nova);
    const r = await periodo(nut, nova, "?de=2026-03-09&ate=2026-03-10");
    expect(r.status).toBe(200);
    expect(r.corpo).toMatchObject({
      meta_carbo_dia_g: null,
      totais: { total_g: 0, dias_com_registo: 0, maximo: null, dias_acima_da_meta: null },
    });
    expect(r.corpo.dias[0]).toMatchObject({ percentagem_da_meta: null, acima_da_meta: null });
  });

  it("pedidos inválidos → 400 (e 93 dias é o máximo)", async () => {
    for (const consulta of [
      "?de=10-03-2026",
      "?ate=ontem",
      "?de=2026-02-31",
      "?de=2026-03-10&ate=2026-03-09",
      "?de=2026-03-01&ate=2026-06-02",
    ]) {
      expect((await periodo(nut, ana, consulta)).status, consulta).toBe(400);
    }
    const maximo = await periodo(nut, ana, "?de=2026-03-01&ate=2026-06-01");
    expect(maximo.status).toBe(200);
    expect(maximo.corpo.total_dias).toBe(93);
  });

  it("só leitura: POST não existe", async () => {
    const r = await req("POST", `/users/${ana.usuario.id}/consumos/resumo-periodo`, {
      token: nut.token,
      json: {},
    });
    expect(r.status).toBeGreaterThanOrEqual(400);
  });

  it("as mesmas regras de acesso do resto dos consumos", async () => {
    for (const quem of [outraNut, rui, adm, ana])
      expect((await periodo(quem, ana)).status).toBe(403);
    expect((await periodo(nut, rui)).status).toBe(403);
    expect((await req("GET", `/users/${ana.usuario.id}/consumos/resumo-periodo`)).status).toBe(401);
    await req("DELETE", `/vinculos/${vinculoId}`, { token: ana.token });
    expect((await periodo(nut, ana)).status).toBe(403);
  });

  it("perder o papel de nutricionista corta o acesso", async () => {
    await req("PUT", `/users/${nut.usuario.id}/papel`, {
      token: adm.token,
      json: { papel: "usuario" },
    });
    expect((await periodo(nut, ana)).status).toBe(403);
  });

  it("convite ainda pendente não dá acesso", async () => {
    const outra = await criarUsuario("Pendente");
    await req("POST", "/vinculos", { token: nut.token, json: { email: outra.usuario.email } });
    expect((await periodo(nut, outra)).status).toBe(403);
  });
});

describe("resumo de vários dias do próprio usuário (GET /consumos/resumo-periodo)", () => {
  const meu = (quem, consulta = "") =>
    req("GET", `/consumos/resumo-periodo${consulta}`, { token: quem.token });

  it("devolve só os consumos de quem pergunta, no mesmo formato do nutricionista", async () => {
    const r = await meu(ana, "?de=2026-03-09&ate=2026-03-12");
    expect(r.status).toBe(200);
    expect(r.corpo).toMatchObject({
      de: "2026-03-09",
      ate: "2026-03-12",
      total_dias: 4,
      meta_carbo_dia_g: 200,
    });
    expect(r.corpo.dias.map((d) => d.data)).toEqual([
      "2026-03-09",
      "2026-03-10",
      "2026-03-11",
      "2026-03-12",
    ]);
    expect(r.corpo.dias[2]).toMatchObject({ total_g: 10, por_refeicao_g: { lanche: 10 } });
    expect(r.corpo.dias[0].total_g).toBe(0);

    // cada pessoa vê só o seu: o Rui tem 99 g no dia 10, o nutricionista 77 g
    expect((await meu(rui, "?de=2026-03-10&ate=2026-03-10")).corpo.totais.total_g).toBe(99);
    expect((await meu(nut, "?de=2026-03-10&ate=2026-03-10")).corpo.totais.total_g).toBe(77);
  });

  it("é igual ao que o nutricionista vinculado vê do mesmo paciente", async () => {
    await vincular(nut, ana);
    const consulta = "?de=2026-03-09&ate=2026-03-12";
    expect((await periodo(nut, ana, consulta)).corpo).toEqual((await meu(ana, consulta)).corpo);
  });

  it("os mesmos períodos e validações; sem datas, os últimos 7 dias", async () => {
    expect((await meu(ana)).corpo.total_dias).toBe(7);
    for (const consulta of [
      "?de=10-03-2026",
      "?de=2026-03-10&ate=2026-03-09",
      "?de=2026-03-01&ate=2026-06-02",
    ]) {
      expect((await meu(ana, consulta)).status, consulta).toBe(400);
    }
    expect((await meu(ana, "?de=2026-03-01&ate=2026-06-01")).corpo.total_dias).toBe(93);
  });

  it("sem perfil nem consumos: zeros e metas nulas", async () => {
    const nova = await criarUsuario("Nova");
    const r = await meu(nova, "?de=2026-03-09&ate=2026-03-10");
    expect(r.status).toBe(200);
    expect(r.corpo).toMatchObject({ meta_carbo_dia_g: null, totais: { total_g: 0, maximo: null } });
  });

  it("precisa de login e não é confundida com um id de consumo", async () => {
    expect((await req("GET", "/consumos/resumo-periodo")).status).toBe(401);
    expect((await meu(adm)).status).toBe(200); // qualquer usuário autenticado vê o seu (o do admin está vazio)
    expect((await meu(adm)).corpo.totais.total_g).toBe(0);
  });

  it("só leitura: não se escreve nesta rota", async () => {
    expect(
      (await req("POST", "/consumos/resumo-periodo", { token: ana.token, json: {} })).status,
    ).toBeGreaterThanOrEqual(400);
  });
});

describe("nutricionista com vínculo ativo", () => {
  beforeEach(async () => {
    vinculoId = await vincular(nut, ana);
  });

  it("lista só os consumos do paciente (não os dele nem de outros), mais recentes primeiro", async () => {
    const r = await lista(nut, ana);
    expect(r.status).toBe(200);
    expect(r.corpo).toMatchObject({ total: 3, pagina: 1, paginas: 1 });
    expect(r.corpo.dados.map((c) => c.refeicao)).toEqual(["lanche", "jantar", "almoco"]);
    expect(new Set(r.corpo.dados.map((c) => c.usuario_id))).toEqual(new Set([ana.usuario.id]));
    expect(r.corpo.dados.find((c) => c.refeicao === "jantar").receita).toMatchObject({
      nome: "Arroz da Ana",
    });
  });

  it("filtra por refeição, dia e intervalo, e pagina", async () => {
    expect((await lista(nut, ana, "?refeicao=jantar")).corpo.total).toBe(1);
    expect((await lista(nut, ana, "?data=2026-03-10")).corpo.total).toBe(2);
    expect((await lista(nut, ana, "?de=2026-03-11&ate=2026-03-11")).corpo.total).toBe(1);
    const p = await lista(nut, ana, "?limit=2&page=2");
    expect(p.corpo).toMatchObject({ total: 3, pagina: 2, paginas: 2 });
    expect(p.corpo.dados).toHaveLength(1);
  });

  it("filtros inválidos → 400", async () => {
    expect((await lista(nut, ana, "?refeicao=brunch")).status).toBe(400);
    expect((await lista(nut, ana, "?data=10-03-2026")).status).toBe(400);
    expect((await resumo(nut, ana, "?data=ontem")).status).toBe(400);
  });

  it("o resumo do dia é o do paciente, com a meta e a percentagem dele", async () => {
    const r = await resumo(nut, ana, "?data=2026-03-10");
    expect(r.status).toBe(200);
    expect(r.corpo.data).toBe("2026-03-10");
    expect(r.corpo.total_dia_g).toBeGreaterThan(30); // 30 avulso + a porção da receita
    expect(r.corpo).toMatchObject({ meta_carbo_dia_g: 200 });
    expect(r.corpo.percentagem_da_meta).toBeCloseTo((r.corpo.total_dia_g / 200) * 100, 1);
    expect(r.corpo.registos).toHaveLength(2);
    expect(r.corpo.registos.every((c) => c.usuario_id === ana.usuario.id)).toBe(true);
    // o resumo do próprio nutricionista (outra rota) continua a ser o dele
    const dele = await req("GET", "/consumos/resumo?data=2026-03-10", { token: nut.token });
    expect(dele.corpo.total_dia_g).toBe(77);
  });

  it("paciente sem consumos nem perfil: resumo vazio, sem erro", async () => {
    const nova = await criarUsuario("Nova");
    await vincular(nut, nova);
    const r = await resumo(nut, nova, "?data=2026-03-10");
    expect(r.status).toBe(200);
    expect(r.corpo).toMatchObject({
      total_dia_g: 0,
      meta_carbo_dia_g: null,
      percentagem_da_meta: null,
      registos: [],
    });
    expect((await lista(nut, nova)).corpo.total).toBe(0);
  });

  it("é só leitura: não cria, edita nem apaga consumos do paciente", async () => {
    const [registo] = await RegistoConsumo.findAll({ where: { usuario_id: ana.usuario.id } });
    const antes = await RegistoConsumo.count({ where: { usuario_id: ana.usuario.id } });
    const base = `/users/${ana.usuario.id}/consumos`;
    for (const [metodo, caminho, json] of [
      ["POST", base, { refeicao: "almoco", carbo_consumido_g: 5 }],
      ["PUT", `${base}/${registo.id}`, { carbo_consumido_g: 1 }],
      ["DELETE", `${base}/${registo.id}`],
      ["PUT", `/consumos/${registo.id}`, { carbo_consumido_g: 1 }], // as rotas normais continuam pessoais
      ["DELETE", `/consumos/${registo.id}`],
      ["GET", `/consumos/${registo.id}`],
    ]) {
      expect(
        (await req(metodo, caminho, { token: nut.token, json })).status,
        `${metodo} ${caminho}`,
      ).toBeGreaterThanOrEqual(400);
    }
    expect(await RegistoConsumo.count({ where: { usuario_id: ana.usuario.id } })).toBe(antes);
    expect((await RegistoConsumo.findByPk(registo.id)).carbo_consumido_g).toBe(
      registo.carbo_consumido_g,
    );
  });

  it("o vínculo vale só para esse paciente e esse nutricionista", async () => {
    expect((await lista(nut, rui)).status).toBe(403);
    expect((await resumo(nut, rui)).status).toBe(403);
    expect((await lista(outraNut, ana)).status).toBe(403);
    expect((await lista(rui, ana)).status).toBe(403);
    expect((await lista(adm, ana)).status).toBe(403);
    expect((await lista(nut, { usuario: { id: UUID_INEXISTENTE } })).status).toBe(403);
  });

  it("não é simétrico: o paciente não usa estas rotas, nem vê os consumos do nutricionista", async () => {
    expect((await lista(ana, nut)).status).toBe(403);
    expect((await lista(ana, ana)).status).toBe(403); // o paciente usa GET /consumos
    expect((await req("GET", "/consumos", { token: ana.token })).corpo.total).toBe(3);
  });

  it("terminar o vínculo corta o acesso aos consumos de imediato", async () => {
    expect((await lista(nut, ana)).status).toBe(200);
    await req("DELETE", `/vinculos/${vinculoId}`, { token: ana.token });
    expect((await lista(nut, ana)).status).toBe(403);
    expect((await resumo(nut, ana)).status).toBe(403);
  });

  it("perder o papel de nutricionista corta o acesso, mesmo com o vínculo gravado", async () => {
    await req("PUT", `/users/${nut.usuario.id}/papel`, {
      token: adm.token,
      json: { papel: "usuario" },
    });
    expect(await Vinculo.count({ where: { status: "ativo" } })).toBe(1);
    expect((await lista(nut, ana)).status).toBe(403);
    expect((await resumo(nut, ana)).status).toBe(403);
  });
});
