import { describe, it, expect } from "vitest";
import { lerPaginacao, respostaPaginada } from "../../../src/utils/paginacao.js";

describe("lerPaginacao", () => {
  it("sem parâmetros: página 1 e o limite padrão", () => {
    expect(lerPaginacao({})).toEqual({ page: 1, limit: 20, offset: 0 });
    expect(lerPaginacao(undefined)).toEqual({ page: 1, limit: 20, offset: 0 });
    expect(lerPaginacao({}, { padrao: 50 })).toEqual({ page: 1, limit: 50, offset: 0 });
  });

  it("calcula o offset", () => {
    expect(lerPaginacao({ page: "3", limit: "10" })).toEqual({ page: 3, limit: 10, offset: 20 });
    expect(lerPaginacao({ page: 2, limit: 25 })).toEqual({ page: 2, limit: 25, offset: 25 });
  });

  it("o limite nunca passa do máximo", () => {
    expect(lerPaginacao({ limit: "1000" }).limit).toBe(100);
    expect(lerPaginacao({ limit: "1000" }, { maximo: 30 }).limit).toBe(30);
    expect(lerPaginacao({ limit: "99999999999999999999" }).limit).toBe(100);
  });

  it("valores inválidos voltam ao padrão ou ao mínimo, sem erro", () => {
    for (const x of ["abc", "", undefined, null, "0", NaN, {}]) {
      expect(lerPaginacao({ page: x, limit: x })).toEqual({ page: 1, limit: 20, offset: 0 });
    }
    expect(lerPaginacao({ page: "-3", limit: "-5" })).toEqual({ page: 1, limit: 1, offset: 0 });
    expect(lerPaginacao({ page: "2.9", limit: "10.7" })).toEqual({
      page: 2,
      limit: 10,
      offset: 10,
    });
    expect(lerPaginacao({ page: "3", limit: "10" }).page).toBe(3);
  });

  it("parâmetro repetido (?limit=5&limit=9) usa o primeiro valor, sem rebentar", () => {
    expect(lerPaginacao({ limit: ["5", "9"] }).limit).toBe(5);
  });

  it("a página tem um teto: um offset gigante não pode chegar à base de dados", () => {
    const r = lerPaginacao({ page: "99999999999999999999", limit: "100" });
    expect(r.page).toBe(1_000_000);
    expect(Number.isSafeInteger(r.offset)).toBe(true);
    expect(r.offset).toBe(99_999_900);
  });
});

describe("respostaPaginada", () => {
  it("devolve { total, pagina, paginas, dados }", () => {
    expect(respostaPaginada({ count: 120, rows: ["a"] }, { page: 2, limit: 50 })).toEqual({
      total: 120,
      pagina: 2,
      paginas: 3,
      dados: ["a"],
    });
  });
  it("arredonda as páginas para cima; sem resultados são 0 páginas", () => {
    expect(respostaPaginada({ count: 101, rows: [] }, { page: 1, limit: 50 }).paginas).toBe(3);
    expect(respostaPaginada({ count: 100, rows: [] }, { page: 1, limit: 50 }).paginas).toBe(2);
    expect(respostaPaginada({ count: 0, rows: [] }, { page: 1, limit: 50 }).paginas).toBe(0);
  });
});
