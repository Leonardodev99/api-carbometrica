import { describe, it, expect } from "vitest";
import multerConfig, { imagemConfig, csvConfig } from "../../../src/config/multerConfig.js";

// corre o fileFilter como o multer o faz e devolve { erro, aceite }
function filtrar(config, ficheiro) {
  let resultado;
  config.fileFilter({}, ficheiro, (erro, aceite) => {
    resultado = { erro, aceite };
  });
  return resultado;
}

const f = (mimetype, originalname = "x") => ({ mimetype, originalname });

describe("imagemConfig", () => {
  it.each(["image/png", "image/jpeg", "image/webp"])("aceita %s", (mime) => {
    const { erro, aceite } = filtrar(imagemConfig, f(mime, "foto.img"));
    expect(erro).toBeNull();
    expect(aceite).toBe(true);
  });

  it.each(["application/pdf", "image/gif", "text/plain", "image/svg+xml", "text/html"])(
    "recusa %s com FormatoInvalidoError",
    (mime) => {
      const { erro } = filtrar(imagemConfig, f(mime));
      expect(erro).toBeInstanceOf(Error);
      expect(erro.name).toBe("FormatoInvalidoError");
    },
  );

  it("limite de 5 MB", () => {
    expect(imagemConfig.limits.fileSize).toBe(5 * 1024 * 1024);
  });

  it("gera o nome no servidor, com a extensão do tipo (ignora o nome do cliente)", () => {
    let nome;
    imagemConfig.storage.getFilename(
      {},
      f("image/jpeg", "../../etc/passwd.exe"),
      (e, n) => (nome = n),
    );
    expect(nome).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.jpg$/,
    );
    expect(nome).not.toContain("passwd");
  });

  it("o nome não contém data nem contador (não se adivinha a partir de uma imagem conhecida)", () => {
    const antes = Date.now();
    let nome;
    imagemConfig.storage.getFilename({}, f("image/png"), (e, n) => (nome = n));
    expect(nome).not.toContain(String(antes).slice(0, 8));
    expect(nome).not.toMatch(/^\d+_/);
  });

  it("sem tipo conhecido não herda a extensão do cliente", () => {
    let nome;
    imagemConfig.storage.getFilename(
      {},
      f("application/x-qualquer", "malicioso.php"),
      (e, n) => (nome = n),
    );
    expect(nome).not.toContain("php");
    expect(nome).toMatch(/^[0-9a-f-]{36}$/);
  });

  it.each([
    ["image/png", ".png"],
    ["image/webp", ".webp"],
  ])("extensão de %s é %s", (mime, ext) => {
    let nome;
    imagemConfig.storage.getFilename({}, f(mime, "a.xyz"), (e, n) => (nome = n));
    expect(nome.endsWith(ext)).toBe(true);
  });

  it("nomes gerados em massa nunca coincidem", () => {
    const nomes = new Set();
    for (let i = 0; i < 2000; i++) {
      imagemConfig.storage.getFilename({}, f("image/png"), (e, n) => nomes.add(n));
    }
    expect(nomes.size).toBe(2000);
  });
});

describe("configuração por omissão (imagens e PDF)", () => {
  it("aceita png, jpeg e pdf; recusa webp", () => {
    expect(filtrar(multerConfig, f("image/png")).aceite).toBe(true);
    expect(filtrar(multerConfig, f("image/jpeg")).aceite).toBe(true);
    expect(filtrar(multerConfig, f("application/pdf")).aceite).toBe(true);
    expect(filtrar(multerConfig, f("image/webp")).erro.name).toBe("FormatoInvalidoError");
  });
});

describe("csvConfig", () => {
  it.each([
    ["text/csv", "dados.csv"],
    ["application/vnd.ms-excel", "dados.csv"], // Windows
    ["text/plain", "dados.csv"],
    ["text/csv", "DADOS.CSV"],
  ])("aceita %s com nome %s", (mime, nome) => {
    const { erro, aceite } = filtrar(csvConfig, f(mime, nome));
    expect(erro).toBeNull();
    expect(aceite).toBe(true);
  });

  it.each([
    ["text/csv", "dados.txt"], // extensão errada
    ["text/csv", "dados"], // sem extensão
    ["application/pdf", "dados.csv"], // mime errado
    ["application/octet-stream", "dados.csv"],
    ["text/html", "dados.csv"],
    ["text/csv", "dados.csv.exe"],
  ])("recusa %s com nome %s", (mime, nome) => {
    const { erro } = filtrar(csvConfig, f(mime, nome));
    expect(erro?.name).toBe("FormatoInvalidoError");
  });

  it("limite de 2 MB e fica em memória (tem buffer, não vai para disco)", () => {
    expect(csvConfig.limits.fileSize).toBe(2 * 1024 * 1024);
    expect(csvConfig.storage.constructor.name).toBe("MemoryStorage");
  });
});
