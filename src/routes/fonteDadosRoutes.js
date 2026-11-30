import { Router } from "express";
import FonteDadosController from "../controllers/FonteDadosController.js";

const router = Router();

router.post("/", FonteDadosController.store);
router.get("/", FonteDadosController.index);
router.get("/:id", FonteDadosController.show);
router.put("/:id", FonteDadosController.update);
router.delete("/:id", FonteDadosController.destroy);

export default router;
