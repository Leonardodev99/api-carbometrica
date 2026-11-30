import { Router } from "express";
import UsuarioController from "../controllers/UsuarioController.js";

const router = Router();

router.post("/", UsuarioController.store);
router.get("/", UsuarioController.index);
router.get("/:id", UsuarioController.show);
router.put("/:id", UsuarioController.update);
router.put("/:id/senha", UsuarioController.updatePassword);
router.delete("/:id", UsuarioController.destroy);

export default router;
