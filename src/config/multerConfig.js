import multer from "multer";
import { extname, resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { mkdirSync } from "fs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const aleatorio = () => Math.floor(Math.random() * 10000 + 10000);

const pastaImagens = resolve(__dirname, "..", "..", "uploads", "images");
mkdirSync(pastaImagens, { recursive: true });

function erroFormato() {
  const erro = new Error("Formato de ficheiro não suportado");
  erro.name = "FormatoInvalidoError";
  return erro;
}

// imagens e PDF
export default {
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const permitidos = ["image/png", "image/jpeg", "application/pdf"];
    return permitidos.includes(file.mimetype) ? cb(null, true) : cb(erroFormato());
  },
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, pastaImagens),
    filename: (req, file, cb) =>
      cb(null, `${Date.now()}_${aleatorio()}${extname(file.originalname).toLowerCase()}`),
  }),
};

// CSV de importação: fica em memória, não precisa de ser guardado em disco
export const csvConfig = {
  limits: { fileSize: 2 * 1024 * 1024 },
  storage: multer.memoryStorage(),
  fileFilter: (req, file, cb) => {
    // o Windows envia muitas vezes application/vnd.ms-excel para .csv, por isso valida a extensão também
    const mimesCsv = ["text/csv", "application/vnd.ms-excel", "text/plain"];
    const ehCsv =
      extname(file.originalname).toLowerCase() === ".csv" && mimesCsv.includes(file.mimetype);
    return ehCsv ? cb(null, true) : cb(erroFormato());
  },
};
