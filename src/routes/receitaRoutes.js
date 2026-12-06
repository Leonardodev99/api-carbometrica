import { Router } from "express";
import ReceitaController from "../controllers/ReceitaController.js";
import { uploadImagem } from "../middlewares/upload.js";
import auth from "../middlewares/auth.js";
import autor from "../middlewares/receita.js";
import { limiteDenuncia } from "../middlewares/limitador.js";

const router = Router();

// todas as rotas exigem login
router.use(auth);

// qualquer utilizador autenticado (públicas e as suas; as privadas de outros dão 404)
router.post("/", ReceitaController.store);
router.get("/", ReceitaController.index);
router.get("/:id", ReceitaController.show);
router.post("/:id/duplicar", ReceitaController.duplicar);
router.post("/:id/denunciar", limiteDenuncia, ReceitaController.denunciar);

// só o autor (o middleware "autor" carrega a receita em req.receita)
router.put("/:id", autor, ReceitaController.update);
router.delete("/:id", autor, ReceitaController.destroy);
router.post("/:id/publicar", autor, ReceitaController.publicar);
router.post("/:id/pedir-revisao", autor, ReceitaController.pedirRevisao);

router.post("/:id/ingredientes", autor, ReceitaController.adicionarIngrediente);
router.put("/:id/ingredientes/:itemId", autor, ReceitaController.alterarIngrediente);
router.delete("/:id/ingredientes/:itemId", autor, ReceitaController.removerIngrediente);

// "autor" vem antes do multer: pedidos recusados não gravam ficheiros
router.post("/:id/imagem", autor, uploadImagem.single("imagem"), ReceitaController.salvarImagem);
router.delete("/:id/imagem", autor, ReceitaController.removerImagem);

export default router;
