import { Router } from "express";
import CategoriaIngredienteController from "../controllers/CategoriaIngredienteController.js";

const router = Router();

router.post("/", CategoriaIngredienteController.store);
router.get("/", CategoriaIngredienteController.index);
router.get("/:id", CategoriaIngredienteController.show);
router.get("/:id/ingredientes", CategoriaIngredienteController.ingredientes);
router.put("/:id", CategoriaIngredienteController.update);
router.delete("/:id", CategoriaIngredienteController.destroy);

export default router;
