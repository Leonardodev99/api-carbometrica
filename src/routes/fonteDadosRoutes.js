import { Router } from "express";
import FonteDadosController from "../controllers/FonteDadosController.js";
import { uploadCsv } from "../middlewares/upload.js";
import auth from "../middlewares/auth.js";
import exigirPapel from "../middlewares/papel.js";

const router = Router();
const admin = exigirPapel("admin");

// todas as rotas exigem login
router.use(auth);

// leitura: qualquer utilizador autenticado
router.get("/", FonteDadosController.index);
router.get("/:id", FonteDadosController.show);

// escrita: só admin
router.post("/", admin, FonteDadosController.store);
router.put("/:id", admin, FonteDadosController.update);
router.delete("/:id", admin, FonteDadosController.destroy);
// o papel é verificado antes do multer: um não-admin nem chega a enviar o ficheiro
router.post("/:id/importar", admin, uploadCsv.single("ficheiro"), FonteDadosController.importar);

export default router;
