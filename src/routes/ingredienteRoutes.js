import { Router } from "express";
import IngredienteController from "../controllers/IngredienteController.js";
import { uploadImagem } from "../middlewares/upload.js";
import auth from "../middlewares/auth.js";
import exigirPapel from "../middlewares/papel.js";

const router = Router();
const curador = exigirPapel("admin", "nutricionista");

// todas as rotas exigem login
router.use(auth);

// qualquer utilizador autenticado (as regras por ingrediente estão no controller)
router.post("/", IngredienteController.store); // propõe: fica "pendente"
router.get("/", IngredienteController.index);
router.get("/:id", IngredienteController.show);
router.get("/:id/calcular", IngredienteController.calcular);
router.put("/:id", IngredienteController.update);
router.delete("/:id", IngredienteController.destroy);
router.post("/:id/resubmeter", IngredienteController.resubmeter); // proponente, se rejeitado
router.post("/:id/sinonimos", IngredienteController.adicionarSinonimo);
router.post("/:id/medidas", IngredienteController.adicionarMedida);

// só admin ou nutricionista
router.post("/:id/aprovar", curador, IngredienteController.aprovar);
router.post("/:id/rejeitar", curador, IngredienteController.rejeitar);
// o papel é verificado antes do multer: pedidos recusados não gravam ficheiros
router.post(
  "/:id/imagem",
  curador,
  uploadImagem.single("imagem"),
  IngredienteController.salvarImagem,
);
router.delete("/:id/imagem", curador, IngredienteController.removerImagem);

export default router;
