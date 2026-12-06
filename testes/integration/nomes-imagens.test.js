import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  iniciarServidor,
  criarCliente,
  formComImagem,
  limparBase,
  criarUsuario,
  criarCatalogo,
  vigiarImagens,
  fechar,
  PNG,
} from "./helpers/ambiente.js";
import { PASTA_IMAGENS } from "../../src/config/multerConfig.js";

// As imagens abrem sem token (para <img>), por isso o nome do ficheiro é a única "chave" de acesso:
// tem de ser impossível de adivinhar.
const UUID_PNG = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.png$/;

let req, ana, curador, cat, receita;
const imagens = vigiarImagens();

beforeAll(() => {
  req = criarCliente(iniciarServidor());
});
afterAll(async () => {
  await imagens.limpar();
  await fechar();
});
beforeEach(async () => {
  await limparBase();
  await imagens.limpar();
  ana = await criarUsuario("Ana");
  curador = await criarUsuario("Cura", "nutricionista");
  cat = await criarCatalogo();
  receita = (
    await req("POST", "/receitas", {
      token: ana.token,
      json: { nome: "Arroz de Ana", num_porcoes: 2 },
    })
  ).corpo;
});

const nomeDoUrl = (url) => url.split("/images/")[1];

describe("nomes de imagem aleatórios (os três pontos de upload)", () => {
  it("foto do usuário, imagem de receita e de ingrediente recebem um UUID como nome", async () => {
    const foto = await req("POST", "/users/me/foto", {
      token: ana.token,
      form: formComImagem("foto"),
    });
    const rec = await req("POST", `/receitas/${receita.id}/imagem`, {
      token: ana.token,
      form: formComImagem(),
    });
    const ing = await req("POST", `/ingredientes/${cat.arroz.id}/imagem`, {
      token: curador.token,
      form: formComImagem(),
    });

    expect([foto.status, rec.status, ing.status]).toEqual([200, 200, 200]);
    const urls = [foto.corpo.foto_url, rec.corpo.imagem_url, ing.corpo.imagem_url];
    for (const url of urls) {
      expect(nomeDoUrl(url)).toMatch(UUID_PNG);
      expect((await fetch(url)).status).toBe(200); // público: abre sem token
    }
    expect(new Set(urls.map(nomeDoUrl)).size).toBe(3);
  });

  it("o mesmo ficheiro enviado duas vezes gera nomes diferentes (e o antigo é removido)", async () => {
    const a = await req("POST", `/receitas/${receita.id}/imagem`, {
      token: ana.token,
      form: formComImagem(),
    });
    const b = await req("POST", `/receitas/${receita.id}/imagem`, {
      token: ana.token,
      form: formComImagem(),
    });
    expect(nomeDoUrl(a.corpo.imagem_url)).not.toBe(nomeDoUrl(b.corpo.imagem_url));
    expect((await fetch(a.corpo.imagem_url)).status).toBe(404);
    expect((await fetch(b.corpo.imagem_url)).status).toBe(200);
    expect(imagens.novos()).toHaveLength(1);
  });

  it("o nome não tem data nem contador e ignora o nome enviado pelo cliente", async () => {
    const r = await req("POST", `/receitas/${receita.id}/imagem`, {
      token: ana.token,
      form: formComImagem("imagem", PNG, "image/png", "../../segredo-2026.png"),
    });
    const nome = nomeDoUrl(r.corpo.imagem_url);
    expect(nome).not.toMatch(/^\d+_\d+/);
    expect(nome).not.toContain("segredo");
    expect(nome).not.toContain("..");
  });

  it("imagens antigas (nome data_número) continuam a abrir e a ser apagadas normalmente", async () => {
    const nomeAntigo = "1733400000000_12345.png";
    writeFileSync(join(PASTA_IMAGENS, nomeAntigo), PNG);
    await cat.arroz.update({ imagem: nomeAntigo });

    const url = `${process.env.BASE_URL}/images/${nomeAntigo}`;
    expect((await fetch(url)).status).toBe(200);

    // apagar o ingrediente (ou trocar a imagem) remove-a como a qualquer outra
    const r = await req("POST", `/ingredientes/${cat.arroz.id}/imagem`, {
      token: curador.token,
      form: formComImagem(),
    });
    expect(r.status).toBe(200);
    expect((await fetch(url)).status).toBe(404);
  });
});
