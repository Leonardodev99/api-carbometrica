import { describe, it, expect, vi, afterEach } from "vitest";
import { createHash } from "node:crypto";
import { hashDoToken, diasDeValidade } from "../../src/models/Sessao";

afterEach(() => vi.unstubAllEnvs());

describe("hashDoToken", () => {
  it("é o SHA-256 em hexadecimal (64 caracteres) e é determinista", () => {
    const h = hashDoToken("abc");
    expect(h).toBe(createHash("sha256").update("abc").digest("hex"));
    expect(h).toHaveLength(64);
    expect(hashDoToken("abc")).toBe(h);
  });

  it("tokens diferentes dão hashes diferentes e o hash não contém o token", () => {
    expect(hashDoToken("abc")).not.toBe(hashDoToken("abd"));
    expect(hashDoToken("token-secreto-123")).not.toContain("token-secreto-123");
  });
});

describe("diasDeValidade (REFRESH_TOKEN_DIAS)", () => {
  it("por omissão são 30 dias", () => {
    vi.stubEnv("REFRESH_TOKEN_DIAS", "");
    expect(diasDeValidade()).toBe(30);
  });

  it("aceita um valor válido, também decimal", () => {
    vi.stubEnv("REFRESH_TOKEN_DIAS", "7");
    expect(diasDeValidade()).toBe(7);
    vi.stubEnv("REFRESH_TOKEN_DIAS", "0.5");
    expect(diasDeValidade()).toBe(0.5);
  });

  it.each(["0", "-3", "abc", "NaN", "Infinity"])("valor inválido %j volta aos 30 dias", (valor) => {
    vi.stubEnv("REFRESH_TOKEN_DIAS", valor);
    expect(diasDeValidade()).toBe(30);
  });
});
