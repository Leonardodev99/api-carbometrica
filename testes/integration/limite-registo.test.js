// eslint-disable-next-line no-unused-vars
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import {
  iniciarServidor,
  criarCliente,
  limparBase,
  fechar,
  Usuario,
  SENHA,
} from "./helpers/ambiente.js";

// Neste ficheiro o limite de pedidos está LIGADO (nos outros está desligado pela config).
// Cada ficheiro de teste tem os seus próprios módulos, por isso o contador começa a zero.
let req;
beforeAll(() => {
  vi.stubEnv("RATE_LIMIT_DISABLED", "false");
  req = criarCliente(iniciarServidor());
});
afterAll(async () => {
  await fechar();
  vi.unstubAllEnvs();
});
beforeEach(limparBase);

describe("limite de pedidos no registo (POST /users)", () => {
  it("depois de 10 pedidos seguidos do mesmo IP, o 11.º recebe 429 e não cria conta", async () => {
    for (let i = 0; i < 10; i++) {
      const r = await req("POST", "/users", {
        json: { nome: `Pessoa ${i}`, email: `p${i}@teste.com`, senha: SENHA },
      });
      expect(r.status).toBe(201);
    }

    const r = await req("POST", "/users", {
      json: { nome: "Excesso", email: "excesso@teste.com", senha: SENHA },
    });
    expect(r.status).toBe(429);
    expect(r.corpo.erro).toMatch(/Demasiados pedidos/);
    expect(r.corpo.tentar_novamente_em_s).toBeGreaterThan(0);
    expect(await Usuario.count()).toBe(10);
    expect(await Usuario.findOne({ where: { email: "excesso@teste.com" } })).toBeNull();
  });

  it("os pedidos bloqueados continuam bloqueados (também o teste de emails existentes)", async () => {
    const r = await req("POST", "/users", {
      json: { nome: "Pessoa 0", email: "p0@teste.com", senha: SENHA },
    });
    expect(r.status).toBe(429); // e não 409: o limite vem antes de dizer se o email existe
  });

  it("não afeta outras rotas", async () => {
    expect((await req("GET", "/auth/me")).status).toBe(401);
  });
});
