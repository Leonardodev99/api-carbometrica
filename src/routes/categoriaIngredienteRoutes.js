import { Router } from "express";
import CategoriaIngredienteController from "../controllers/CategoriaIngredienteController.js";
import auth from "../middlewares/auth.js";
import exigirPapel from "../middlewares/papel.js";

const router = Router();
const admin = exigirPapel("admin");

// todas as rotas exigem login
router.use(auth);

// leitura: qualquer utilizador autenticado
router.get("/", CategoriaIngredienteController.index);
router.get("/:id", CategoriaIngredienteController.show);
router.get("/:id/ingredientes", CategoriaIngredienteController.ingredientes);

// escrita: só admin
router.post("/", admin, CategoriaIngredienteController.store);
router.put("/:id", admin, CategoriaIngredienteController.update);
router.delete("/:id", admin, CategoriaIngredienteController.destroy);

export default router;
