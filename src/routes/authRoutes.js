import { Router } from "express";
import AuthController from "../controllers/AuthController.js";
import auth from "../middlewares/auth.js";

const router = Router();

router.post("/login", AuthController.login);
router.get("/me", auth, AuthController.me);

export default router;
