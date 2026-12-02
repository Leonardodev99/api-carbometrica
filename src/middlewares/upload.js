import multer from "multer";
import multerConfig, { csvConfig, imagemConfig } from "../config/multerConfig.js";

export const uploadCsv = multer(csvConfig);
export const uploadImagem = multer(imagemConfig);
export default multer(multerConfig);
