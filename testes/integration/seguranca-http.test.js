import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import {
  iniciarServidor,
  criarCliente,
  formComImagem,
  limparBase,
  criarUsuario,
  vigiarImagens,
  fechar,
  SENHA,
} from "./helpers/ambiente.js";

// CORS e helmet na app REAL (todas as rotas, limites de pedidos e tratamento de erros incluídos).
const ADMIN = "https://admin.carbometrica.com";
const MAU = "https://mau.com";

let base, req, ana;
const imagens = vigiarImagens();

beforeAll(() => {
  base = iniciarServidor();
  req = criarCliente(base);
});
afterAll(async () => {
  await imagens.limpar();
  await fechar();
});
beforeEach(async () => {
  vi.stubEnv("CORS_ORIGINS", ADMIN);
  await limparBase();
  await imagens.limpar();
  ana = await criarUsuario("Ana");
});
afterEach(() => vi.unstubAllEnvs());

const origem = (o) => ({ headers: { Origin: o } });

describe("CORS na API real", () => {
  it("a app web autorizada recebe CORS em login, rotas protegidas e erros", async () => {
    const login = await req("POST", "/auth/login", {
      ...origem(ADMIN),
      json: { email: "ana@teste.com", senha: SENHA },
    });
    expect(login.status).toBe(200);
    expect(login.resposta.headers.get("access-control-allow-origin")).toBe(ADMIN);

    const me = await req("GET", "/auth/me", { ...origem(ADMIN), token: ana.token });
    expect(me.resposta.headers.get("access-control-allow-origin")).toBe(ADMIN);

    const semToken = await req("GET", "/auth/me", origem(ADMIN)); // 401
    expect(semToken.status).toBe(401);
    expect(semToken.resposta.headers.get("access-control-allow-origin")).toBe(ADMIN);

    const naoExiste = await req("GET", "/rota-que-nao-existe", origem(ADMIN)); // 404
    expect(naoExiste.resposta.headers.get("access-control-allow-origin")).toBe(ADMIN);
  });

  it("JSON inválido (400 do parser) também leva CORS: o browser consegue ler o erro", async () => {
    const r = await fetch(`${base}/users`, {
      method: "POST",
      headers: { Origin: ADMIN, "Content-Type": "application/json" },
      body: "{isto não é json",
    });
    expect(r.status).toBe(400);
    expect(r.headers.get("access-control-allow-origin")).toBe(ADMIN);
  });

  it("origem desconhecida, ou sem Origin: o pedido funciona mas sem cabeçalhos CORS", async () => {
    const mau = await req("GET", "/auth/me", { ...origem(MAU), token: ana.token });
    expect(mau.status).toBe(200); // CORS não é autenticação: quem bloqueia é o browser
    expect(mau.resposta.headers.get("access-control-allow-origin")).toBeNull();

    const mobile = await req("GET", "/auth/me", { token: ana.token });
    expect(mobile.status).toBe(200);
    expect(mobile.resposta.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("preflight (PUT com Authorization) numa rota protegida: 204 sem precisar de token", async () => {
    const r = await fetch(`${base}/users/${ana.usuario.id}`, {
      method: "OPTIONS",
      headers: {
        Origin: ADMIN,
        "Access-Control-Request-Method": "PUT",
        "Access-Control-Request-Headers": "authorization,content-type",
      },
    });
    expect(r.status).toBe(204);
    expect(r.headers.get("access-control-allow-origin")).toBe(ADMIN);
    expect(r.headers.get("access-control-allow-methods")).toContain("PUT");
    expect(r.headers.get("access-control-allow-headers")).toBe("Authorization,Content-Type");
  });

  it("preflight de origem desconhecida não recebe permissões", async () => {
    const r = await fetch(`${base}/users`, {
      method: "OPTIONS",
      headers: { Origin: MAU, "Access-Control-Request-Method": "POST" },
    });
    expect(r.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("sem CORS_ORIGINS, mesmo a app web fica sem autorização", async () => {
    vi.stubEnv("CORS_ORIGINS", "");
    const r = await req("GET", "/auth/me", { ...origem(ADMIN), token: ana.token });
    expect(r.resposta.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("limite de pedidos + CORS", () => {
  it("a resposta 429 leva CORS e expõe Retry-After à app web", async () => {
    vi.stubEnv("RATE_LIMIT_DISABLED", "false");
    let ultima;
    for (let i = 0; i < 11; i++) {
      ultima = await req("POST", "/users", { ...origem(ADMIN), json: {} }); // 400 ×10, depois 429
    }
    expect(ultima.status).toBe(429);
    expect(ultima.resposta.headers.get("access-control-allow-origin")).toBe(ADMIN);
    expect(ultima.resposta.headers.get("access-control-expose-headers")).toMatch(/Retry-After/);
    expect(ultima.resposta.headers.get("retry-after")).toBeTruthy();
  });
});

describe("helmet e cache", () => {
  it("as respostas da API levam os cabeçalhos de segurança e no-store", async () => {
    const r = await req("POST", "/auth/login", { json: { email: "ana@teste.com", senha: SENHA } });
    const h = r.resposta.headers;
    expect(h.get("x-content-type-options")).toBe("nosniff");
    expect(h.get("x-powered-by")).toBeNull();
    expect(h.get("content-security-policy")).toBeTruthy();
    expect(h.get("cache-control")).toBe("no-store"); // o login devolve um token
  });

  it("imagens públicas: abrem a partir de outra origem (CORP) e podem ficar em cache", async () => {
    const receita = (
      await req("POST", "/receitas", { token: ana.token, json: { nome: "Arroz", num_porcoes: 2 } })
    ).corpo;
    const up = await req("POST", `/receitas/${receita.id}/imagem`, {
      token: ana.token,
      form: formComImagem(),
    });
    expect(up.status).toBe(200);

    const img = await fetch(up.corpo.imagem_url, { headers: { Origin: ADMIN } });
    expect(img.status).toBe(200);
    expect(img.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
    expect(img.headers.get("x-content-type-options")).toBe("nosniff");
    expect(img.headers.get("cache-control")).not.toBe("no-store");
  });
});
