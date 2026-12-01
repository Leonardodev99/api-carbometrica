import dotenv from "dotenv";
dotenv.config();

import "./src/database/index.js";

import express from "express";

import homeRoutes from "./src/routes/homeRoutes.js";
import usuarioRoutes from "./src/routes/usuarioRoutes.js";
import fonteDadosRoutes from "./src/routes/fonteDadosRoutes.js";
import categoriaIngredienteRoutes from "./src/routes/categoriaIngredienteRoutes.js";
import ingredienteRoutes from "./src/routes/ingredienteRoutes.js";
import receitaRoutes from "./src/routes/receitaRoutes.js";
import registoConsumoRoutes from "./src/routes/registoConsumoRoutes.js";

class App {
  constructor() {
    this.app = express();
    this.middlewares();
    this.routes();
  }

  middlewares() {
    this.app.use(express.urlencoded({ extended: true }));
    this.app.use(express.json());
  }

  routes() {
    this.app.use("/", homeRoutes);
    this.app.use("/users/", usuarioRoutes);
    this.app.use("/fontes-dados", fonteDadosRoutes);
    this.app.use("/categorias", categoriaIngredienteRoutes);
    this.app.use("/ingredientes", ingredienteRoutes);
    this.app.use("/receitas", receitaRoutes);
    this.app.use("/consumos", registoConsumoRoutes);
  }
}

export default new App().app;
