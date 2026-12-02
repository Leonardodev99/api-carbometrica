import { Router } from "express";
import IngredienteController from "../controllers/IngredienteController.js";
import { uploadImagem } from "../middlewares/upload.js";

const router = Router();

router.post("/", IngredienteController.store);
router.get("/", IngredienteController.index);
router.get("/:id", IngredienteController.show);
router.put("/:id", IngredienteController.update);
router.delete("/:id", IngredienteController.destroy);
router.post("/:id/aprovar", IngredienteController.aprovar);
router.post("/:id/rejeitar", IngredienteController.rejeitar);
router.get("/:id/calcular", IngredienteController.calcular);
router.post("/:id/sinonimos", IngredienteController.adicionarSinonimo);
router.post("/:id/medidas", IngredienteController.adicionarMedida);
router.post("/:id/imagem", uploadImagem.single("imagem"), IngredienteController.salvarImagem);
router.delete("/:id/imagem", IngredienteController.removerImagem);

export default router;
