import { Router } from "express";
import AuthController from "../controllers/AuthController.js";
import auth from "../middlewares/auth.js";
import {
  limiteLogin,
  limiteEsqueciSenha,
  limiteRedefinirSenha,
  limiteRefresh,
  limiteReenviarConfirmacao,
  limiteConfirmarEmail,
} from "../middlewares/limitador.js";

const router = Router();

// públicas (com limite de pedidos)
router.post("/login", limiteLogin, AuthController.login);
router.post("/esqueci-senha", limiteEsqueciSenha, AuthController.esqueciSenha);
router.post("/redefinir-senha", limiteRedefinirSenha, AuthController.redefinirSenha);
router.post("/confirmar-email", limiteConfirmarEmail, AuthController.confirmarEmail);
router.post("/reenviar-confirmacao", limiteReenviarConfirmacao, AuthController.reenviarConfirmacao);
router.post("/refresh", limiteRefresh, AuthController.refresh);
router.post("/logout", limiteRefresh, AuthController.logout);

// precisa de token
router.get("/me", auth, AuthController.me);
router.post("/logout-todos", auth, AuthController.logoutTodos);
router.get("/sessoes", auth, AuthController.sessoes);
router.delete("/sessoes", auth, AuthController.terminarOutrasSessoes);
router.delete("/sessoes/:id", auth, AuthController.terminarSessao);

export default router;
