import { Router } from "express";
import AuthController from "../controllers/AuthController.js";
import auth from "../middlewares/auth.js";
import { limiteLogin, limiteEsqueciSenha, limiteRedefinirSenha } from "../middlewares/limitador.js";

const router = Router();

// públicas (com limite de pedidos)
router.post("/login", limiteLogin, AuthController.login);
router.post("/esqueci-senha", limiteEsqueciSenha, AuthController.esqueciSenha);
router.post("/redefinir-senha", limiteRedefinirSenha, AuthController.redefinirSenha);

// precisa de token
router.get("/me", auth, AuthController.me);

export default router;
