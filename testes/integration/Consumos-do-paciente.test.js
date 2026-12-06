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
