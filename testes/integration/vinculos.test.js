import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import {
  iniciarServidor,
  criarCliente,
  limparBase,
  criarUsuario,
  fechar,
  Vinculo,
  Usuario,
  UUID_INEXISTENTE,
} from "./helpers/ambiente.js";

let req, ana, rui, nut, outraNut, adm;
const email = (p) => p.usuario.email;
const convidar = (quem, para) =>
  req("POST", "/vinculos", { token: quem.token, json: { email: email(para) } });
const aceitar = (quem, id) => req("POST", `/vinculos/${id}/aceitar`, { token: quem.token });
const terminar = (quem, id) => req("DELETE", `/vinculos/${id}`, { token: quem.token });
const listar = (quem, consulta = "") => req("GET", `/vinculos${consulta}`, { token: quem.token });
const perfil = (quem, alvo, sufixo = "") =>
  req("GET", `/users/${alvo.usuario.id}/perfil${sufixo}`, { token: quem.token });
const definir = (quem, alvo, json) =>
  req("PUT", `/users/${alvo.usuario.id}/perfil`, { token: quem.token, json });

// nutricionista e paciente já vinculados (convite do nutricionista, aceite pelo paciente)
async function vincular(n, p) {
  const c = await convidar(n, p);
  expect(c.status).toBe(201);
  const a = await aceitar(p, c.corpo.id);
  expect(a.status).toBe(200);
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
});

