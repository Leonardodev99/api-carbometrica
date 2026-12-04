import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  iniciarServidor,
  criarCliente,
  limparBase,
  criarUsuario,
  criarCatalogo,
  vigiarImagens,
  fechar,
  Usuario,
  Receita,
  RegistoConsumo,
  PerfilSaude,
  RedefinicaoSenha,
  Ingrediente,
} from "./helpers/ambiente.js";
import { PASTA_IMAGENS } from "../../src/config/multerConfig.js";

let req;
const imagens = vigiarImagens();
const falso = (nome) => writeFile(join(PASTA_IMAGENS, nome), "x");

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
});

describe("apagar usuário", () => {
  it("o próprio apaga-se; outro usuário comum não o consegue apagar", async () => {
    const ana = await criarUsuario("Ana");
    const rui = await criarUsuario("Rui");
    expect((await req("DELETE", `/users/${ana.usuario.id}`, { token: rui.token })).status).toBe(
      403,
    );
    expect(await Usuario.findByPk(ana.usuario.id)).not.toBeNull();
    expect((await req("DELETE", `/users/${ana.usuario.id}`, { token: ana.token })).status).toBe(
      204,
    );
    expect(await Usuario.findByPk(ana.usuario.id)).toBeNull();
  });

  it("apaga em cascata perfil, receitas, consumos e códigos de reset", async () => {
    const { arroz } = await criarCatalogo();
    const ana = await criarUsuario("Ana");
    const rui = await criarUsuario("Rui");
    await PerfilSaude.create({ usuario_id: ana.usuario.id, meta_carbo_dia_g: 150 });
    const receita = await Receita.create({ nome: "Receita X", usuario_id: ana.usuario.id });
    await RegistoConsumo.create({
      usuario_id: ana.usuario.id,
      refeicao: "almoco",
      carbo_consumido_g: 10,
      receita_id: receita.id,
    });
    await RegistoConsumo.create({
      usuario_id: rui.usuario.id,
      refeicao: "almoco",
      carbo_consumido_g: 20,
    });
    await RedefinicaoSenha.create({
      usuario_id: ana.usuario.id,
      codigo_hash: "x",
      expira_em: new Date(Date.now() + 60000),
    });

    expect((await req("DELETE", `/users/${ana.usuario.id}`, { token: ana.token })).status).toBe(
      204,
    );

    expect(await PerfilSaude.count({ where: { usuario_id: ana.usuario.id } })).toBe(0);
    expect(await Receita.count({ where: { usuario_id: ana.usuario.id } })).toBe(0);
    expect(await RegistoConsumo.count({ where: { usuario_id: ana.usuario.id } })).toBe(0);
    expect(await RedefinicaoSenha.count({ where: { usuario_id: ana.usuario.id } })).toBe(0);
    expect(await RegistoConsumo.count({ where: { usuario_id: rui.usuario.id } })).toBe(1); // do Rui fica
    expect(await Ingrediente.findByPk(arroz.id)).not.toBeNull(); // catálogo fica
  });

  it("ingredientes propostos/revistos pelo apagado ficam, com o autor a NULL", async () => {
    const { categoria } = await criarCatalogo();
    const ana = await criarUsuario("Ana");
    const nut = await criarUsuario("Nut", "nutricionista");
    const ing = await Ingrediente.create({
      nome_principal: "Feijão",
      carbo_100g: 20,
      categoria_id: categoria.id,
      status: "aprovado",
      proposto_por: ana.usuario.id,
      revisado_por: nut.usuario.id,
    });
    await req("DELETE", `/users/${ana.usuario.id}`, { token: ana.token });
    await req("DELETE", `/users/${nut.usuario.id}`, { token: nut.token });
    const depois = await Ingrediente.findByPk(ing.id);
    expect(depois).not.toBeNull();
    expect(depois.proposto_por).toBeNull();
    expect(depois.revisado_por).toBeNull();
  });

  it("apaga do disco a foto e as imagens das receitas do usuário (só as dele)", async () => {
    await falso("foto_ana.png");
    await falso("rec1.png");
    await falso("rec2.png");
    await falso("foto_rui.png");
    await falso("rec_rui.png");
    const ana = await criarUsuario("Ana", "usuario", { foto: "foto_ana.png" });
    const rui = await criarUsuario("Rui", "usuario", { foto: "foto_rui.png" });
    await Receita.create({ nome: "R1", usuario_id: ana.usuario.id, imagem: "rec1.png" });
    await Receita.create({ nome: "R2", usuario_id: ana.usuario.id, imagem: "rec2.png" });
    await Receita.create({ nome: "Sem imagem", usuario_id: ana.usuario.id });
    await Receita.create({ nome: "Do Rui", usuario_id: rui.usuario.id, imagem: "rec_rui.png" });

    expect((await req("DELETE", `/users/${ana.usuario.id}`, { token: ana.token })).status).toBe(
      204,
    );
    const sobra = imagens.novos().sort();
    expect(sobra).toEqual(["foto_rui.png", "rec_rui.png"]);
  });

  it("o consumo que apontava para uma receita apagada fica, com receita_id a NULL", async () => {
    const ana = await criarUsuario("Ana");
    const receita = await Receita.create({ nome: "Receita X", usuario_id: ana.usuario.id });
    const consumo = await RegistoConsumo.create({
      usuario_id: ana.usuario.id,
      refeicao: "jantar",
      carbo_consumido_g: 12,
      receita_id: receita.id,
    });
    expect((await req("DELETE", `/receitas/${receita.id}`, { token: ana.token })).status).toBe(204);
    const depois = await RegistoConsumo.findByPk(consumo.id);
    expect(depois).not.toBeNull();
    expect(depois.receita_id).toBeNull();
  });
});

describe("último administrador", () => {
  it("com 2 admins um pode apagar o outro; o último não se apaga (409)", async () => {
    const a1 = await criarUsuario("Adm1", "admin");
    const a2 = await criarUsuario("Adm2", "admin");
    expect((await req("DELETE", `/users/${a2.usuario.id}`, { token: a1.token })).status).toBe(204);
    expect((await req("DELETE", `/users/${a1.usuario.id}`, { token: a1.token })).status).toBe(409);
    expect(await Usuario.count({ where: { papel: "admin" } })).toBe(1);
  });

  it("o token de um usuário apagado deixa de valer", async () => {
    const ana = await criarUsuario("Ana");
    await req("DELETE", `/users/${ana.usuario.id}`, { token: ana.token });
    expect((await req("GET", `/users/${ana.usuario.id}`, { token: ana.token })).status).toBe(401);
  });
});
