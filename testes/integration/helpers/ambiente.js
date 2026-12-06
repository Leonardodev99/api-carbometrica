import { vi } from "vitest";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { readdirSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";

import app from "../../../app.js";
import connection from "../../../src/database/index.js";
import transporter from "../../../src/config/email.js";
import { PASTA_IMAGENS } from "../../../src/config/multerConfig.js";

export const {
  Usuario,
  PerfilSaude,
  FonteDados,
  CategoriaIngrediente,
  Ingrediente,
  IngredienteSinonimo,
  MedidaCaseira,
  Receita,
  ReceitaIngrediente,
  RegistoConsumo,
  RedefinicaoSenha,
  Sessao,
  Vinculo,
  VinculoEvento,
  Dispositivo,
  DenunciaReceita,
} = connection.models;
export { connection };

export const SENHA = "senha1234";
export const UUID_INEXISTENTE = "00000000-0000-4000-8000-000000000000";

// PNG de 1×1 píxel (válido: passa a verificação dos bytes)
export const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

// Rede de segurança: se isto apontar para outra base, NADA corre.
function garantirBaseDeTestes() {
  const nome = connection.config.database;
  if (!String(nome).endsWith("_test")) {
    throw new Error(
      `Recusado: os testes de integração ligaram a "${nome}", que não é uma base _test`,
    );
  }
}

// ---------- servidor ----------
let servidor;

export function iniciarServidor() {
  garantirBaseDeTestes();
  servidor = app.listen(0);
  const base = `http://localhost:${servidor.address().port}`;
  process.env.BASE_URL = base; // para os URLs das imagens
  return base;
}

export async function pararServidor() {
  await new Promise((resolver) => servidor?.close(resolver));
  servidor?.closeAllConnections?.();
}

// ---------- cliente HTTP ----------
// cliente(base)(metodo, caminho, { token, json, form }) → { status, corpo, resposta }
export function criarCliente(base) {
  return async (metodo, caminho, { token, json, form, headers = {} } = {}) => {
    const resposta = await fetch(base + caminho, {
      method: metodo,
      headers: {
        ...(json !== undefined && { "Content-Type": "application/json" }),
        ...(token && { Authorization: `Bearer ${token}` }),
        ...headers,
      },
      body: form ?? (json !== undefined ? JSON.stringify(json) : undefined),
    });
    const corpo = await resposta.json().catch(() => null);
    return { status: resposta.status, corpo, resposta };
  };
}

export function formComImagem(
  campo = "imagem",
  conteudo = PNG,
  tipo = "image/png",
  nome = "x.png",
) {
  const form = new FormData();
  form.append(campo, new Blob([conteudo], { type: tipo }), nome);
  return form;
}

// ---------- base de dados ----------
// Esvazia as tabelas pela ordem das dependências (não usa TRUNCATE nem desliga as chaves
// estrangeiras: assim as regras reais das tabelas continuam ativas).
export async function limparBase() {
  garantirBaseDeTestes();
  const ordem = [
    RegistoConsumo,
    DenunciaReceita,
    ReceitaIngrediente,
    Receita,
    MedidaCaseira,
    IngredienteSinonimo,
    Ingrediente,
    CategoriaIngrediente,
    FonteDados,
    RedefinicaoSenha,
    Sessao,
    VinculoEvento,
    Vinculo,
    Dispositivo,
    PerfilSaude,
    Usuario,
  ];
  for (const modelo of ordem) await modelo.destroy({ where: {} });
}

let hashDaSenha;
export async function criarUsuario(nome, papel = "usuario", extra = {}) {
  hashDaSenha ??= await bcrypt.hash(SENHA, 4); // custo baixo: só nos testes
  const usuario = await Usuario.create({
    nome,
    email: `${nome.toLowerCase()}@teste.com`,
    senha_hash: hashDaSenha,
    papel,
    ...extra,
  });
  return { usuario, token: tokenDe(usuario) };
}

export const tokenDe = (usuario) =>
  jwt.sign({ id: usuario.id, tv: usuario.token_versao ?? 0 }, process.env.TOKEN_SECRET, {
    algorithm: "HS256",
    expiresIn: "1h",
  });

export async function criarCatalogo() {
  const fonte = await FonteDados.create({ nome: "Tabela de teste", nivel_confianca: "alto" });
  const categoria = await CategoriaIngrediente.create({ nome: "Cereais" });
  const arroz = await Ingrediente.create({
    nome_principal: "Arroz",
    estado: "cozido",
    carbo_100g: 28,
    categoria_id: categoria.id,
    fonte_dados_id: fonte.id,
    status: "aprovado",
  });
  return { fonte, categoria, arroz };
}

// ---------- emails ----------
// Substitui o envio real: guarda as mensagens em vez de ir ao SMTP.
export function capturarEmails() {
  const enviados = [];
  const espiao = vi.spyOn(transporter, "sendMail").mockImplementation(async (mensagem) => {
    enviados.push(mensagem);
    return {};
  });
  return {
    enviados,
    ultimoCodigo: () => enviados.at(-1)?.text.match(/\b(\d{6})\b/)?.[1],
    falhar: () => espiao.mockRejectedValue(new Error("SMTP em baixo")),
    reparar: () =>
      espiao.mockImplementation(async (mensagem) => {
        enviados.push(mensagem);
        return {};
      }),
    limpar: () => (enviados.length = 0),
  };
}

// ---------- ficheiros enviados ----------
const listar = () => readdirSync(PASTA_IMAGENS).filter((f) => !f.startsWith("."));

// Regista os ficheiros que existem agora; ao terminar apaga só os que os testes criaram.
export function vigiarImagens() {
  const antes = new Set(listar());
  return {
    novos: () => listar().filter((f) => !antes.has(f)),
    limpar: async () => {
      for (const f of listar().filter((x) => !antes.has(x))) {
        await rm(join(PASTA_IMAGENS, f), { force: true });
      }
    },
  };
}

export async function fechar() {
  await pararServidor();
  await connection.close();
}
