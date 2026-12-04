import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import bcrypt from "bcryptjs";
import { iniciarModels, mensagensDeErro } from "../helpers/models";

let Usuario;

beforeAll(() => {
  ({ Usuario } = iniciarModels());
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const usuario = (dados = {}) =>
  Usuario.build({ nome: "Ana Silva", email: "ana@exemplo.com", senha_hash: "hash", ...dados });

describe("Usuario.podeRevisarIngredientes", () => {
  it("só nutricionistas e administradores podem rever", () => {
    expect(usuario({ papel: "nutricionista" }).podeRevisarIngredientes()).toBe(true);
    expect(usuario({ papel: "admin" }).podeRevisarIngredientes()).toBe(true);
    expect(usuario({ papel: "usuario" }).podeRevisarIngredientes()).toBe(false);
  });

  it("o papel por omissão é 'usuario'", () => {
    expect(usuario().papel).toBe("usuario");
    expect(usuario().podeRevisarIngredientes()).toBe(false);
  });
});

describe("Usuario.toJSON", () => {
  it("nunca expõe o senha_hash", () => {
    const json = usuario({ senha_hash: "segredo" }).toJSON();
    expect(json).not.toHaveProperty("senha_hash");
    expect(JSON.stringify(usuario({ senha_hash: "segredo" }))).not.toContain("segredo");
  });

  it("mantém os restantes campos e inclui foto_url", () => {
    const json = usuario().toJSON();
    expect(json).toMatchObject({ nome: "Ana Silva", email: "ana@exemplo.com", papel: "usuario" });
    expect(json).toHaveProperty("foto_url", null);
  });
});

describe("Usuario.token_versao e definirSenha", () => {
  it("a versão da sessão começa em 0 e não aparece no JSON", () => {
    expect(usuario().token_versao).toBe(0);
    expect(usuario().toJSON()).not.toHaveProperty("token_versao");
  });

  it("definirSenha grava o novo hash e sobe a versão em 1", async () => {
    const u = usuario({ token_versao: 2 });
    const guardar = vi.spyOn(u, "save").mockResolvedValue(u);
    await u.definirSenha("novo-hash");
    expect(u.senha_hash).toBe("novo-hash");
    expect(u.token_versao).toBe(3);
    expect(guardar).toHaveBeenCalledTimes(1);
  });

  it("sem versão definida (registo antigo) passa a 1", async () => {
    const u = usuario();
    u.token_versao = undefined;
    vi.spyOn(u, "save").mockResolvedValue(u);
    await u.definirSenha("h");
    expect(u.token_versao).toBe(1);
  });
});

describe("Usuario.checkPassword", () => {
  it("confirma a senha certa e recusa a errada", async () => {
    const senha_hash = bcrypt.hashSync("senha1234", 4); // custo baixo: só para o teste ser rápido
    const u = usuario({ senha_hash });
    expect(await u.checkPassword("senha1234")).toBe(true);
    expect(await u.checkPassword("outra-senha")).toBe(false);
  });
});

describe("Usuario: normalização dos dados", () => {
  it("apara o nome", () => {
    expect(usuario({ nome: "  Ana  " }).nome).toBe("Ana");
  });

  it("o email fica em minúsculas e sem espaços", () => {
    expect(usuario({ email: "  ANA@Exemplo.COM " }).email).toBe("ana@exemplo.com");
  });
});

describe("Usuario.foto_url", () => {
  it("é null sem foto", () => {
    expect(usuario().foto_url).toBeNull();
  });

  it("junta o BASE_URL ao nome do ficheiro", () => {
    vi.stubEnv("BASE_URL", "http://localhost:3001");
    expect(usuario({ foto: "ana.jpg" }).foto_url).toBe("http://localhost:3001/images/ana.jpg");
  });
});

describe("Usuario: validação", () => {
  it("aceita um usuário válido", async () => {
    expect(await mensagensDeErro(usuario())).toEqual([]);
  });

  it("rejeita nome curto e nome que começa com número", async () => {
    expect(await mensagensDeErro(usuario({ nome: "A" }))).toContain(
      "O nome deve ter entre 2 e 120 caracteres",
    );
    expect(await mensagensDeErro(usuario({ nome: "1Ana" }))).toContain(
      "O nome não pode começar com número",
    );
  });

  it("rejeita email inválido", async () => {
    expect(await mensagensDeErro(usuario({ email: "isto-nao-e-email" }))).toContain(
      "Email inválido",
    );
  });

  it("rejeita senha (campo virtual) fora de 8 a 72 caracteres", async () => {
    expect(await mensagensDeErro(usuario({ senha: "1234567" }))).toContain(
      "A senha deve ter entre 8 e 72 caracteres",
    );
    expect(await mensagensDeErro(usuario({ senha: "x".repeat(73) }))).toContain(
      "A senha deve ter entre 8 e 72 caracteres",
    );
    expect(await mensagensDeErro(usuario({ senha: "12345678" }))).toEqual([]);
  });

  it("rejeita um papel que não existe", async () => {
    expect(await mensagensDeErro(usuario({ papel: "chefe" }))).toContain(
      "papel deve ser um de: usuario, nutricionista, admin",
    );
  });

  it("exige nome, email e senha_hash", async () => {
    expect((await mensagensDeErro(Usuario.build({}))).length).toBeGreaterThanOrEqual(3);
  });
});
