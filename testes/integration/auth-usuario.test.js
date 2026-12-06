import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import jwt from "jsonwebtoken";
import {
  iniciarServidor,
  criarCliente,
  limparBase,
  criarUsuario,
  fechar,
  Usuario,
  SENHA,
  UUID_INEXISTENTE,
} from "./helpers/ambiente.js";

let req;
beforeAll(() => {
  req = criarCliente(iniciarServidor());
});
afterAll(fechar);
beforeEach(limparBase);

describe("rotas protegidas", () => {
  it.each([
    ["GET", "/users"],
    ["GET", "/users/x"],
    ["GET", "/users/x/perfil"],
    ["GET", "/fontes-dados"],
    ["GET", "/categorias"],
    ["GET", "/ingredientes"],
    ["GET", "/receitas"],
    ["GET", "/consumos"],
    ["GET", "/consumos/resumo"],
    ["GET", "/auth/me"],
    ["POST", "/auth/logout-todos"],
    ["POST", "/ingredientes"],
    ["POST", "/receitas"],
    ["POST", "/consumos"],
    ["POST", "/fontes-dados"],
    ["POST", "/categorias"],
    ["PUT", "/users/x/papel"],
  ])("%s %s sem token → 401", async (metodo, caminho) => {
    expect((await req(metodo, caminho)).status).toBe(401);
  });

  it.each([
    ["POST", "/auth/login"],
    ["POST", "/auth/esqueci-senha"],
    ["POST", "/auth/redefinir-senha"],
    ["POST", "/auth/refresh"],
    ["POST", "/auth/logout"],
    ["POST", "/users"],
  ])("%s %s é pública (sem token não dá 401)", async (metodo, caminho) => {
    expect((await req(metodo, caminho, { json: {} })).status).toBe(400);
  });
});

describe("registo", () => {
  it("cria usuário com papel 'usuario' e sem expor a senha", async () => {
    const r = await req("POST", "/users", {
      json: { nome: "Ana", email: "ana@teste.com", senha: SENHA },
    });
    expect(r.status).toBe(201);
    expect(r.corpo.papel).toBe("usuario");
    expect(r.corpo).not.toHaveProperty("senha_hash");
    expect(r.corpo).not.toHaveProperty("senha");
  });

  it("ignora um papel enviado pelo cliente (não se cria admin pelo registo)", async () => {
    const r = await req("POST", "/users", {
      json: { nome: "Ana", email: "ana@teste.com", senha: SENHA, papel: "admin" },
    });
    expect(r.status).toBe(201);
    expect(r.corpo.papel).toBe("usuario");
    expect((await Usuario.findOne({ where: { email: "ana@teste.com" } })).papel).toBe("usuario");
  });

  it("guarda a senha só como hash", async () => {
    await req("POST", "/users", { json: { nome: "Ana", email: "ana@teste.com", senha: SENHA } });
    const u = await Usuario.findOne({ where: { email: "ana@teste.com" } });
    expect(u.senha_hash).not.toContain(SENHA);
    expect(u.senha_hash).toMatch(/^\$2[aby]\$/);
  });

  it("email repetido → 409 (restrição UNIQUE da base de dados)", async () => {
    const corpo = { nome: "Ana", email: "ana@teste.com", senha: SENHA };
    expect((await req("POST", "/users", { json: corpo })).status).toBe(201);
    expect((await req("POST", "/users", { json: corpo })).status).toBe(409);
    expect(await Usuario.count()).toBe(1);
  });

  it("dados inválidos → 400", async () => {
    expect((await req("POST", "/users", { json: {} })).status).toBe(400);
    expect(
      (
        await req("POST", "/users", {
          json: { nome: "Ana", email: "isto-nao-e-email", senha: SENHA },
        })
      ).status,
    ).toBe(400);
  });
});

