import { Router } from "express";
import FonteDadosController from "../controllers/FonteDadosController.js";
import { uploadCsv } from "../middlewares/upload.js";

const router = Router();

router.post("/", FonteDadosController.store);
router.get("/", FonteDadosController.index);
router.get("/:id", FonteDadosController.show);
router.put("/:id", FonteDadosController.update);
router.delete("/:id", FonteDadosController.destroy);
router.post("/:id/importar", uploadCsv.single("ficheiro"), FonteDadosController.importar);

export default router;
