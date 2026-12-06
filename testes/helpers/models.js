import { Sequelize } from "sequelize";
import Usuario from "../../src/models/Usuario.js";
import PerfilSaude from "../../src/models/PerfilSaude.js";
import FonteDados from "../../src/models/FonteDados.js";
import CategoriaIngrediente from "../../src/models/CategoriaIngrediente.js";
import Ingrediente from "../../src/models/Ingrediente.js";
import IngredienteSinonimo from "../../src/models/IngredienteSinonimo.js";
import MedidaCaseira from "../../src/models/MedidaCaseira.js";
import Receita from "../../src/models/Receita.js";
import ReceitaIngrediente from "../../src/models/ReceitaIngrediente.js";
import RegistoConsumo from "../../src/models/RegistoConsumo.js";
import RedefinicaoSenha from "../../src/models/RedefinicaoSenha.js";
import Sessao from "../../src/models/Sessao.js";
import Vinculo from "../../src/models/Vinculo.js";
import VinculoEvento from "../../src/models/VinculoEvento.js";
import Dispositivo from "../../src/models/Dispositivo.js";
import DenunciaReceita from "../../src/models/DenunciaReceita.js";

const models = {
  Usuario,
  PerfilSaude,
  FonteDados,
  CategoriaIngrediente,
  Ingrediente,
  IngredienteSinonimo,
  MedidaCaseira,
  Receita,
  ReceitaIngrediente,
  RegistoConsumo,
  RedefinicaoSenha,
  Sessao,
  Vinculo,
  VinculoEvento,
  Dispositivo,
  DenunciaReceita,
};

let iniciado = false;

// Regista os models numa instância do Sequelize que NUNCA liga à base de dados:
// serve para os testes unitários (build, validate e métodos que não gravam).
export function iniciarModels() {
  if (!iniciado) {
    const sequelize = new Sequelize({ dialect: "mysql", logging: false });
    Object.values(models).forEach((model) => model.init(sequelize));
    Object.values(models).forEach((model) => model.associate?.(models));
    iniciado = true;
  }
  return models;
}

// Mensagens de validação de uma instância (lista vazia se for válida), sem tocar na base de dados
export async function mensagensDeErro(instancia) {
  try {
    await instancia.validate();
    return [];
  } catch (erro) {
    return erro.errors.map((e) => e.message);
  }
}

// UUID de exemplo para chaves estrangeiras
export const UUID = "11111111-1111-4111-8111-111111111111";
