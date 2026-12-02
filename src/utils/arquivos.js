import { open, unlink } from "fs/promises";
import { basename, resolve } from "path";

// Apaga um ficheiro da pasta indicada. Não falha se ele já não existir.
// O basename() impede que um nome com "../" saia da pasta.
export async function removerFicheiro(nome, pasta) {
  if (!nome) return;
  try {
    await unlink(resolve(pasta, basename(nome)));
  } catch (error) {
    if (error.code !== "ENOENT") console.error(error);
  }
}

// Apaga um ficheiro pelo caminho completo (ex.: upload rejeitado).
export async function descartarCaminho(caminho) {
  if (!caminho) return;
  try {
    await unlink(caminho);
  } catch (error) {
    if (error.code !== "ENOENT") console.error(error);
  }
}

// O mimetype vem do cliente e pode ser falso. Confirma o tipo real
// pelos primeiros bytes do ficheiro: PNG, JPEG ou WEBP.
export async function ehImagemValida(caminho) {
  let ficheiro;
  try {
    ficheiro = await open(caminho, "r");
    const bytes = Buffer.alloc(12);
    const { bytesRead } = await ficheiro.read(bytes, 0, 12, 0);
    if (bytesRead < 12) return false;

    const png = bytes.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const jpeg = bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
    const webp =
      bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
      bytes.subarray(8, 12).toString("ascii") === "WEBP";

    return png || jpeg || webp;
  } catch {
    return false;
  } finally {
    await ficheiro?.close();
  }
}
