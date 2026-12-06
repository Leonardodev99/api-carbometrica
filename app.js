import "dotenv/config"; // primeiro: carrega o .env antes de qualquer outro módulo ler process.env
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { aplicarSeguranca } from "./src/middlewares/seguranca.js";

import "./src/database/index.js";

import express from "express";

import usuarioRoutes from "./src/routes/usuarioRoutes.js";
import fonteDadosRoutes from "./src/routes/fonteDadosRoutes.js";
import categoriaIngredienteRoutes from "./src/routes/categoriaIngredienteRoutes.js";
import ingredienteRoutes from "./src/routes/ingredienteRoutes.js";
import receitaRoutes from "./src/routes/receitaRoutes.js";
import registoConsumoRoutes from "./src/routes/registoConsumoRoutes.js";
import authRoutes from "./src/routes/authRoutes.js";
import vinculoRoutes from "./src/routes/vinculoRoutes.js";
import moderacaoRoutes from "./src/routes/moderacaoRoutes.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

class App {
  constructor() {
    this.app = express();
    this.middlewares();
    this.routes();
    this.errorHandler();
  }

  middlewares() {
    // atrás de um proxy (Nginx, Render, Railway...), TRUST_PROXY=1 no .env faz com que o
    // IP usado nos limites de pedidos seja o do cliente e não o do proxy
    const saltos = parseInt(process.env.TRUST_PROXY, 10);
    if (saltos > 0) this.app.set("trust proxy", saltos);

    aplicarSeguranca(this.app);
    this.app.use(express.urlencoded({ extended: true }));
    this.app.use(express.json());
    // só a pasta de imagens é pública (/images/ficheiro.png); o resto de uploads/ não
    this.app.use("/images", express.static(resolve(__dirname, "uploads", "images")));
  }

  routes() {
    this.app.use("/auth", authRoutes);
    this.app.use("/users", usuarioRoutes);
    this.app.use("/fontes-dados", fonteDadosRoutes);
    this.app.use("/categorias", categoriaIngredienteRoutes);
    this.app.use("/ingredientes", ingredienteRoutes);
    this.app.use("/receitas", receitaRoutes);
    this.app.use("/consumos", registoConsumoRoutes);
    this.app.use("/vinculos", vinculoRoutes);
    this.app.use("/moderacao", moderacaoRoutes);
  }

  errorHandler() {
    // o Express só reconhece um middleware de erros se tiver 4 parâmetros
    this.app.use((err, req, res, next) => {
      if (res.headersSent) return next(err);

      if (err.type === "entity.parse.failed") {
        return res.status(400).json({ erro: "JSON inválido no corpo do pedido" });
      }
      if (err.name === "FormatoInvalidoError") return res.status(400).json({ erro: err.message });
      if (err.code === "LIMIT_FILE_SIZE") {
        return res.status(413).json({ erro: "Ficheiro demasiado grande" });
      }
      if (err.code === "LIMIT_UNEXPECTED_FILE") {
        return res.status(400).json({ erro: `Campo de ficheiro inválido ("${err.field}")` });
      }
      if (err.name === "MulterError") return res.status(400).json({ erro: err.message });

      console.error(err);
      return res.status(500).json({ erro: "Erro interno do servidor" });
    });
  }
}

export default new App().app;
