import { Router } from "express";
import PerfilSaudeController from "../controllers/PerfilSaudeController.js";

const router = Router({ mergeParams: true });

router.get("/", PerfilSaudeController.show);
router.put("/", PerfilSaudeController.upsert);
router.get("/progresso", PerfilSaudeController.progresso);

export default router;
