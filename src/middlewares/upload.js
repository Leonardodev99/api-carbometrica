import multer from "multer";
import multerConfig, { csvConfig } from "../config/multerConfig.js";

export const uploadCsv = multer(csvConfig);
export default multer(multerConfig);
