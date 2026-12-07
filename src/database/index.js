import { Sequelize } from "sequelize";
import dbConfig from "../config/database.js";
import Usuario from "../models/Usuario.js";
import PerfilSaude from "../models/PerfilSaude.js";
import FonteDados from "../models/FonteDados.js";
import CategoriaIngrediente from "../models/CategoriaIngrediente.js";
import Ingrediente from "../models/Ingrediente.js";
import IngredienteSinonimo from "../models/IngredienteSinonimo.js";
import MedidaCaseira from "../models/MedidaCaseira.js";
import Receita from "../models/Receita.js";
import ReceitaIngrediente from "../models/ReceitaIngrediente.js";
import RegistoConsumo from "../models/RegistoConsumo.js";
import RedefinicaoSenha from "../models/RedefinicaoSenha.js";
import Sessao from "../models/Sessao.js";
import Vinculo from "../models/Vinculo.js";
import Dispositivo from "../models/Dispositivo.js";
import VinculoEvento from "../models/VinculoEvento.js";
import DenunciaReceita from "../models/DenunciaReceita.js";
import ConfirmacaoEmail from "../models/ConfirmacaoEmail.js";

const models = [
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
  Dispositivo,
  VinculoEvento,
  DenunciaReceita,
  ConfirmacaoEmail,
];

const connection = new Sequelize(dbConfig);

models.forEach((model) => model.init(connection));
models.forEach((model) => model.associate?.(connection.models));

console.log("[db] models inicializados:", Object.keys(connection.models));

export default connection;
