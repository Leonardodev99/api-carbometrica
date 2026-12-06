import { Router } from "express";
import VinculoController from "../controllers/VinculoController.js";
import auth from "../middlewares/auth.js";
import { limiteConvite } from "../middlewares/limitador.js";

const router = Router();

// todas precisam de login; cada pessoa só vê e mexe nos seus vínculos
router.use(auth);

router.get("/", VinculoController.index);
router.get("/historico", VinculoController.historico);
router.post("/", limiteConvite, VinculoController.store);
router.post("/:id/aceitar", VinculoController.aceitar);
router.delete("/:id", VinculoController.destroy);

export default router;
