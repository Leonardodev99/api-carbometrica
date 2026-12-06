import { Router } from "express";
import PerfilSaudeController from "../controllers/PerfilSaudeController.js";
import { proprioAdminOuNutricionistaVinculado } from "../middlewares/acesso.js";

const router = Router({ mergeParams: true });

// o nutricionista vinculado vê e define o perfil e as metas do paciente...
router.get("/", proprioAdminOuNutricionistaVinculado("usuarioId"), PerfilSaudeController.show);
router.put("/", proprioAdminOuNutricionistaVinculado("usuarioId"), PerfilSaudeController.upsert);
// ...e o progresso face às metas (só leitura)
router.get(
  "/progresso",
  proprioAdminOuNutricionistaVinculado("usuarioId"),
  PerfilSaudeController.progresso,
);

export default router;
