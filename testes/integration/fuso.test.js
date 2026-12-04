import { describe, it, expect } from "vitest";
import { dataLocal, inicioDoDiaLocal, intervaloDoDiaLocal, FUSO } from "../../src/utils/fuso";

describe("dataLocal (dia em Angola)", () => {
  it.each([
    ["2026-12-01T00:00:00Z", "2026-12-01"],
    ["2026-12-01T22:59:59Z", "2026-12-01"],
    ["2026-12-01T23:00:00Z", "2026-12-02"], // 00:00 em Luanda
    ["2026-12-31T23:30:00Z", "2027-01-01"], // virada de ano
    ["2026-02-28T23:00:00Z", "2026-03-01"],
  ])("%s → %s", (instante, esperado) => {
    expect(dataLocal(new Date(instante))).toBe(esperado);
  });

  it("aceita texto ISO e rejeita lixo", () => {
    expect(dataLocal("2026-12-01T23:30:00Z")).toBe("2026-12-02");
    expect(() => dataLocal("ontem")).toThrow("Data inválida");
  });
});

describe("inicioDoDiaLocal", () => {
  it("texto AAAA-MM-DD: 00:00 de Luanda = 23:00 UTC da véspera", () => {
    expect(inicioDoDiaLocal("2026-12-01").toISOString()).toBe("2026-11-30T23:00:00.000Z");
  });

  it("instante: devolve o início do dia de Luanda a que pertence", () => {
    expect(inicioDoDiaLocal(new Date("2026-12-01T10:00:00Z")).toISOString()).toBe(
      "2026-11-30T23:00:00.000Z",
    );
    expect(inicioDoDiaLocal(new Date("2026-12-01T23:00:00Z")).toISOString()).toBe(
      "2026-12-01T23:00:00.000Z",
    );
  });

  it("é idempotente", () => {
    const i = inicioDoDiaLocal(new Date("2026-12-05T14:00:00Z"));
    expect(inicioDoDiaLocal(i).toISOString()).toBe(i.toISOString());
  });

  it("rejeita datas inválidas", () => {
    expect(() => inicioDoDiaLocal("ontem")).toThrow("Data inválida");
    expect(() => inicioDoDiaLocal("2026-13-45")).toThrow("Data inválida");
  });
});

describe("intervaloDoDiaLocal", () => {
  it("dura sempre 24 horas, sem hora de verão", () => {
    for (const dia of ["2026-03-29", "2026-10-25", "2026-12-01"]) {
      const { inicio, fim } = intervaloDoDiaLocal(dia);
      expect(fim - inicio).toBe(24 * 3600 * 1000);
    }
  });

  it("dias seguidos encaixam sem buracos nem sobreposição", () => {
    expect(intervaloDoDiaLocal("2026-12-01").fim.toISOString()).toBe(
      intervaloDoDiaLocal("2026-12-02").inicio.toISOString(),
    );
  });

  it("o fuso é Africa/Luanda", () => {
    expect(FUSO).toBe("Africa/Luanda");
  });
});
