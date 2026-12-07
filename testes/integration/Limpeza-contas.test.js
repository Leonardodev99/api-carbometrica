import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { lerDias, lerArgumentos, DIAS_PADRAO } from "../../../src/services/LimpezaContasService.js";
import { iniciarLimpezaPeriodica } from "../../../src/jobs/limpezaPeriodica.js";

describe("lerDias", () => {
  it("aceita inteiros ≥ 1 (também em texto) e o resto volta ao padrão", () => {
    expect(lerDias(1)).toBe(1);
    expect(lerDias(30)).toBe(30);
    expect(lerDias("14")).toBe(14);
    expect(lerDias(" 3 ")).toBe(3);
    for (const x of [
      0,
      "0",
      -1,
      "-1",
      1.5,
      "1.5",
      "abc",
      "",
      null,
      undefined,
      NaN,
      {},
      [3],
      true,
    ]) {
      expect(lerDias(x)).toBe(DIAS_PADRAO);
    }
  });
});

describe("lerArgumentos", () => {
  it("padrão: 7 dias, a sério (não simula), sem erros", () => {
    expect(lerArgumentos([])).toEqual({ dias: 7, simular: false, erros: [] });
  });
  it("lê --dias e --simular; LIMPEZA_CONTAS_DIAS é o padrão e --dias ganha", () => {
    expect(lerArgumentos(["--dias=30", "--simular"])).toEqual({
      dias: 30,
      simular: true,
      erros: [],
    });
    expect(lerArgumentos([], { LIMPEZA_CONTAS_DIAS: "14" }).dias).toBe(14);
    expect(lerArgumentos(["--dias=2"], { LIMPEZA_CONTAS_DIAS: "14" }).dias).toBe(2);
    expect(lerArgumentos([], { LIMPEZA_CONTAS_DIAS: "lixo" }).dias).toBe(7);
  });
  it("--dias inválido e argumentos desconhecidos dão erro (nunca apagar com um valor mal lido)", () => {
    for (const a of ["--dias=0", "--dias=-3", "--dias=abc", "--dias="]) {
      const r = lerArgumentos([a]);
      expect(r.erros).toHaveLength(1);
      expect(r.dias).toBe(7);
    }
    expect(lerArgumentos(["--apagar-tudo"]).erros[0]).toMatch(/desconhecido/);
  });
});

describe("iniciarLimpezaPeriodica", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const HORA = 3600 * 1000;

  it("corre pouco depois de arrancar e depois a cada intervalo, com o prazo do ambiente", async () => {
    const executar = vi.fn().mockResolvedValue({ apagadas: 0, dias: 14 });
    const parar = iniciarLimpezaPeriodica({
      executar,
      atrasoInicialMs: 1000,
      intervaloHoras: 24,
      env: { LIMPEZA_CONTAS_DIAS: "14" },
    });
    expect(executar).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(executar).toHaveBeenCalledTimes(1);
    expect(executar).toHaveBeenCalledWith({ dias: 14 });
    await vi.advanceTimersByTimeAsync(24 * HORA);
    expect(executar).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(24 * HORA);
    expect(executar).toHaveBeenCalledTimes(3);
    parar();
  });

  it("parar() cancela tudo", async () => {
    const executar = vi.fn().mockResolvedValue({ apagadas: 0, dias: 7 });
    const parar = iniciarLimpezaPeriodica({ executar, atrasoInicialMs: 1000, env: {} });
    parar();
    await vi.advanceTimersByTimeAsync(72 * HORA);
    expect(executar).not.toHaveBeenCalled();
  });

  it("LIMPEZA_DESLIGADA=true não agenda nada", async () => {
    const executar = vi.fn();
    iniciarLimpezaPeriodica({ executar, atrasoInicialMs: 1, env: { LIMPEZA_DESLIGADA: "true" } });
    await vi.advanceTimersByTimeAsync(72 * HORA);
    expect(executar).not.toHaveBeenCalled();
  });

  it("uma falha vai para o log e não pára as seguintes", async () => {
    const erro = vi.spyOn(console, "error").mockImplementation(() => {});
    const executar = vi
      .fn()
      .mockRejectedValueOnce(new Error("base de dados em baixo"))
      .mockResolvedValue({ apagadas: 0, dias: 7 });
    const parar = iniciarLimpezaPeriodica({
      executar,
      atrasoInicialMs: 1000,
      intervaloHoras: 1,
      env: {},
    });
    await vi.advanceTimersByTimeAsync(1000);
    expect(erro).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(HORA);
    expect(executar).toHaveBeenCalledTimes(2);
    parar();
  });

  it("não corre duas vezes ao mesmo tempo", async () => {
    let acabar;
    const executar = vi.fn(
      () =>
        new Promise((r) => {
          acabar = () => r({ apagadas: 0, dias: 7 });
        }),
    );
    const parar = iniciarLimpezaPeriodica({
      executar,
      atrasoInicialMs: 1000,
      intervaloHoras: 1,
      env: {},
    });
    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(HORA); // a primeira ainda não acabou
    expect(executar).toHaveBeenCalledTimes(1);
    acabar();
    await vi.advanceTimersByTimeAsync(HORA);
    expect(executar).toHaveBeenCalledTimes(2);
    parar();
  });

  it("o log só leva números, nunca emails", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const executar = vi.fn().mockResolvedValue({ apagadas: 3, dias: 7, emails: ["a@b.com"] });
    const parar = iniciarLimpezaPeriodica({ executar, atrasoInicialMs: 10, env: {} });
    await vi.advanceTimersByTimeAsync(10);
    expect(log).toHaveBeenCalledOnce();
    expect(log.mock.calls[0][0]).toMatch(/3 conta/);
    expect(JSON.stringify(log.mock.calls)).not.toContain("a@b.com");
    parar();
  });
});
