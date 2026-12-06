import { describe, it, expect } from "vitest";
import {
  resolverPeriodo,
  diasDoPeriodo,
  montarResumo,
  DIAS_POR_OMISSAO,
  MAX_DIAS,
} from "../../../src/services/ResumoPeriodoService.js";

const AGORA = new Date("2026-03-10T12:00:00Z");

describe("resolverPeriodo", () => {
  it("sem nada: os últimos 7 dias até hoje (em Angola)", () => {
    expect(DIAS_POR_OMISSAO).toBe(7);
    expect(resolverPeriodo({}, AGORA)).toEqual({ de: "2026-03-04", ate: "2026-03-10" });
    expect(resolverPeriodo(undefined, AGORA)).toEqual({ de: "2026-03-04", ate: "2026-03-10" });
  });

  it("'hoje' é o dia de Luanda: às 23:30 UTC já é o dia seguinte", () => {
    expect(resolverPeriodo({}, new Date("2026-03-10T23:30:00Z")).ate).toBe("2026-03-11");
    expect(resolverPeriodo({}, new Date("2026-03-10T22:59:00Z")).ate).toBe("2026-03-10");
  });

  it("só 'ate' ou só 'de': sete dias", () => {
    expect(resolverPeriodo({ ate: "2026-03-10" }, AGORA)).toEqual({
      de: "2026-03-04",
      ate: "2026-03-10",
    });
    expect(resolverPeriodo({ de: "2026-03-10" }, AGORA)).toEqual({
      de: "2026-03-10",
      ate: "2026-03-16",
    });
  });

  it("atravessa meses, anos e anos bissextos", () => {
    expect(resolverPeriodo({ ate: "2026-01-03" }, AGORA).de).toBe("2025-12-28");
    expect(resolverPeriodo({ de: "2028-02-26" }, AGORA).ate).toBe("2028-03-03"); // 2028 é bissexto
    expect(resolverPeriodo({ de: "2026-02-26" }, AGORA).ate).toBe("2026-03-04");
  });

  it("um só dia é válido (de = ate)", () => {
    expect(resolverPeriodo({ de: "2026-03-10", ate: "2026-03-10" }, AGORA)).toEqual({
      de: "2026-03-10",
      ate: "2026-03-10",
    });
  });

  it("aceita até 93 dias e recusa 94", () => {
    expect(MAX_DIAS).toBe(93);
    expect(resolverPeriodo({ de: "2026-03-01", ate: "2026-06-01" }, AGORA).erro).toBeUndefined(); // 93 dias
    expect(resolverPeriodo({ de: "2026-03-01", ate: "2026-06-02" }, AGORA).erro).toMatch(/93 dias/);
  });

  it("de depois de ate → erro", () => {
    expect(resolverPeriodo({ de: "2026-03-10", ate: "2026-03-09" }, AGORA).erro).toMatch(/depois/);
  });

  it("formatos e datas impossíveis → erro que diz qual campo", () => {
    for (const valor of [
      "10-03-2026",
      "2026-3-1",
      "2026-02-31",
      "2026-13-01",
      "ontem",
      "",
      "2026-03-10T00:00:00Z",
      20260310,
      null,
      [],
      {},
    ]) {
      expect(resolverPeriodo({ de: valor }, AGORA).erro, String(valor)).toBe(
        "de deve ter o formato YYYY-MM-DD",
      );
      expect(resolverPeriodo({ ate: valor }, AGORA).erro, String(valor)).toBe(
        "ate deve ter o formato YYYY-MM-DD",
      );
    }
  });
});

