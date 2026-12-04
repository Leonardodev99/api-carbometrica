import { describe, it, expect, beforeAll } from "vitest";
import { Sequelize } from "sequelize";
import Ingrediente from "../src/models/Ingrediente.js";

beforeAll(() => {
  Ingrediente.init(new Sequelize({ dialect: "mysql", logging: false })); // não liga
});

describe("Ingrediente.calcularCarbo", () => {
  it("calcula os carboidratos de uma porção", () => {
    expect(Ingrediente.build({ carbo_100g: 28 }).calcularCarbo(150)).toBe(42);
  });
  it("rejeita gramas negativas", () => {
    expect(() => Ingrediente.build({ carbo_100g: 28 }).calcularCarbo(-1)).toThrow();
  });
});
