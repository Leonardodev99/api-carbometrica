import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import bcrypt from "bcryptjs";
import {
  iniciarServidor,
  criarCliente,
  limparBase,
  criarUsuario,
  capturarEmails,
  fechar,
  RedefinicaoSenha,
  SENHA,
} from "./helpers/ambiente.js";

// eslint-disable-next-line no-unused-vars
let req, emails, ana, rui;

const esqueci = (email) => req("POST", "/auth/esqueci-senha", { json: { email } });
const redefinir = (email, codigo, nova_senha = "novasenha99") =>
  req("POST", "/auth/redefinir-senha", { json: { email, codigo, nova_senha } });
const entrar = async (email, senha) =>
  (await req("POST", "/auth/login", { json: { email, senha } })).status;
// "envelhece" o pedido para saltar a espera de 60 s entre códigos
const recuar = (usuario, segundos) =>
  RedefinicaoSenha.update(
    { criado_em: new Date(Date.now() - segundos * 1000) },
    { where: { usuario_id: usuario.id } },
  );

beforeAll(() => {
  req = criarCliente(iniciarServidor());
});
afterAll(fechar);
beforeEach(async () => {
  await limparBase();
  emails = capturarEmails();
  ana = (await criarUsuario("Ana", "usuario", { nome: 'Ana <b>"X"</b>' })).usuario;
  rui = (await criarUsuario("Rui")).usuario;
});

describe("pedir o código", () => {
  it("sem email → 400", async () => {
    expect((await req("POST", "/auth/esqueci-senha", { json: {} })).status).toBe(400);
  });

  it("devolve a mesma resposta com e sem conta, e só envia email se a conta existe", async () => {
    const a = await esqueci(" ANA@teste.com ");
    const b = await esqueci("nao@existe.com");
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(a.corpo.mensagem).toBe(b.corpo.mensagem);
    expect(emails.enviados).toHaveLength(1);
    expect(emails.enviados[0].to).toBe("ana@teste.com");
  });

  it("email com código de 6 dígitos (texto e html), remetente e nome escapado", async () => {
    await esqueci("ana@teste.com");
    const [m] = emails.enviados;
    const codigo = emails.ultimoCodigo();
    expect(codigo).toMatch(/^\d{6}$/);
    expect(m.html).toContain(codigo);
    expect(m.from).toContain("nao-responder@exemplo.com");
    expect(m.html).not.toContain("<b>");
    expect(m.html).toContain("&lt;b&gt;");
  });

  it("na base fica só o hash do código, válido por ~15 min", async () => {
    await esqueci("ana@teste.com");
    const codigo = emails.ultimoCodigo();
    const reg = await RedefinicaoSenha.findOne({ where: { usuario_id: ana.id } });
    expect(reg.codigo_hash).not.toContain(codigo);
    expect(await bcrypt.compare(codigo, reg.codigo_hash)).toBe(true);
    // com o fuso +01:00 da ligação a gravar e a ler, o prazo tem de continuar a ser ~15 min
    expect(Math.abs(reg.expira_em.getTime() - Date.now() - 15 * 60_000)).toBeLessThan(10_000);
  });

  it("segundo pedido em menos de 1 minuto não envia outro email", async () => {
    await esqueci("ana@teste.com");
    await esqueci("ana@teste.com");
    expect(emails.enviados).toHaveLength(1);
  });

  it("depois de 1 minuto envia novo código e invalida o anterior", async () => {
    await esqueci("ana@teste.com");
    const c1 = emails.ultimoCodigo();
    await recuar(ana, 120);
    await esqueci("ana@teste.com");
    expect(emails.enviados).toHaveLength(2);
    expect(await RedefinicaoSenha.count({ where: { usuario_id: ana.id, usado_em: null } })).toBe(1);
    const c2 = emails.ultimoCodigo();
    if (c1 !== c2) expect((await redefinir("ana@teste.com", c1)).status).toBe(400);
  });

  it("falha do SMTP não rebenta o pedido", async () => {
    emails.falhar();
    expect((await esqueci("ana@teste.com")).status).toBe(200);
  });
});

