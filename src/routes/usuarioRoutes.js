import { Router } from "express";
import UsuarioController from "../controllers/UsuarioController.js";
import perfilSaudeRoutes from "./perfilSaudeRoutes.js";
import consumosDoPacienteRoutes from "./consumosDoPacienteRoutes.js";
import { uploadImagem } from "../middlewares/upload.js";
import auth from "../middlewares/auth.js";
import exigirPapel from "../middlewares/papel.js";
import { proprioOuAdmin } from "../middlewares/acesso.js";
import {
  limiteRegisto,
  limiteDispositivo,
  limiteConfirmarNovoEmail,
} from "../middlewares/limitador.js";
import DispositivoController from "../controllers/DispositivoController.js";

const router = Router();

// público: criar conta (com limite de pedidos por IP)
router.post("/", limiteRegisto, UsuarioController.store);

// ações pessoais: "me" é o utilizador do token (não há id para enviar nem para falsificar).
// Têm de vir ANTES das rotas /:id, senão o Express trataria "me" como um id.
router.post(
  "/me/email/confirmar",
  auth,
  limiteConfirmarNovoEmail,
  UsuarioController.confirmarNovoEmail,
);
router.put("/me/senha", auth, UsuarioController.updatePassword);
router.post("/me/foto", auth, uploadImagem.single("foto"), UsuarioController.salvarFoto);
router.delete("/me/foto", auth, UsuarioController.removerFoto);
// aparelhos para notificações push (token do Expo)
router.post("/me/dispositivos", auth, limiteDispositivo, DispositivoController.registar);
router.delete("/me/dispositivos", auth, DispositivoController.remover);

// só admin
router.get("/", auth, exigirPapel("admin"), UsuarioController.index);
router.put("/:id/papel", auth, exigirPapel("admin"), UsuarioController.atualizarPapel);

// o próprio ou admin
router.get("/:id", auth, proprioOuAdmin(), UsuarioController.show);
router.put("/:id", auth, proprioOuAdmin(), UsuarioController.update);
router.delete("/:id", auth, proprioOuAdmin(), UsuarioController.destroy);
// perfil de saúde: o próprio, o admin ou o nutricionista vinculado (as permissões estão nas rotas do perfil)
router.use("/:usuarioId/perfil", auth, perfilSaudeRoutes);
// consumos de um paciente: só leitura, só o nutricionista vinculado (as permissões estão nas rotas)
router.use("/:usuarioId/consumos", auth, consumosDoPacienteRoutes);

export default router;