describe("login e sessão", () => {
  beforeEach(() => criarUsuario("Ana"));

  it("login devolve token e o usuário (sem senha_hash)", async () => {
    const r = await req("POST", "/auth/login", {
      json: { email: " ANA@teste.com ", senha: SENHA },
    });
    expect(r.status).toBe(200);
    expect(r.corpo.token).toBeTruthy();
    expect(r.corpo.usuario).not.toHaveProperty("senha_hash");
  });

  it("senha errada e email desconhecido dão ambos 401", async () => {
    expect(
      (await req("POST", "/auth/login", { json: { email: "ana@teste.com", senha: "errada123" } }))
        .status,
    ).toBe(401);
    expect(
      (await req("POST", "/auth/login", { json: { email: "x@teste.com", senha: SENHA } })).status,
    ).toBe(401);
  });

  it("campos em falta ou que não são texto → 400", async () => {
    expect((await req("POST", "/auth/login", { json: {} })).status).toBe(400);
    expect(
      (await req("POST", "/auth/login", { json: { email: "ana@teste.com", senha: { $ne: 1 } } }))
        .status,
    ).toBe(400);
  });

  it("o token do login abre /auth/me", async () => {
    const { corpo } = await req("POST", "/auth/login", {
      json: { email: "ana@teste.com", senha: SENHA },
    });
    const me = await req("GET", "/auth/me", { token: corpo.token });
    expect(me.status).toBe(200);
    expect(me.corpo.email).toBe("ana@teste.com");
    expect(me.corpo).not.toHaveProperty("senha_hash");
  });

  it("JSON malformado → 400", async () => {
    const r = await req("POST", "/auth/login", {
      headers: { "Content-Type": "application/json" },
      form: "{email:",
    });
    expect(r.status).toBe(400);
  });
});

describe("validação do token contra a base de dados", () => {
  it("token de outro segredo, expirado ou lixo → 401", async () => {
    const { usuario } = await criarUsuario("Ana");
    const segredo = process.env.TOKEN_SECRET;
    expect(
      (await req("GET", "/auth/me", { token: jwt.sign({ id: usuario.id }, "outro") })).status,
    ).toBe(401);
    const expirado = await req("GET", "/auth/me", {
      token: jwt.sign({ id: usuario.id }, segredo, { expiresIn: -10 }),
    });
    expect(expirado.status).toBe(401);
    expect(expirado.corpo.erro).toMatch(/expirado/);
    expect((await req("GET", "/auth/me", { token: "abc.def.ghi" })).status).toBe(401);
  });

  it("o papel vem da base de dados: promover vale já, sem novo login", async () => {
    const { usuario, token } = await criarUsuario("Ana");
    expect((await req("GET", "/users", { token })).status).toBe(403);
    await usuario.update({ papel: "admin" });
    expect((await req("GET", "/users", { token })).status).toBe(200);
  });

  it("papel forjado dentro do token não conta", async () => {
    const { usuario } = await criarUsuario("Ana");
    const forjado = jwt.sign({ id: usuario.id, papel: "admin" }, process.env.TOKEN_SECRET);
    expect((await req("GET", "/users", { token: forjado })).status).toBe(403);
  });

  it("usuário apagado: o token deixa de valer", async () => {
    const { usuario, token } = await criarUsuario("Ana");
    await usuario.destroy();
    expect((await req("GET", "/auth/me", { token })).status).toBe(401);
  });
});

describe("sessões terminam quando a senha muda", () => {
  it("alterar a senha: o token antigo deixa de valer e o novo (devolvido) funciona", async () => {
    const ana = await criarUsuario("Ana");
    expect((await req("GET", "/auth/me", { token: ana.token })).status).toBe(200);

    const r = await req("PUT", "/users/me/senha", {
      token: ana.token,
      json: { senha_atual: SENHA, nova_senha: "novasenha99" },
    });
    expect(r.status).toBe(200);
    expect(r.corpo.token).toBeTruthy();
    expect(r.corpo.token).not.toBe(ana.token);

    const velho = await req("GET", "/auth/me", { token: ana.token });
    expect(velho.status).toBe(401);
    expect(velho.corpo.erro).toMatch(/Sessão terminada/);
    expect((await req("GET", "/auth/me", { token: r.corpo.token })).status).toBe(200);
  });

  it("outra sessão da mesma conta (login anterior) também termina", async () => {
    await criarUsuario("Ana");
    const telemovel = (
      await req("POST", "/auth/login", { json: { email: "ana@teste.com", senha: SENHA } })
    ).corpo.token;
    const portatil = (
      await req("POST", "/auth/login", { json: { email: "ana@teste.com", senha: SENHA } })
    ).corpo.token;
    await req("PUT", "/users/me/senha", {
      token: portatil,
      json: { senha_atual: SENHA, nova_senha: "novasenha99" },
    });
    expect((await req("GET", "/auth/me", { token: telemovel })).status).toBe(401);
    expect((await req("GET", "/auth/me", { token: portatil })).status).toBe(401);
  });

  it("senha atual errada não termina nenhuma sessão", async () => {
    const ana = await criarUsuario("Ana");
    await req("PUT", "/users/me/senha", {
      token: ana.token,
      json: { senha_atual: "errada123", nova_senha: "novasenha99" },
    });
    expect((await req("GET", "/auth/me", { token: ana.token })).status).toBe(200);
  });

  it("um novo login depois da mudança dá um token válido", async () => {
    const ana = await criarUsuario("Ana");
    await req("PUT", "/users/me/senha", {
      token: ana.token,
      json: { senha_atual: SENHA, nova_senha: "novasenha99" },
    });
    const novo = await req("POST", "/auth/login", {
      json: { email: "ana@teste.com", senha: "novasenha99" },
    });
    expect((await req("GET", "/auth/me", { token: novo.corpo.token })).status).toBe(200);
  });

  it("mudar a senha de uma conta não afeta as sessões das outras", async () => {
    const ana = await criarUsuario("Ana");
    const rui = await criarUsuario("Rui");
    await req("PUT", "/users/me/senha", {
      token: ana.token,
      json: { senha_atual: SENHA, nova_senha: "novasenha99" },
    });
    expect((await req("GET", "/auth/me", { token: rui.token })).status).toBe(200);
  });

  it("a versão da sessão não aparece em nenhuma resposta", async () => {
    const ana = await criarUsuario("Ana");
    const adm = await criarUsuario("Adm", "admin");
    const me = await req("GET", "/auth/me", { token: ana.token });
    const lista = await req("GET", "/users", { token: adm.token });
    expect(JSON.stringify(me.corpo)).not.toContain("token_versao");
    expect(JSON.stringify(lista.corpo)).not.toContain("token_versao");
  });
});

