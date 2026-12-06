import { Router } from "express";
import ModeracaoController from "../controllers/ModeracaoController.js";
import auth from "../middlewares/auth.js";
import exigirPapel from "../middlewares/papel.js";

const router = Router();

// moderação das receitas públicas: só o admin
router.use(auth, exigirPapel("admin"));

router.get("/receitas", ModeracaoController.index);
router.get("/receitas/:id", ModeracaoController.show);
router.post("/receitas/:id/ocultar", ModeracaoController.ocultar);
router.post("/receitas/:id/restaurar", ModeracaoController.restaurar);
router.post("/receitas/:id/dispensar-denuncias", ModeracaoController.dispensarDenuncias);

export default router;
