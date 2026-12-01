import { Router } from "express";
import RegistoConsumoController from "../controllers/RegistoConsumoController.js";

const router = Router();

router.post("/", RegistoConsumoController.store);
router.get("/", RegistoConsumoController.index);
router.get("/resumo", RegistoConsumoController.resumo);
router.get("/:id", RegistoConsumoController.show);
router.put("/:id", RegistoConsumoController.update);
router.delete("/:id", RegistoConsumoController.destroy);

export default router;
