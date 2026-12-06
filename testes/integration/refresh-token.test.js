import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import jwt from "jsonwebtoken";
import {
  iniciarServidor,
  criarCliente,
  limparBase,
  criarUsuario,
  fechar,
  connection,
  Usuario,
  Sessao,
  SENHA,
} from "./helpers/ambiente.js";
import { hashDoToken } from "../../src/models/Sessao.js";

let req;
beforeAll(() => {
  req = criarCliente(iniciarServidor());
});
afterAll(fechar);
beforeEach(limparBase);
afterEach(() => vi.unstubAllEnvs());

const login = async (email = "ana@teste.com", senha = SENHA, headers = {}) =>
  (await req("POST", "/auth/login", { json: { email, senha }, headers })).corpo;
const renovar = (refresh_token) => req("POST", "/auth/refresh", { json: { refresh_token } });
const eu = (token) => req("GET", "/auth/me", { token });

describe("login emite token de acesso + refresh token", () => {
  beforeEach(() => criarUsuario("Ana"));

  it("devolve token, refresh_token e o usuário; só o hash do refresh fica na base de dados", async () => {
    const r = await login();
    expect(r.token).toBeTruthy();
    expect(r.refresh_token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(r.usuario).not.toHaveProperty("senha_hash");

    const linhas = await Sessao.findAll();
    expect(linhas).toHaveLength(1);
    expect(linhas[0].token_hash).toBe(hashDoToken(r.refresh_token));
    expect(JSON.stringify(linhas[0].toJSON())).not.toContain(r.refresh_token);
    expect(linhas[0].usado_em).toBeNull();
    expect(linhas[0].revogado_em).toBeNull();
  });

  it("guarda o user-agent, e a validade é de ~30 dias", async () => {
    await login("ana@teste.com", SENHA, { "User-Agent": "CarboMetrica/1.0 (Android)" });
    const s = await Sessao.findOne();
    expect(s.user_agent).toBe("CarboMetrica/1.0 (Android)");
    const dias = (s.expira_em.getTime() - Date.now()) / 86_400_000;
    expect(dias).toBeGreaterThan(29.9);
    expect(dias).toBeLessThan(30.1);
  });

  it("REFRESH_TOKEN_DIAS muda a validade", async () => {
    vi.stubEnv("REFRESH_TOKEN_DIAS", "7");
    await login();
    const s = await Sessao.findOne();
    expect((s.expira_em.getTime() - Date.now()) / 86_400_000).toBeLessThan(7.1);
  });

  it("cada login abre uma sessão (família) própria", async () => {
    await login();
    await login();
    const familias = new Set((await Sessao.findAll()).map((s) => s.familia_id));
    expect(familias.size).toBe(2);
  });

  it("login falhado não cria sessão", async () => {
    await req("POST", "/auth/login", { json: { email: "ana@teste.com", senha: "errada123" } });
    expect(await Sessao.count()).toBe(0);
  });

  it("o token de acesso do login expira em 15 minutos quando TOKEN_EXPIRATION não está definido", async () => {
    vi.stubEnv("TOKEN_EXPIRATION", "");
    const { token } = await login();
    const c = jwt.decode(token);
    expect(c.exp - c.iat).toBe(15 * 60);
  });
});

describe("POST /auth/refresh", () => {
  beforeEach(() => criarUsuario("Ana"));

  it("troca o refresh token por um token de acesso novo (que funciona) e um refresh token novo", async () => {
    const inicial = await login();
    const r = await renovar(inicial.refresh_token);
    expect(r.status).toBe(200);
    expect(r.corpo.token).toBeTruthy();
    expect(r.corpo.refresh_token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(r.corpo.refresh_token).not.toBe(inicial.refresh_token);
    expect((await eu(r.corpo.token)).status).toBe(200);
    expect(r.corpo).not.toHaveProperty("usuario");
  });

  it("rotação: o token antigo fica gasto e o novo pertence à mesma família", async () => {
    const inicial = await login();
    const r = await renovar(inicial.refresh_token);
    const antigo = await Sessao.findOne({
      where: { token_hash: hashDoToken(inicial.refresh_token) },
    });
    const novo = await Sessao.findOne({
      where: { token_hash: hashDoToken(r.corpo.refresh_token) },
    });
    expect(antigo.usado_em).not.toBeNull();
    expect(novo.usado_em).toBeNull();
    expect(novo.familia_id).toBe(antigo.familia_id);
  });

  it("pode renovar-se várias vezes seguidas", async () => {
    let atual = (await login()).refresh_token;
    for (let i = 0; i < 4; i++) {
      const r = await renovar(atual);
      expect(r.status).toBe(200);
      atual = r.corpo.refresh_token;
    }
    expect(await Sessao.count()).toBe(5);
  });

  it("o papel vem sempre da base de dados no novo token de acesso", async () => {
    const inicial = await login();
    await Usuario.update({ papel: "admin" }, { where: { email: "ana@teste.com" } });
    const r = await renovar(inicial.refresh_token);
    expect((await eu(r.corpo.token)).corpo.papel).toBe("admin");
  });

  it("campo em falta ou que não é texto → 400", async () => {
    expect((await req("POST", "/auth/refresh", { json: {} })).status).toBe(400);
    expect(
      (await req("POST", "/auth/refresh", { json: { refresh_token: { $ne: 1 } } })).status,
    ).toBe(400);
    expect((await req("POST", "/auth/refresh", { json: { refresh_token: 123 } })).status).toBe(400);
  });

  it.each([
    ["lixo", "isto-nao-e-um-token"],
    ["com o tamanho certo mas desconhecido", "A".repeat(43)],
    ["o token de acesso (JWT) não serve como refresh", null],
  ])("token inválido (%s) → 401 com a mesma mensagem", async (_n, valor) => {
    const token = valor ?? (await login()).token;
    const r = await renovar(token);
    expect(r.status).toBe(401);
    expect(r.corpo.erro).toBe("Sessão inválida ou expirada. Entra novamente");
  });

  it("refresh token expirado → 401", async () => {
    const { refresh_token } = await login();
    await Sessao.update({ expira_em: new Date(Date.now() - 1000) }, { where: {} });
    expect((await renovar(refresh_token)).status).toBe(401);
  });

  it("o refresh token não abre rotas protegidas (não é um token de acesso)", async () => {
    const { refresh_token } = await login();
    expect((await eu(refresh_token)).status).toBe(401);
  });

  it("usuário apagado: as sessões desaparecem e o refresh falha", async () => {
    const { refresh_token } = await login();
    await Usuario.destroy({ where: { email: "ana@teste.com" } });
    expect(await Sessao.count()).toBe(0);
    expect((await renovar(refresh_token)).status).toBe(401);
  });
});

describe("reutilização de um refresh token (roubo)", () => {
  beforeEach(() => criarUsuario("Ana"));

  it("usar um token já gasto revoga a família inteira, incluindo o token novo", async () => {
    const t1 = (await login()).refresh_token;
    const t2 = (await renovar(t1)).corpo.refresh_token; // o dono renova

    const ladrao = await renovar(t1); // alguém reutiliza o antigo
    expect(ladrao.status).toBe(401);

    // o token novo do dono também deixou de valer: tem de entrar de novo
    expect((await renovar(t2)).status).toBe(401);
    const linhas = await Sessao.findAll();
    expect(linhas.every((s) => s.revogado_em !== null)).toBe(true);
  });

  it("o ladrão que renova primeiro é apanhado quando o dono aparece", async () => {
    const t1 = (await login()).refresh_token;
    const ladrao = await renovar(t1); // o ladrão gasta t1
    expect(ladrao.status).toBe(200);
    const dono = await renovar(t1); // o dono ainda tem t1
    expect(dono.status).toBe(401);
    expect((await renovar(ladrao.corpo.refresh_token)).status).toBe(401); // o ladrão também cai
  });

  it("não afeta as outras sessões (dispositivos) da mesma conta", async () => {
    const telemovel = (await login()).refresh_token;
    const portatil = (await login()).refresh_token;
    const novo = (await renovar(telemovel)).corpo.refresh_token;
    await renovar(telemovel); // reutilização no telemóvel
    expect((await renovar(novo)).status).toBe(401);
    expect((await renovar(portatil)).status).toBe(200); // o portátil continua
  });

  it("corrida: se outro pedido gasta o token entre a verificação e a troca, este falha e a família é revogada", async () => {
    const t1 = (await login()).refresh_token;
    const original = Usuario.findByPk.bind(Usuario);
    // simula o "outro pedido" a gastar o token justamente depois da verificação inicial
    vi.spyOn(Usuario, "findByPk").mockImplementationOnce(async (...args) => {
      await Sessao.update({ usado_em: new Date() }, { where: { token_hash: hashDoToken(t1) } });
      return original(...args);
    });

    expect((await renovar(t1)).status).toBe(401);
    const linhas = await Sessao.findAll();
    expect(linhas).toHaveLength(1); // não nasceu nenhum token novo
    expect(linhas[0].revogado_em).not.toBeNull();
  });

  // Em paralelo a sério só faz sentido no MySQL (o SQLite em memória tem uma única ligação).
  it.skipIf(connection.getDialect() !== "mysql")(
    "dois pedidos realmente em simultâneo com o mesmo token: só um é aceite",
    async () => {
      const t1 = (await login()).refresh_token;
      const [a, b] = await Promise.all([renovar(t1), renovar(t1)]);
      expect([a.status, b.status].sort()).toEqual([200, 401]);
    },
  );
});

describe("mudar a senha termina os refresh tokens", () => {
  it("alterar a senha: as outras sessões não renovam; a atual recebe um refresh novo e continua", async () => {
    await criarUsuario("Ana");
    const telemovel = await login();
    const portatil = await login();

    const r = await req("PUT", "/users/me/senha", {
      token: portatil.token,
      json: { senha_atual: SENHA, nova_senha: "novasenha99" },
    });
    expect(r.status).toBe(200);
    expect(r.corpo.refresh_token).toMatch(/^[A-Za-z0-9_-]{43}$/);

    expect((await renovar(telemovel.refresh_token)).status).toBe(401);
    expect((await renovar(portatil.refresh_token)).status).toBe(401);

    const continua = await renovar(r.corpo.refresh_token); // a sessão atual segue
    expect(continua.status).toBe(200);
    expect((await eu(continua.corpo.token)).status).toBe(200);
  });

  it("senha atual errada não termina nada", async () => {
    await criarUsuario("Ana");
    const s = await login();
    await req("PUT", "/users/me/senha", {
      token: s.token,
      json: { senha_atual: "errada123", nova_senha: "novasenha99" },
    });
    expect((await renovar(s.refresh_token)).status).toBe(200);
  });

  it("não afeta outras contas", async () => {
    await criarUsuario("Ana");
    await criarUsuario("Rui");
    const ana = await login("ana@teste.com");
    const rui = await login("rui@teste.com");
    await req("PUT", "/users/me/senha", {
      token: ana.token,
      json: { senha_atual: SENHA, nova_senha: "novasenha99" },
    });
    expect((await renovar(rui.refresh_token)).status).toBe(200);
  });
});

describe("logout", () => {
  beforeEach(() => criarUsuario("Ana"));

  it("termina só a sessão deste dispositivo (204) e o refresh deixa de funcionar", async () => {
    const telemovel = await login();
    const portatil = await login();
    const novo = (await renovar(telemovel.refresh_token)).corpo.refresh_token;

    const r = await req("POST", "/auth/logout", { json: { refresh_token: novo } });
    expect(r.status).toBe(204);

    expect((await renovar(novo)).status).toBe(401);
    expect((await renovar(portatil.refresh_token)).status).toBe(200);
  });

  it("funciona sem token de acesso (já expirado) e é idempotente", async () => {
    const { refresh_token } = await login();
    expect((await req("POST", "/auth/logout", { json: { refresh_token } })).status).toBe(204);
    expect((await req("POST", "/auth/logout", { json: { refresh_token } })).status).toBe(204);
    expect(
      (await req("POST", "/auth/logout", { json: { refresh_token: "A".repeat(43) } })).status,
    ).toBe(204);
  });

  it("sem refresh_token → 400", async () => {
    expect((await req("POST", "/auth/logout", { json: {} })).status).toBe(400);
  });

  it("logout-todos: termina todos os dispositivos, também os tokens de acesso", async () => {
    const telemovel = await login();
    const portatil = await login();

    const r = await req("POST", "/auth/logout-todos", { token: telemovel.token });
    expect(r.status).toBe(204);

    expect((await renovar(telemovel.refresh_token)).status).toBe(401);
    expect((await renovar(portatil.refresh_token)).status).toBe(401);
    expect((await eu(telemovel.token)).status).toBe(401);
    expect((await eu(portatil.token)).status).toBe(401);

    // um novo login funciona
    const novo = await login();
    expect((await eu(novo.token)).status).toBe(200);
  });

  it("logout-todos precisa de token e não mexe nas outras contas", async () => {
    expect((await req("POST", "/auth/logout-todos")).status).toBe(401);
    await criarUsuario("Rui");
    const ana = await login("ana@teste.com");
    const rui = await login("rui@teste.com");
    await req("POST", "/auth/logout-todos", { token: ana.token });
    expect((await renovar(rui.refresh_token)).status).toBe(200);
  });
});

describe("limpeza e privacidade", () => {
  beforeEach(() => criarUsuario("Ana"));

  it("um login apaga as sessões expiradas do usuário, mas guarda as usadas ainda válidas", async () => {
    const t1 = (await login()).refresh_token;
    await renovar(t1); // t1 fica "usado" mas ainda dentro da validade
    await Sessao.create({
      usuario_id: (await Usuario.findOne()).id,
      familia_id: "00000000-0000-4000-8000-000000000001",
      token_hash: "x".repeat(64),
      expira_em: new Date(Date.now() - 1000),
    });
    expect(await Sessao.count()).toBe(3);

    await login();
    const hashes = (await Sessao.findAll()).map((s) => s.token_hash);
    expect(hashes).not.toContain("x".repeat(64)); // a expirada foi
    expect(hashes).toContain(hashDoToken(t1)); // a usada fica (deteta reutilização)
  });

  it("nenhuma resposta expõe a tabela de sessões nem a versão da sessão", async () => {
    const s = await login();
    const me = await eu(s.token);
    expect(JSON.stringify(me.corpo)).not.toMatch(/token_hash|token_versao|refresh/);
  });
});

describe("limite de pedidos em /auth/refresh e /auth/logout", () => {
  it("ao 61.º pedido do mesmo IP → 429", async () => {
    vi.stubEnv("RATE_LIMIT_DISABLED", "false");
    let ultima;
    for (let i = 0; i < 61; i++) ultima = await renovar("A".repeat(43));
    expect(ultima.status).toBe(429);
    expect(ultima.corpo.erro).toMatch(/Demasiados pedidos/);
  });
});
