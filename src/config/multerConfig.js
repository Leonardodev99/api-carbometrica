import multer from "multer";
import { extname, resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { mkdirSync } from "fs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const aleatorio = () => Math.floor(Math.random() * 10000 + 10000);

export const PASTA_IMAGENS = resolve(__dirname, "..", "..", "uploads", "images");
mkdirSync(PASTA_IMAGENS, { recursive: true });

function erroFormato() {
  const erro = new Error("Formato de ficheiro não suportado");
  erro.name = "FormatoInvalidoError";
  return erro;
}

// a extensão vem do tipo permitido, não do nome que o cliente enviou
const EXTENSOES = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
  "application/pdf": ".pdf",
};

const storageImagens = multer.diskStorage({
  destination: (req, file, cb) => cb(null, PASTA_IMAGENS),
  filename: (req, file, cb) => {
    const extensao = EXTENSOES[file.mimetype] ?? extname(file.originalname).toLowerCase();
    cb(null, `${Date.now()}_${aleatorio()}${extensao}`);
  },
});

// imagens e PDF
export default {
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const permitidos = ["image/png", "image/jpeg", "application/pdf"];
    return permitidos.includes(file.mimetype) ? cb(null, true) : cb(erroFormato());
  },
  storage: storageImagens,
};

// só imagens (ex.: foto da receita)
export const imagemConfig = {
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const permitidos = ["image/png", "image/jpeg", "image/webp"];
    return permitidos.includes(file.mimetype) ? cb(null, true) : cb(erroFormato());
  },
  storage: storageImagens,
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
