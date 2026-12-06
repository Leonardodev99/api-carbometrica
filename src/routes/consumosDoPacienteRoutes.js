import { Router } from "express";
import RegistoConsumoController from "../controllers/RegistoConsumoController.js";
import { soNutricionistaVinculado } from "../middlewares/acesso.js";

const router = Router({ mergeParams: true });

// Só leitura, para o nutricionista com vínculo ativo (o paciente usa /consumos).
// Não há POST, PUT nem DELETE: o nutricionista não altera registos de ninguém.
router.get("/", soNutricionistaVinculado("usuarioId"), RegistoConsumoController.indexDoPaciente);
router.get(
  "/resumo",
  soNutricionistaVinculado("usuarioId"),
  RegistoConsumoController.resumoDoPaciente,
);

router.get(
  "/resumo-periodo",
  soNutricionistaVinculado("usuarioId"),
  RegistoConsumoController.resumoPeriodoDoPaciente,
);

export default router;
