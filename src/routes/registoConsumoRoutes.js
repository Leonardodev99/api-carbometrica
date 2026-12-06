import { Router } from "express";
import RegistoConsumoController from "../controllers/RegistoConsumoController.js";
import auth from "../middlewares/auth.js";

const router = Router();

// todas as rotas exigem login; cada utilizador só acede aos seus próprios registos
router.use(auth);

router.post("/", RegistoConsumoController.store);
router.get("/", RegistoConsumoController.index);
router.get("/resumo", RegistoConsumoController.resumo);
router.get("/resumo-periodo", RegistoConsumoController.resumoPeriodo);
router.get("/:id", RegistoConsumoController.show);
router.put("/:id", RegistoConsumoController.update);
router.delete("/:id", RegistoConsumoController.destroy);

export default router;