describe("gestão de usuários", () => {
  it("só admin lista usuários; resposta sem senha_hash", async () => {
    const { token: tAna } = await criarUsuario("Ana");
    const { token: tAdm } = await criarUsuario("Adm", "admin");
    expect((await req("GET", "/users", { token: tAna })).status).toBe(403);
    const r = await req("GET", "/users", { token: tAdm });
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.corpo)).not.toContain("senha_hash");
  });

  it("usuário vê e edita a si, mas não a outro (403)", async () => {
    const ana = await criarUsuario("Ana");
    const rui = await criarUsuario("Rui");
    expect((await req("GET", `/users/${ana.usuario.id}`, { token: ana.token })).status).toBe(200);
    expect((await req("GET", `/users/${rui.usuario.id}`, { token: ana.token })).status).toBe(403);
    expect(
      (await req("PUT", `/users/${rui.usuario.id}`, { token: ana.token, json: { nome: "Hack" } }))
        .status,
    ).toBe(403);
    expect((await Usuario.findByPk(rui.usuario.id)).nome).toBe("Rui");
  });

  it("editar não deixa mudar o próprio papel", async () => {
    const ana = await criarUsuario("Ana");
    await req("PUT", `/users/${ana.usuario.id}`, {
      token: ana.token,
      json: { nome: "Ana B", papel: "admin" },
    });
    const u = await Usuario.findByPk(ana.usuario.id);
    expect(u.nome).toBe("Ana B");
    expect(u.papel).toBe("usuario");
  });

  it("só admin muda papéis; o valor tem de existir", async () => {
    const ana = await criarUsuario("Ana");
    const adm = await criarUsuario("Adm", "admin");
    expect(
      (
        await req("PUT", `/users/${ana.usuario.id}/papel`, {
          token: ana.token,
          json: { papel: "admin" },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await req("PUT", `/users/${ana.usuario.id}/papel`, {
          token: adm.token,
          json: { papel: "rei" },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await req("PUT", `/users/${ana.usuario.id}/papel`, {
          token: adm.token,
          json: { papel: "nutricionista" },
        })
      ).status,
    ).toBe(200);
    expect((await Usuario.findByPk(ana.usuario.id)).papel).toBe("nutricionista");
  });

  it("alterar senha com a senha atual; a antiga deixa de servir", async () => {
    const ana = await criarUsuario("Ana");
    const errada = await req("PUT", "/users/me/senha", {
      token: ana.token,
      json: { senha_atual: "errada123", nova_senha: "novasenha99" },
    });
    expect(errada.status).toBeGreaterThanOrEqual(400);
    const certa = await req("PUT", "/users/me/senha", {
      token: ana.token,
      json: { senha_atual: SENHA, nova_senha: "novasenha99" },
    });
    expect(certa.status).toBe(200);
    expect(
      (await req("POST", "/auth/login", { json: { email: "ana@teste.com", senha: SENHA } })).status,
    ).toBe(401);
    expect(
      (await req("POST", "/auth/login", { json: { email: "ana@teste.com", senha: "novasenha99" } }))
        .status,
    ).toBe(200);
  });

  it("usuário inexistente → 404 para o admin", async () => {
    const adm = await criarUsuario("Adm", "admin");
    expect((await req("GET", `/users/${UUID_INEXISTENTE}`, { token: adm.token })).status).toBe(404);
  });
});
