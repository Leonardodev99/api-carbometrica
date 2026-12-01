import { Router } from "express";
import ReceitaController from "../controllers/ReceitaController.js";

const router = Router();

router.post("/", ReceitaController.store);
router.get("/", ReceitaController.index);
router.get("/:id", ReceitaController.show);
router.put("/:id", ReceitaController.update);
router.delete("/:id", ReceitaController.destroy);

router.post("/:id/ingredientes", ReceitaController.adicionarIngrediente);
router.put("/:id/ingredientes/:itemId", ReceitaController.alterarIngrediente);
router.delete("/:id/ingredientes/:itemId", ReceitaController.removerIngrediente);

router.post("/:id/publicar", ReceitaController.publicar);
router.post("/:id/duplicar", ReceitaController.duplicar);

export default router;
