import dotenv from "dotenv";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

import "./src/database/index.js";
dotenv.config();

import express from "express";

import homeRoutes from "./src/routes/homeRoutes.js";
import usuarioRoutes from "./src/routes/usuarioRoutes.js";
import fonteDadosRoutes from "./src/routes/fonteDadosRoutes.js";
import categoriaIngredienteRoutes from "./src/routes/categoriaIngredienteRoutes.js";
import ingredienteRoutes from "./src/routes/ingredienteRoutes.js";
import receitaRoutes from "./src/routes/receitaRoutes.js";
import registoConsumoRoutes from "./src/routes/registoConsumoRoutes.js";
import authRoutes from "./src/routes/authRoutes.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

class App {
  constructor() {
    this.app = express();
    this.middlewares();
    this.routes();
    this.errorHandler();
  }

  middlewares() {
    this.app.use(express.urlencoded({ extended: true }));
    this.app.use(express.json());
    this.app.use(express.static(resolve(__dirname, "uploads")));
  }

  routes() {
    this.app.use("/", homeRoutes);
    this.app.use("/users", usuarioRoutes);
    this.app.use("/fontes-dados", fonteDadosRoutes);
    this.app.use("/categorias", categoriaIngredienteRoutes);
    this.app.use("/ingredientes", ingredienteRoutes);
    this.app.use("/receitas", receitaRoutes);
    this.app.use("/consumos", registoConsumoRoutes);
    this.app.use("/auth", authRoutes);
  }

  errorHandler() {
    // o Express só reconhece um middleware de erros se tiver 4 parâmetros

    this.app.use((err, req, res, next) => {
      if (err.name === "FormatoInvalidoError") return res.status(400).json({ erro: err.message });
      if (err.code === "LIMIT_FILE_SIZE")
        return res.status(413).json({ erro: "Ficheiro demasiado grande" });
      console.error(err);
      return res.status(500).json({ erro: "Erro interno do servidor" });
    });
  }
}

export default new App().app;