describe("redefinir a senha", () => {
  let codigo;
  beforeEach(async () => {
    await esqueci("ana@teste.com");
    codigo = emails.ultimoCodigo();
  });

  it("campos em falta ou senha curta → 400 (e a senha curta não gasta tentativa)", async () => {
    expect(
      (await req("POST", "/auth/redefinir-senha", { json: { email: "ana@teste.com" } })).status,
    ).toBe(400);
    expect((await redefinir("ana@teste.com", codigo, "123")).status).toBe(400);
    const reg = await RedefinicaoSenha.findOne({ where: { usuario_id: ana.id } });
    expect(reg.tentativas).toBe(0);
  });

  it("código errado, com letras, de outra conta ou de email desconhecido → 400 e a senha fica", async () => {
    const errado = codigo === "000000" ? "111111" : "000000";
    expect((await redefinir("ana@teste.com", errado)).status).toBe(400);
    expect((await redefinir("ana@teste.com", "abcdef")).status).toBe(400);
    expect((await redefinir("rui@teste.com", codigo)).status).toBe(400);
    const r = await redefinir("nao@existe.com", codigo);
    expect(r.status).toBe(400);
    expect(r.corpo.erro).toMatch(/inválido ou expirado/);
    expect(await entrar("ana@teste.com", SENHA)).toBe(200);
  });

  it("5 erros bloqueiam o código, mesmo que depois se envie o certo", async () => {
    const errado = codigo === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) await redefinir("ana@teste.com", errado);
    expect((await redefinir("ana@teste.com", codigo)).status).toBe(400);
    expect(await entrar("ana@teste.com", SENHA)).toBe(200);
  });

  it("código certo: muda a senha, a antiga deixa de servir e as outras contas não são afetadas", async () => {
    const r = await redefinir("ANA@teste.com", codigo);
    expect(r.status).toBe(200);
    expect(r.corpo.mensagem).toMatch(/Senha redefinida/);
    expect(await entrar("ana@teste.com", "novasenha99")).toBe(200);
    expect(await entrar("ana@teste.com", SENHA)).toBe(401);
    expect(await entrar("rui@teste.com", SENHA)).toBe(200);
  });

  it("redefinir a senha termina as sessões abertas (token de antes do reset)", async () => {
    const antes = (
      await req("POST", "/auth/login", { json: { email: "ana@teste.com", senha: SENHA } })
    ).corpo.token;
    expect((await req("GET", "/auth/me", { token: antes })).status).toBe(200);
    expect((await redefinir("ana@teste.com", codigo)).status).toBe(200);
    expect((await req("GET", "/auth/me", { token: antes })).status).toBe(401);
    const depois = (
      await req("POST", "/auth/login", { json: { email: "ana@teste.com", senha: "novasenha99" } })
    ).corpo.token;
    expect((await req("GET", "/auth/me", { token: depois })).status).toBe(200);
  });

  it("código errado não termina sessões", async () => {
    const token = (
      await req("POST", "/auth/login", { json: { email: "ana@teste.com", senha: SENHA } })
    ).corpo.token;
    await redefinir("ana@teste.com", codigo === "000000" ? "111111" : "000000");
    expect((await req("GET", "/auth/me", { token })).status).toBe(200);
  });

  it("o código só serve uma vez e os registos ficam limpos", async () => {
    expect((await redefinir("ana@teste.com", codigo)).status).toBe(200);
    expect((await redefinir("ana@teste.com", codigo, "outrasenha1")).status).toBe(400);
    expect(await RedefinicaoSenha.count({ where: { usuario_id: ana.id } })).toBe(0);
  });

  it("código expirado → 400", async () => {
    await RedefinicaoSenha.update(
      { expira_em: new Date(Date.now() - 1000) },
      { where: { usuario_id: ana.id } },
    );
    expect((await redefinir("ana@teste.com", codigo)).status).toBe(400);
    expect(await entrar("ana@teste.com", SENHA)).toBe(200);
  });

  it("pedidos em paralelo com o código certo: só um vence (consumo atómico na base)", async () => {
    const respostas = await Promise.all(
      Array.from({ length: 4 }, () => redefinir("ana@teste.com", codigo, "paralela123")),
    );
    expect(respostas.filter((r) => r.status === 200)).toHaveLength(1);
  });
});
