import { Router } from "express";
import AuthController from "../controllers/AuthController.js";
import auth from "../middlewares/auth.js";

const router = Router();

// públicas
router.post("/login", AuthController.login);
router.post("/esqueci-senha", AuthController.esqueciSenha);
router.post("/redefinir-senha", AuthController.redefinirSenha);

// precisa de token
router.get("/me", auth, AuthController.me);

export default router;