describe("enviar convites", () => {
  it("o nutricionista convida um paciente por email", async () => {
    const r = await convidar(nut, ana);
    expect(r.status).toBe(201);
    expect(r.corpo).toMatchObject({
      status: "pendente",
      enviado_por_mim: true,
      pode_aceitar: false,
      aceito_em: null,
    });
    expect(r.corpo.outro).toMatchObject({
      id: ana.usuario.id,
      nome: "Ana",
      email: email(ana),
      papel: "usuario",
    });
    expect(JSON.stringify(r.corpo)).not.toMatch(/senha|token_versao/);
    const linha = await Vinculo.findByPk(r.corpo.id);
    expect(linha).toMatchObject({
      nutricionista_id: nut.usuario.id,
      paciente_id: ana.usuario.id,
      convidado_por: nut.usuario.id,
    });
  });

  it("o usuário convida um nutricionista por email", async () => {
    const r = await convidar(ana, nut);
    expect(r.status).toBe(201);
    expect(r.corpo.outro).toMatchObject({ id: nut.usuario.id, papel: "nutricionista" });
    const linha = await Vinculo.findByPk(r.corpo.id);
    expect(linha).toMatchObject({
      nutricionista_id: nut.usuario.id,
      paciente_id: ana.usuario.id,
      convidado_por: ana.usuario.id,
    });
  });

  it("o email é normalizado (maiúsculas e espaços)", async () => {
    const r = await req("POST", "/vinculos", {
      token: nut.token,
      json: { email: `  ${email(ana).toUpperCase()} ` },
    });
    expect(r.status).toBe(201);
  });

  it("sem email, ou com email que não é texto → 400", async () => {
    for (const json of [
      {},
      { email: "" },
      { email: 5 },
      { email: ["a@b.com"] },
      { email: { $ne: 1 } },
    ]) {
      expect((await req("POST", "/vinculos", { token: nut.token, json })).status).toBe(400);
    }
    expect(await Vinculo.count()).toBe(0);
  });

  it("email inexistente e email de alguém do papel errado dão a mesma resposta 404", async () => {
    const casos = [
      { quem: nut, json: { email: "ninguem@teste.com" } },
      { quem: nut, json: { email: email(outraNut) } }, // nutricionista convida nutricionista
      { quem: nut, json: { email: email(nut) } }, // a si próprio
      { quem: nut, json: { email: email(adm) } },
      { quem: ana, json: { email: email(rui) } }, // usuário convida usuário
      { quem: ana, json: { email: email(ana) } },
      { quem: ana, json: { email: email(adm) } },
    ];
    const respostas = [];
    for (const { quem, json } of casos) {
      const r = await req("POST", "/vinculos", { token: quem.token, json });
      expect(r.status).toBe(404);
      respostas.push(r.corpo.erro);
    }
    expect(new Set(respostas.slice(0, 4)).size).toBe(1); // do ponto de vista do nutricionista: igual
    expect(new Set(respostas.slice(4)).size).toBe(1); // do ponto de vista do usuário: igual
    expect(await Vinculo.count()).toBe(0);
  });

  it("o admin não tem vínculos (403) e sem token → 401", async () => {
    expect((await convidar(adm, ana)).status).toBe(403);
    expect((await req("POST", "/vinculos", { json: { email: email(ana) } })).status).toBe(401);
    expect((await req("GET", "/vinculos")).status).toBe(401);
    expect((await req("POST", `/vinculos/${UUID_INEXISTENTE}/aceitar`)).status).toBe(401);
    expect((await req("DELETE", `/vinculos/${UUID_INEXISTENTE}`)).status).toBe(401);
  });

  it("convite repetido → 409; convite a quem já está vinculado → 409 dos dois lados", async () => {
    await convidar(nut, ana);
    const repetido = await convidar(nut, ana);
    expect(repetido.status).toBe(409);
    expect(await Vinculo.count()).toBe(1);

    const id = (await Vinculo.findOne()).id;
    await aceitar(ana, id);
    expect((await convidar(nut, ana)).status).toBe(409);
    expect((await convidar(ana, nut)).status).toBe(409);
    expect(await Vinculo.count()).toBe(1);
  });

  it("convites cruzados: se o outro lado já tinha convidado, o vínculo fica ativo logo", async () => {
    const primeiro = await convidar(nut, ana);
    const cruzado = await convidar(ana, nut);
    expect(cruzado.status).toBe(200);
    expect(cruzado.corpo).toMatchObject({
      id: primeiro.corpo.id,
      status: "ativo",
      pode_aceitar: false,
    });
    expect(cruzado.corpo.aceito_em).not.toBeNull();
    expect(await Vinculo.count()).toBe(1);
  });

  it("o mesmo paciente pode ter vários nutricionistas, e o nutricionista vários pacientes", async () => {
    await vincular(nut, ana);
    await vincular(outraNut, ana);
    await vincular(nut, rui);
    expect(await Vinculo.count({ where: { status: "ativo" } })).toBe(3);
  });

  it("a base de dados não aceita dois vínculos para o mesmo par", async () => {
    const dados = {
      nutricionista_id: nut.usuario.id,
      paciente_id: ana.usuario.id,
      convidado_por: ana.usuario.id,
    };
    await Vinculo.create(dados);
    await expect(Vinculo.create(dados)).rejects.toMatchObject({
      name: "SequelizeUniqueConstraintError",
    });
  });

  it("limite de convites: 20 por hora por usuário; o 21º → 429 e os outros não são afetados", async () => {
    vi.stubEnv("RATE_LIMIT_DISABLED", "false");
    try {
      for (let i = 0; i < 20; i++) expect((await convidar(nut, ana)).status).toBeLessThan(429);
      const r = await convidar(nut, ana);
      expect(r.status).toBe(429);
      expect(r.corpo.tentar_novamente_em_s).toBeGreaterThan(0);
      expect((await convidar(ana, nut)).status).toBeLessThan(429); // outro usuário, contador próprio
      expect((await listar(nut)).status).toBe(200); // só convidar conta
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("listar vínculos", () => {
  it("cada pessoa só vê os seus, com os dados da outra parte", async () => {
    await convidar(nut, ana);
    await vincular(outraNut, rui);

    const daAna = await listar(ana);
    expect(daAna.status).toBe(200);
    expect(daAna.corpo).toMatchObject({ total: 1, pagina: 1, paginas: 1 });
    expect(daAna.corpo.dados[0]).toMatchObject({
      status: "pendente",
      enviado_por_mim: false,
      pode_aceitar: true,
      outro: { id: nut.usuario.id, nome: "Nut", papel: "nutricionista" },
    });

    const doNut = await listar(nut);
    expect(doNut.corpo.dados).toHaveLength(1);
    expect(doNut.corpo.dados[0]).toMatchObject({
      enviado_por_mim: true,
      pode_aceitar: false,
      outro: { id: ana.usuario.id },
    });

    expect((await listar(adm)).corpo.total).toBe(0);
    expect(JSON.stringify(daAna.corpo)).not.toMatch(/senha|token_versao/);
  });

  it("filtra por status e valida o filtro", async () => {
    await convidar(nut, ana);
    await vincular(nut, rui);
    expect((await listar(nut, "?status=pendente")).corpo.dados.map((v) => v.outro.nome)).toEqual([
      "Ana",
    ]);
    expect((await listar(nut, "?status=ativo")).corpo.dados.map((v) => v.outro.nome)).toEqual([
      "Rui",
    ]);
    expect((await listar(nut)).corpo.total).toBe(2);
    expect((await listar(nut, "?status=apagado")).status).toBe(400);
  });

  it("pagina", async () => {
    await convidar(nut, ana);
    await convidar(nut, rui);
    const p1 = await listar(nut, "?limit=1&page=1");
    const p2 = await listar(nut, "?limit=1&page=2");
    expect(p1.corpo).toMatchObject({ total: 2, pagina: 1, paginas: 2 });
    expect(p1.corpo.dados).toHaveLength(1);
    expect(p2.corpo.dados).toHaveLength(1);
    expect(p1.corpo.dados[0].id).not.toBe(p2.corpo.dados[0].id);
  });
});

describe("aceitar", () => {
  it("quem recebeu o convite aceita (nos dois sentidos)", async () => {
    const a = await convidar(nut, ana);
    const r = await aceitar(ana, a.corpo.id);
    expect(r.status).toBe(200);
    expect(r.corpo).toMatchObject({
      status: "ativo",
      pode_aceitar: false,
      outro: { id: nut.usuario.id },
    });
    expect(r.corpo.aceito_em).not.toBeNull();
    expect((await Vinculo.findByPk(a.corpo.id)).status).toBe("ativo");

    const b = await convidar(rui, outraNut);
    expect((await aceitar(outraNut, b.corpo.id)).status).toBe(200);
  });

  it("quem enviou o convite não o pode aceitar (403)", async () => {
    const a = await convidar(nut, ana);
    expect((await aceitar(nut, a.corpo.id)).status).toBe(403);
    const b = await convidar(rui, outraNut);
    expect((await aceitar(rui, b.corpo.id)).status).toBe(403);
    expect(await Vinculo.count({ where: { status: "ativo" } })).toBe(0);
  });

  it("um terceiro (até o admin) recebe 404 e nada muda; id inexistente também", async () => {
    const a = await convidar(nut, ana);
    for (const quem of [rui, outraNut, adm])
      expect((await aceitar(quem, a.corpo.id)).status).toBe(404);
    expect((await aceitar(ana, UUID_INEXISTENTE)).status).toBe(404);
    expect((await aceitar(ana, "nao-e-um-id")).status).toBe(404);
    expect((await Vinculo.findByPk(a.corpo.id)).status).toBe("pendente");
  });

  it("aceitar um vínculo já ativo → 409", async () => {
    const id = await vincular(nut, ana);
    expect((await aceitar(ana, id)).status).toBe(409);
    expect((await aceitar(nut, id)).status).toBe(409);
  });
});

describe("recusar, cancelar e terminar", () => {
  it("quem recebeu recusa, quem enviou cancela (204) e a linha desaparece", async () => {
    const a = await convidar(nut, ana);
    expect((await terminar(ana, a.corpo.id)).status).toBe(204);
    const b = await convidar(nut, rui);
    expect((await terminar(nut, b.corpo.id)).status).toBe(204);
    expect(await Vinculo.count()).toBe(0);
  });

  it("qualquer dos dois termina um vínculo ativo", async () => {
    const a = await vincular(nut, ana);
    expect((await terminar(ana, a)).status).toBe(204);
    const b = await vincular(nut, rui);
    expect((await terminar(nut, b)).status).toBe(204);
    expect(await Vinculo.count()).toBe(0);
  });

  it("um terceiro (até o admin) recebe 404 e nada é apagado", async () => {
    const id = await vincular(nut, ana);
    for (const quem of [rui, outraNut, adm]) expect((await terminar(quem, id)).status).toBe(404);
    expect((await terminar(ana, UUID_INEXISTENTE)).status).toBe(404);
    expect(await Vinculo.count()).toBe(1);
  });

  it("depois de terminar, é possível convidar outra vez", async () => {
    const id = await vincular(nut, ana);
    await terminar(ana, id);
    expect((await convidar(nut, ana)).status).toBe(201);
  });

  it("apagar a conta de um dos lados apaga os vínculos", async () => {
    await vincular(nut, ana);
    await convidar(outraNut, ana);
    expect(
      (await req("DELETE", `/users/${ana.usuario.id}`, { token: ana.token })).status,
    ).toBeLessThan(300);
    expect(await Vinculo.count()).toBe(0);
    await vincular(nut, rui);
    await Usuario.destroy({ where: { id: nut.usuario.id } });
    expect(await Vinculo.count()).toBe(0);
  });
});

describe("acesso ao perfil de saúde do paciente", () => {
  it("sem vínculo, ou com convite ainda pendente, o nutricionista não vê nem edita (403)", async () => {
    expect((await perfil(nut, ana)).status).toBe(403);
    expect((await definir(nut, ana, { meta_carbo_dia_g: 150 })).status).toBe(403);

    await convidar(nut, ana);
    expect((await perfil(nut, ana)).status).toBe(403);
    expect((await definir(nut, ana, { meta_carbo_dia_g: 150 })).status).toBe(403);

    const doPaciente = await convidar(rui, nut);
    expect(doPaciente.status).toBe(201);
    expect((await perfil(nut, rui)).status).toBe(403); // convidado ainda não aceitou
    expect(await Vinculo.count({ where: { status: "ativo" } })).toBe(0);
  });

  it("com vínculo ativo o nutricionista vê e define as metas, e ficam como 'medico'", async () => {
    await vincular(nut, ana);
    expect((await perfil(nut, ana)).status).toBe(404); // ainda sem perfil: chegou ao controller

    const criado = await definir(nut, ana, {
      tipo_diabetes: "tipo_2",
      meta_carbo_dia_g: 150,
      meta_carbo_refeicao_g: 45,
    });
    expect(criado.status).toBe(201);
    expect(criado.corpo).toMatchObject({
      usuario_id: ana.usuario.id,
      definido_por: "medico",
      metas_definidas: true,
    });

    const visto = await perfil(ana, ana);
    expect(visto.corpo).toMatchObject({ meta_carbo_dia_g: 150, definido_por: "medico" });
    expect((await perfil(nut, ana)).corpo.meta_carbo_refeicao_g).toBe(45);

    // a paciente muda só o peso: a origem das metas mantém-se; muda uma meta: passa a 'proprio'
    expect((await definir(ana, ana, { peso_kg: 70 })).corpo.definido_por).toBe("medico");
    expect((await definir(ana, ana, { meta_carbo_dia_g: 140 })).corpo.definido_por).toBe("proprio");
    expect((await definir(nut, ana, { meta_carbo_dia_g: 130 })).corpo.definido_por).toBe("medico");
  });

  it("o vínculo vale só para esse paciente e esse nutricionista", async () => {
    await vincular(nut, ana);
    expect((await perfil(nut, rui)).status).toBe(403); // outro paciente
    expect((await definir(nut, rui, { meta_carbo_dia_g: 150 })).status).toBe(403);
    expect((await perfil(outraNut, ana)).status).toBe(403); // outro nutricionista
    expect((await definir(outraNut, ana, { meta_carbo_dia_g: 150 })).status).toBe(403);
    expect((await perfil(rui, ana)).status).toBe(403); // outro usuário
    expect((await perfil(nut, { usuario: { id: UUID_INEXISTENTE } })).status).toBe(403); // não revela se existe
  });

  it("o acesso não é simétrico: o paciente não ganha acesso ao perfil do nutricionista", async () => {
    await vincular(nut, ana);
    expect((await perfil(ana, nut)).status).toBe(403);
    expect((await definir(ana, nut, { meta_carbo_dia_g: 150 })).status).toBe(403);
  });

  it("o vínculo dá o progresso, mas a conta do paciente continua fechada", async () => {
    await vincular(nut, ana);
    await definir(ana, ana, { meta_carbo_dia_g: 150, meta_carbo_refeicao_g: 45 });
    const p = await perfil(nut, ana, "/progresso?consumido_g=75");
    expect(p.status).toBe(200);
    expect(p.corpo).toMatchObject({ meta_carbo_dia_g: 150, percentagem_do_dia: 50 });
    expect((await perfil(rui, ana, "/progresso")).status).toBe(403);
    expect((await perfil(outraNut, ana, "/progresso")).status).toBe(403);
    expect((await perfil(ana, ana, "/progresso")).status).toBe(200);
    expect((await perfil(adm, ana, "/progresso")).status).toBe(200);
    for (const [metodo, caminho, json] of [
      ["GET", `/users/${ana.usuario.id}`],
      ["PUT", `/users/${ana.usuario.id}`, { nome: "Outro Nome" }],
      ["DELETE", `/users/${ana.usuario.id}`],
    ]) {
      expect((await req(metodo, caminho, { token: nut.token, json })).status).toBe(403);
    }
    expect((await Usuario.findByPk(ana.usuario.id)).nome).toBe("Ana");
  });

  it("terminar o vínculo corta o acesso de imediato, de qualquer dos lados", async () => {
    const id = await vincular(nut, ana);
    await definir(nut, ana, { meta_carbo_dia_g: 150 });
    expect((await perfil(nut, ana)).status).toBe(200);
    await terminar(ana, id);
    expect((await perfil(nut, ana)).status).toBe(403);
    expect((await perfil(nut, ana, "/progresso")).status).toBe(403);
    expect((await definir(nut, ana, { meta_carbo_dia_g: 100 })).status).toBe(403);
    expect((await perfil(ana, ana)).corpo.meta_carbo_dia_g).toBe(150); // as metas ficam

    const outro = await vincular(nut, ana);
    await terminar(nut, outro);
    expect((await perfil(nut, ana)).status).toBe(403);
  });

  it("se o admin tira o papel de nutricionista, o acesso acaba mesmo com o vínculo gravado", async () => {
    await vincular(nut, ana);
    expect((await perfil(nut, ana)).status).toBe(404);
    const r = await req("PUT", `/users/${nut.usuario.id}/papel`, {
      token: adm.token,
      json: { papel: "usuario" },
    });
    expect(r.status).toBe(200);
    expect(await Vinculo.count({ where: { status: "ativo" } })).toBe(1);
    expect((await perfil(nut, ana)).status).toBe(403);
    expect((await definir(nut, ana, { meta_carbo_dia_g: 150 })).status).toBe(403);
  });

  it("o admin continua a ter acesso como antes, sem vínculo", async () => {
    expect((await definir(adm, ana, { meta_carbo_dia_g: 150 })).corpo.definido_por).toBe("medico");
    expect((await perfil(adm, ana)).status).toBe(200);
  });
});
