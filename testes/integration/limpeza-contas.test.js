import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import {
  iniciarServidor,
  criarCliente,
  limparBase,
  criarUsuario,
  capturarEmails,
  fechar,
  Usuario,
  ConfirmacaoEmail,
  SENHA,
} from "./helpers/ambiente.js";
import { limparContasNaoConfirmadas } from "../../src/services/LimpezaContasService.js";

const DIA = 24 * 60 * 60 * 1000;
const AGORA = new Date("2026-12-20T12:00:00.000Z");
let req;
const antes = (dias) => new Date(AGORA.getTime() - dias * DIA);
// cria a conta diretamente na base de dados, com a idade pedida
const conta = (nome, { dias = 0, confirmada = false, papel = "usuario" } = {}) =>
  criarUsuario(nome, papel, {
    criado_em: antes(dias),
    email_confirmado_em: confirmada ? antes(dias) : null,
  });
const emails = async () =>
  (await Usuario.findAll({ attributes: ["email"], order: [["email", "ASC"]] })).map((u) => u.email);

beforeAll(() => {
  req = criarCliente(iniciarServidor());
});
afterAll(fechar);
afterEach(() => vi.restoreAllMocks());
beforeEach(async () => {
  await limparBase();
  capturarEmails();
});

describe("limpeza das contas nunca confirmadas", () => {
  it("apaga as por confirmar com mais de 7 dias e só essas", async () => {
    await conta("Velha", { dias: 8 });
    await conta("Recente", { dias: 6 });
    await conta("VelhaOk", { dias: 400, confirmada: true });
    await conta("NovaOk", { dias: 1, confirmada: true });

    const r = await limparContasNaoConfirmadas({ agora: AGORA });
    expect(r).toMatchObject({ dias: 7, simulacao: false, encontradas: 1, apagadas: 1 });
    expect(await emails()).toEqual(["novaok@teste.com", "recente@teste.com", "velhaok@teste.com"]);
  });

  it("o limite é exato: exatamente 7 dias fica, um segundo a mais apaga", async () => {
    await conta("NoLimite", { dias: 7 });
    expect((await limparContasNaoConfirmadas({ agora: AGORA })).apagadas).toBe(0);
    await Usuario.update({ criado_em: new Date(antes(7).getTime() - 1000) }, { where: {} });
    expect((await limparContasNaoConfirmadas({ agora: AGORA })).apagadas).toBe(1);
  });

  it("só apaga usuários comuns: nutricionista ou admin por confirmar ficam", async () => {
    await conta("Nut", { dias: 30, papel: "nutricionista" });
    await conta("Adm", { dias: 30, papel: "admin" });
    await conta("Comum", { dias: 30 });
    expect((await limparContasNaoConfirmadas({ agora: AGORA })).apagadas).toBe(1);
    expect(await emails()).toEqual(["adm@teste.com", "nut@teste.com"]);
  });

  it("apaga em cascata os códigos de confirmação (e só os dessas contas)", async () => {
    const velha = await conta("Velha", { dias: 10 });
    const recente = await conta("Recente", { dias: 1 });
    await ConfirmacaoEmail.emitir(velha.usuario, velha.usuario.email);
    await ConfirmacaoEmail.emitir(recente.usuario, recente.usuario.email);
    expect(await ConfirmacaoEmail.count()).toBe(2);

    await limparContasNaoConfirmadas({ agora: AGORA });
    const restantes = await ConfirmacaoEmail.findAll();
    expect(restantes.map((c) => c.usuario_id)).toEqual([recente.usuario.id]);
  });

  it("simular só conta: não apaga nada", async () => {
    await conta("Velha1", { dias: 10 });
    await conta("Velha2", { dias: 20 });
    const r = await limparContasNaoConfirmadas({ agora: AGORA, simular: true });
    expect(r).toMatchObject({ simulacao: true, encontradas: 2, apagadas: 0 });
    expect(await Usuario.count()).toBe(2);
  });

  it("o prazo é configurável e valores inválidos voltam aos 7 dias (nunca 0 nem negativo)", async () => {
    await conta("Aa", { dias: 3 });
    await conta("Bb", { dias: 10 });
    expect((await limparContasNaoConfirmadas({ agora: AGORA, dias: 2 })).apagadas).toBe(2);

    for (const invalido of [0, -5, 1.5, "abc", null, NaN, "0"]) {
      await limparBase();
      await conta("Nova", { dias: 1 });
      await conta("Velha", { dias: 10 });
      const r = await limparContasNaoConfirmadas({ agora: AGORA, dias: invalido });
      expect(r.dias).toBe(7);
      expect(r.apagadas).toBe(1);
      expect(await Usuario.count()).toBe(1);
    }
  });

  it("apaga em vários lotes até acabar", async () => {
    for (let i = 0; i < 7; i++) await conta(`Velha${i}`, { dias: 10 });
    await conta("Recente", { dias: 1 });
    const r = await limparContasNaoConfirmadas({ agora: AGORA, lote: 3 });
    expect(r.apagadas).toBe(7);
    expect(await emails()).toEqual(["recente@teste.com"]);
  });

  it("sem nada para apagar não faz nada (e é idempotente)", async () => {
    expect(await limparContasNaoConfirmadas({ agora: AGORA })).toMatchObject({
      encontradas: 0,
      apagadas: 0,
    });
    await conta("Velha", { dias: 10 });
    await limparContasNaoConfirmadas({ agora: AGORA });
    expect((await limparContasNaoConfirmadas({ agora: AGORA })).apagadas).toBe(0);
  });

  it("depois da limpeza o email fica livre: não consegue entrar, mas pode registar-se de novo", async () => {
    const velha = await conta("Mauro", { dias: 10 });
    await limparContasNaoConfirmadas({ agora: AGORA });
    const login = await req("POST", "/auth/login", {
      json: { email: velha.usuario.email, senha: SENHA },
    });
    expect(login.status).toBe(401);
    const r = await req("POST", "/users", {
      json: { nome: "Mauro", email: velha.usuario.email, senha: SENHA },
    });
    expect(r.status).toBe(201);
  });

  it("registar outra vez um email por confirmar renova o prazo (a conta não é apagada logo a seguir)", async () => {
    // aqui usa-se o relógio real (o registo carimba a data de agora), por isso a conta tem 10 dias reais
    const velha = await criarUsuario("Mauro", "usuario", {
      criado_em: new Date(Date.now() - 10 * DIA),
      email_confirmado_em: null,
    });
    const r = await req("POST", "/users", {
      json: { nome: "Mauro", email: velha.usuario.email, senha: SENHA },
    });
    expect(r.status).toBe(201);
    const hoje = await Usuario.findOne({ where: { email: velha.usuario.email } });
    expect(Math.abs(Date.now() - hoje.criado_em.getTime())).toBeLessThan(60 * 1000);
    // a limpeza com a data de agora (o relógio real) não lhe toca
    expect((await limparContasNaoConfirmadas({ dias: 7 })).apagadas).toBe(0);
    expect(await Usuario.count({ where: { email: velha.usuario.email } })).toBe(1);
  });
});