describe("diasDoPeriodo", () => {
  it("lista todos os dias, inclusive os dois extremos", () => {
    expect(diasDoPeriodo("2026-03-09", "2026-03-11")).toEqual([
      "2026-03-09",
      "2026-03-10",
      "2026-03-11",
    ]);
    expect(diasDoPeriodo("2026-03-10", "2026-03-10")).toEqual(["2026-03-10"]);
  });

  it("passa o fim do mês, do ano e o 29 de fevereiro", () => {
    expect(diasDoPeriodo("2026-12-30", "2027-01-02")).toEqual([
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
    ]);
    expect(diasDoPeriodo("2028-02-28", "2028-03-01")).toEqual([
      "2028-02-28",
      "2028-02-29",
      "2028-03-01",
    ]);
    expect(diasDoPeriodo("2026-02-28", "2026-03-01")).toEqual(["2026-02-28", "2026-03-01"]);
  });
});

describe("montarResumo", () => {
  const perfil = { meta_carbo_dia_g: 200, meta_carbo_refeicao_g: 60 };
  const reg = (data_hora, refeicao, g) => ({
    data_hora: new Date(data_hora),
    refeicao,
    carbo_consumido_g: g,
  });
  const montar = (registos, extra = {}) =>
    montarResumo({ de: "2026-03-09", ate: "2026-03-12", registos, perfil, ...extra });

  it("devolve todos os dias, também os sem registos (a zero)", () => {
    const r = montar([reg("2026-03-10T11:00:00Z", "almoco", 30)]);
    expect(r.total_dias).toBe(4);
    expect(r.dias.map((d) => d.data)).toEqual([
      "2026-03-09",
      "2026-03-10",
      "2026-03-11",
      "2026-03-12",
    ]);
    expect(r.dias[0]).toEqual({
      data: "2026-03-09",
      total_g: 0,
      por_refeicao_g: {},
      num_registos: 0,
      percentagem_da_meta: 0,
      acima_da_meta: false,
      refeicoes_acima_da_meta: [],
    });
    expect(r.dias[1]).toMatchObject({
      total_g: 30,
      por_refeicao_g: { almoco: 30 },
      num_registos: 1,
      percentagem_da_meta: 15,
    });
  });

  it("agrupa pelo dia de Luanda (UTC+1), não pelo de UTC", () => {
    const r = montar([
      reg("2026-03-10T22:59:00Z", "jantar", 10), // 23:59 em Luanda: dia 10
      reg("2026-03-10T23:00:00Z", "ceia", 20), // 00:00 em Luanda: dia 11
      reg("2026-03-09T23:30:00Z", "ceia", 5), // dia 10 em Luanda
    ]);
    const por = Object.fromEntries(r.dias.map((d) => [d.data, d.total_g]));
    expect(por).toEqual({ "2026-03-09": 0, "2026-03-10": 15, "2026-03-11": 20, "2026-03-12": 0 });
  });

  it("soma por refeição no dia e arredonda a 2 casas (sem erros de vírgula flutuante)", () => {
    const r = montar([
      reg("2026-03-10T11:00:00Z", "almoco", 0.1),
      reg("2026-03-10T11:30:00Z", "almoco", 0.2),
      reg("2026-03-10T19:00:00Z", "jantar", "10.005"), // DECIMAL pode chegar como texto
    ]);
    const d = r.dias[1];
    expect(d.por_refeicao_g.almoco).toBe(0.3);
    expect(d.por_refeicao_g.jantar).toBe(10.01);
    expect(d.total_g).toBe(10.31);
    expect(d.num_registos).toBe(3);
  });

  it("percentagem da meta e dia acima da meta (só acima, não igual)", () => {
    const r = montar([
      reg("2026-03-09T11:00:00Z", "almoco", 200), // exatamente a meta
      reg("2026-03-10T11:00:00Z", "almoco", 200.01),
      reg("2026-03-11T11:00:00Z", "almoco", 50),
    ]);
    expect(r.dias.map((d) => d.acima_da_meta)).toEqual([false, true, false, false]);
    expect(r.dias.map((d) => d.percentagem_da_meta)).toEqual([100, 100.01, 25, 0]);
    expect(r.totais.dias_acima_da_meta).toBe(1);
  });

  it("refeições acima da meta por refeição: soma da refeição no dia, e só acima", () => {
    const r = montar([
      reg("2026-03-10T11:00:00Z", "almoco", 40),
      reg("2026-03-10T11:30:00Z", "almoco", 25), // 65 > 60 (somados)
      reg("2026-03-10T19:00:00Z", "jantar", 60), // igual: não conta
      reg("2026-03-10T21:00:00Z", "ceia", 61),
    ]);
    expect(r.dias[1].refeicoes_acima_da_meta).toEqual(["almoco", "ceia"]);
  });

  it("totais e médias", () => {
    const r = montar([
      reg("2026-03-09T11:00:00Z", "almoco", 100),
      reg("2026-03-11T11:00:00Z", "almoco", 50),
      reg("2026-03-11T19:00:00Z", "jantar", 30.5),
    ]);
    expect(r.totais).toEqual({
      total_g: 180.5,
      media_dia_g: 45.13, // 180.5 / 4 dias, com os dias sem registos
      dias_com_registo: 2,
      media_dias_com_registo_g: 90.25,
      dias_acima_da_meta: 0,
      maximo: { data: "2026-03-09", total_g: 100 },
    });
  });

  it("o máximo é o dia mais alto; em empate fica o mais antigo", () => {
    const r = montar([
      reg("2026-03-09T11:00:00Z", "almoco", 80),
      reg("2026-03-10T11:00:00Z", "almoco", 90),
      reg("2026-03-11T11:00:00Z", "almoco", 90),
    ]);
    expect(r.totais.maximo).toEqual({ data: "2026-03-10", total_g: 90 });
  });

  it("sem registos nenhuns: tudo a zero e sem máximo nem média dos dias com registo", () => {
    const r = montar([]);
    expect(r.totais).toEqual({
      total_g: 0,
      media_dia_g: 0,
      dias_com_registo: 0,
      media_dias_com_registo_g: null,
      dias_acima_da_meta: 0,
      maximo: null,
    });
    expect(r.dias).toHaveLength(4);
  });

  it("sem perfil: sem metas, e nada de percentagens nem 'acima da meta'", () => {
    const r = montar([reg("2026-03-10T11:00:00Z", "almoco", 500)], { perfil: null });
    expect(r.meta_carbo_dia_g).toBeNull();
    expect(r.meta_carbo_refeicao_g).toBeNull();
    for (const d of r.dias) {
      expect(d.percentagem_da_meta).toBeNull();
      expect(d.acima_da_meta).toBeNull();
      expect(d.refeicoes_acima_da_meta).toBeNull();
    }
    expect(r.totais.dias_acima_da_meta).toBeNull();
    expect(r.totais.total_g).toBe(500);
  });

  it("só uma das metas definida", () => {
    const soDia = montar([reg("2026-03-10T11:00:00Z", "almoco", 300)], {
      perfil: { meta_carbo_dia_g: 200, meta_carbo_refeicao_g: null },
    });
    expect(soDia.dias[1]).toMatchObject({ acima_da_meta: true, refeicoes_acima_da_meta: null });
    const soRefeicao = montar([reg("2026-03-10T11:00:00Z", "almoco", 300)], {
      perfil: { meta_carbo_dia_g: null, meta_carbo_refeicao_g: 60 },
    });
    expect(soRefeicao.dias[1]).toMatchObject({
      acima_da_meta: null,
      percentagem_da_meta: null,
      refeicoes_acima_da_meta: ["almoco"],
    });
  });

  it("ignora registos fora do período e não repete dias", () => {
    const r = montar([
      reg("2026-03-08T11:00:00Z", "almoco", 999),
      reg("2026-03-13T11:00:00Z", "almoco", 999),
    ]);
    expect(r.totais.total_g).toBe(0);
    expect(new Set(r.dias.map((d) => d.data)).size).toBe(4);
  });
});
