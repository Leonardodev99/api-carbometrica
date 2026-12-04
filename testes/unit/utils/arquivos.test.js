import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtemp, writeFile, rm, access, mkdir } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { ehImagemValida, removerFicheiro, descartarCaminho } from "../../../src/utils/arquivos.js";

let pasta;

const existe = (caminho) =>
  access(caminho).then(
    () => true,
    () => false,
  );

async function criar(nome, bytes) {
  const caminho = join(pasta, nome);
  await writeFile(caminho, bytes);
  return caminho;
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const WEBP = Buffer.concat([
  Buffer.from("RIFF", "ascii"),
  Buffer.from([0x24, 0, 0, 0]),
  Buffer.from("WEBP", "ascii"),
  Buffer.from("VP8 ", "ascii"),
]);

beforeEach(async () => {
  pasta = await mkdtemp(join(tmpdir(), "carbo-teste-"));
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(pasta, { recursive: true, force: true });
});

describe("ehImagemValida", () => {
  it("aceita PNG", async () => {
    expect(await ehImagemValida(await criar("a.png", PNG))).toBe(true);
  });

  it("aceita JPEG", async () => {
    expect(await ehImagemValida(await criar("a.jpg", JPEG))).toBe(true);
  });

  it("aceita WEBP", async () => {
    expect(await ehImagemValida(await criar("a.webp", WEBP))).toBe(true);
  });

  it("rejeita PDF", async () => {
    const pdf = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj");
    expect(await ehImagemValida(await criar("a.pdf", pdf))).toBe(false);
  });

  it("rejeita texto com extensão de imagem", async () => {
    expect(await ehImagemValida(await criar("falso.png", "isto é só texto, não uma imagem"))).toBe(
      false,
    );
  });

  it("rejeita GIF", async () => {
    const gif = Buffer.concat([Buffer.from("GIF89a"), Buffer.alloc(10)]);
    expect(await ehImagemValida(await criar("a.gif", gif))).toBe(false);
  });

  it("rejeita executável/script disfarçado", async () => {
    const exe = Buffer.concat([Buffer.from("MZ"), Buffer.alloc(30)]);
    expect(await ehImagemValida(await criar("a.png", exe))).toBe(false);
  });

  it("rejeita RIFF que não é WEBP (ex.: WAV)", async () => {
    const wav = Buffer.concat([
      Buffer.from("RIFF"),
      Buffer.from([0x24, 0, 0, 0]),
      Buffer.from("WAVE"),
      Buffer.alloc(8),
    ]);
    expect(await ehImagemValida(await criar("a.webp", wav))).toBe(false);
  });

  it("rejeita ficheiro com menos de 12 bytes, mesmo com cabeçalho PNG", async () => {
    expect(await ehImagemValida(await criar("curto.png", PNG.subarray(0, 8)))).toBe(false);
  });

  it("rejeita ficheiro vazio", async () => {
    expect(await ehImagemValida(await criar("vazio.png", Buffer.alloc(0)))).toBe(false);
  });

  it("rejeita ficheiro que não existe (sem lançar erro)", async () => {
    expect(await ehImagemValida(join(pasta, "nao-existe.png"))).toBe(false);
  });

  it("rejeita um caminho que é uma pasta", async () => {
    const sub = join(pasta, "sub");
    await mkdir(sub);
    expect(await ehImagemValida(sub)).toBe(false);
  });

  it("só olha para o início: lixo depois do cabeçalho não importa", async () => {
    const grande = Buffer.concat([PNG, Buffer.alloc(100_000, 0x41)]);
    expect(await ehImagemValida(await criar("grande.png", grande))).toBe(true);
  });
});

describe("removerFicheiro", () => {
  it("apaga o ficheiro da pasta indicada", async () => {
    const caminho = await criar("x.png", PNG);
    await removerFicheiro("x.png", pasta);
    expect(await existe(caminho)).toBe(false);
  });

  it("não falha se o ficheiro já não existe (e não regista erro)", async () => {
    await expect(removerFicheiro("nao-existe.png", pasta)).resolves.toBeUndefined();
    expect(console.error).not.toHaveBeenCalled();
  });

  it.each([null, undefined, ""])("nome vazio (%j) não faz nada", async (nome) => {
    const caminho = await criar("fica.png", PNG);
    await expect(removerFicheiro(nome, pasta)).resolves.toBeUndefined();
    expect(await existe(caminho)).toBe(true);
  });

  it("não sai da pasta com '../' (usa só o nome do ficheiro)", async () => {
    const dentro = join(pasta, "uploads");
    await mkdir(dentro);
    const fora = await criar("importante.txt", "não apagar");
    await removerFicheiro("../importante.txt", dentro);
    expect(await existe(fora)).toBe(true);
  });

  it("um caminho absoluto no nome também não escapa da pasta", async () => {
    const dentro = join(pasta, "uploads");
    await mkdir(dentro);
    const fora = await criar("importante.txt", "não apagar");
    await removerFicheiro(fora, dentro); // basename -> "importante.txt", que não existe em "dentro"
    expect(await existe(fora)).toBe(true);
  });

  it("regista (sem lançar) erros que não sejam ENOENT", async () => {
    const sub = join(pasta, "dir");
    await mkdir(sub); // unlink numa pasta dá EISDIR/EPERM
    await expect(removerFicheiro("dir", pasta)).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalled();
  });
});

describe("descartarCaminho", () => {
  it("apaga pelo caminho completo", async () => {
    const caminho = await criar("y.png", PNG);
    await descartarCaminho(caminho);
    expect(await existe(caminho)).toBe(false);
  });

  it("não falha se não existe", async () => {
    await expect(descartarCaminho(join(pasta, "nada.png"))).resolves.toBeUndefined();
    expect(console.error).not.toHaveBeenCalled();
  });

  it.each([null, undefined, ""])("caminho vazio (%j) não faz nada", async (valor) => {
    await expect(descartarCaminho(valor)).resolves.toBeUndefined();
  });
});
