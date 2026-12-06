import { Router } from "express";
import PerfilSaudeController from "../controllers/PerfilSaudeController.js";
import { proprioOuAdmin, proprioAdminOuNutricionistaVinculado } from "../middlewares/acesso.js";

const router = Router({ mergeParams: true });

// o nutricionista vinculado vê e define o perfil e as metas do paciente...
router.get("/", proprioAdminOuNutricionistaVinculado("usuarioId"), PerfilSaudeController.show);
router.put("/", proprioAdminOuNutricionistaVinculado("usuarioId"), PerfilSaudeController.upsert);
// ...mas não o progresso (só o próprio ou o admin)
router.get("/progresso", proprioOuAdmin("usuarioId"), PerfilSaudeController.progresso);

export default router;
