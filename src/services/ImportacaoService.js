import { parse } from "csv-parse/sync";
import { ESTADOS_ALIMENTO } from "../models/Ingrediente.js";

export const MAX_LINHAS = 5000;

const COLUNAS_OBRIGATORIAS = ["nome_principal", "carbo_100g", "categoria"];
const VERDADEIRO = ["sim", "s", "true", "1", "yes", "y"];
const FALSO = ["", "nao", "n", "false", "0", "no"];

// Erro do ficheiro inteiro (formato, colunas, tamanho): o controller devolve 400.
export class ErroImportacao extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = "ErroImportacao";
  }
}

// Erro de uma linha: a linha vai para o relatório e a importação continua.
class ErroLinha extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = "ErroLinha";
  }
}

// minúsculas e sem acentos: "Tubérculos" -> "tuberculos"
export function normalizar(texto) {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();
}

function paraNumero(valor, campo, { obrigatorio = false } = {}) {
  const texto = String(valor ?? "").trim();
  if (texto === "") {
    if (obrigatorio) throw new ErroLinha(`${campo} é obrigatório`);
    return undefined;
  }
  const numero = Number(texto.replace(",", ".")); // aceita vírgula decimal
  if (Number.isNaN(numero)) throw new ErroLinha(`${campo} inválido: "${texto}"`);
  return numero;
}

function paraBooleano(valor, campo) {
  const texto = normalizar(valor);
  if (VERDADEIRO.includes(texto)) return true;
  if (FALSO.includes(texto)) return false;
  throw new ErroLinha(`${campo} deve ser "sim" ou "não"`);
}

// "kassawa:kimbundu|fúnji" -> [{ nome: "kassawa", idioma: "kimbundu" }, { nome: "fúnji", idioma: "pt" }]
function lerSinonimos(valor) {
  const vistos = new Set();
  const lista = [];
  for (const parte of String(valor ?? "").split("|")) {
    const [nomeBruto, idiomaBruto] = parte.split(":");
    const nome = (nomeBruto ?? "").trim();
    if (!nome) continue;
    const idioma = (idiomaBruto ?? "").trim().toLowerCase() || "pt";
    const chave = `${normalizar(nome)}|${idioma}`;
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    lista.push({ nome, idioma });
  }
  return lista;
}

// Lê o CSV (Buffer, string ou ficheiro do multer) e devolve as linhas como objetos.
export function lerCsv(ficheiro) {
  // um Buffer também tem a propriedade ".buffer" (ArrayBuffer), por isso testa-o primeiro
  const bruto = Buffer.isBuffer(ficheiro) ? ficheiro : (ficheiro?.buffer ?? ficheiro);
  const texto = (Buffer.isBuffer(bruto) ? bruto.toString("utf8") : String(bruto ?? "")).replace(
    // eslint-disable-next-line no-irregular-whitespace
    /^﻿/,
    "",
  );

  if (!texto.trim()) {
    throw new ErroImportacao("O ficheiro está vazio");
  }
  if (texto.includes("�")) {
    throw new ErroImportacao('O ficheiro não está em UTF-8. No Excel, guarda como "CSV UTF-8"');
  }

  // o Excel em português guarda com ";", outros programas com ","
  const cabecalho = texto.split(/\r?\n/, 1)[0];
  const delimiter = cabecalho.split(";").length > cabecalho.split(",").length ? ";" : ",";

  let linhas;
  try {
    linhas = parse(texto, {
      columns: (colunas) => colunas.map((c) => normalizar(c).replace(/\s+/g, "_")),
      delimiter,
      skip_empty_lines: true,
      trim: true,
      relax_column_count: true,
    });
  } catch (error) {
    throw new ErroImportacao(`CSV inválido: ${error.message}`);
  }

  if (linhas.length === 0) {
    throw new ErroImportacao("O ficheiro não tem linhas de dados");
  }
  if (linhas.length > MAX_LINHAS) {
    throw new ErroImportacao(
      `O ficheiro tem ${linhas.length} linhas; o máximo é ${MAX_LINHAS}. Divide-o em partes`,
    );
  }

  const colunas = Object.keys(linhas[0]);
  const emFalta = COLUNAS_OBRIGATORIAS.filter((c) => !colunas.includes(c));
  if (emFalta.length > 0) {
    throw new ErroImportacao(`Colunas obrigatórias em falta: ${emFalta.join(", ")}`);
  }

  return linhas;
}

// Converte e valida uma linha. `categorias` é um Map(nome normalizado -> id).
export function lerLinha(linha, categorias) {
  const nome = String(linha.nome_principal ?? "").trim();
  if (!nome) throw new ErroLinha("nome_principal é obrigatório");

  const estado = normalizar(linha.estado) || "cru";
  if (!ESTADOS_ALIMENTO.includes(estado)) {
    throw new ErroLinha(`estado inválido: "${linha.estado}" (usa: ${ESTADOS_ALIMENTO.join(", ")})`);
  }

  const categoriaTexto = String(linha.categoria ?? "").trim();
  if (!categoriaTexto) throw new ErroLinha("categoria é obrigatória");
  const categoriaId = categorias.get(normalizar(categoriaTexto));
  if (!categoriaId) throw new ErroLinha(`A categoria "${categoriaTexto}" não existe`);

  return {
    dados: {
      nome_principal: nome,
      estado,
      carbo_100g: paraNumero(linha.carbo_100g, "carbo_100g", { obrigatorio: true }),
      fibra_100g: paraNumero(linha.fibra_100g, "fibra_100g") ?? 0,
      indice_glicemico: paraNumero(linha.indice_glicemico, "indice_glicemico") ?? null,
      origem_angola: paraBooleano(linha.origem_angola, "origem_angola"),
      categoria_id: categoriaId,
    },
    sinonimos: lerSinonimos(linha.sinonimos),
  };
}

// Erros que pertencem à linha (vão para o relatório); os restantes sobem como erro 500.
function erroDeLinha(error) {
  return (
    error instanceof ErroLinha ||
    error.name === "SequelizeValidationError" ||
    error.name === "SequelizeUniqueConstraintError"
  );
}

function mensagemDoErro(error) {
  if (error.name === "SequelizeUniqueConstraintError") {
    if (
      /uq_ingrediente_duplicado|chave_duplicado/.test(
        `${error.original?.sqlMessage ?? ""}${error.original?.message ?? ""}`,
      )
    ) {
      return "Já existe um ingrediente com este nome e estado nesta fonte";
    }
    return "Registo duplicado (ingrediente ou sinónimo repetido)";
  }
  if (error.errors?.length) return error.errors.map((e) => e.message).join("; ");
  return error.message;
}

/**
 * Importa ingredientes de um CSV para uma fonte de dados.
 * - ingredientes entram como "aprovado" (a fonte é curada por um admin)
 * - cada linha é independente: as válidas entram, as inválidas vão para o relatório
 * - ignora ingredientes que já existem na fonte (mesmo nome e estado)
 * - com simular=true valida tudo sem gravar nada
 */
export async function importarIngredientes(
  fonte,
  ficheiro,
  { revisor = null, simular = false } = {},
) {
  const { sequelize } = fonte.constructor;
  const { Ingrediente, IngredienteSinonimo, CategoriaIngrediente } = sequelize.models;

  const linhas = lerCsv(ficheiro);

  const categoriasBd = await CategoriaIngrediente.findAll({
    attributes: ["id", "nome"],
    raw: true,
  });
  const categorias = new Map(categoriasBd.map((c) => [normalizar(c.nome), c.id]));

  const existentesBd = await Ingrediente.findAll({
    where: { fonte_dados_id: fonte.id },
    attributes: ["nome_principal", "estado"],
    raw: true,
  });
  const existentes = new Set(
    existentesBd.map((i) => `${normalizar(i.nome_principal)}|${i.estado}`),
  );

  let criados = 0;
  const ignorados = [];
  const erros = [];

  for (let i = 0; i < linhas.length; i += 1) {
    const linha = i + 2; // a linha 1 é o cabeçalho
    try {
      const { dados, sinonimos } = lerLinha(linhas[i], categorias);

      const chave = `${normalizar(dados.nome_principal)}|${dados.estado}`;
      if (existentes.has(chave)) {
        ignorados.push({
          linha,
          nome: dados.nome_principal,
          motivo: "Já existe nesta fonte (mesmo nome e estado)",
        });
        continue;
      }

      const registo = {
        ...dados,
        fonte_dados_id: fonte.id,
        status: "aprovado",
        proposto_por: null,
        revisado_por: revisor?.id ?? null,
      };

      if (simular) {
        await Ingrediente.build(registo).validate();
      } else {
        // uma transação por linha: o ingrediente e os seus sinónimos entram juntos ou não entram
        await sequelize.transaction(async (transaction) => {
          const ingrediente = await Ingrediente.create(registo, { transaction });
          if (sinonimos.length > 0) {
            await IngredienteSinonimo.bulkCreate(
              sinonimos.map((s) => ({ ingrediente_id: ingrediente.id, ...s })),
              { transaction, validate: true },
            );
          }
        });
      }

      existentes.add(chave);
      criados += 1;
    } catch (error) {
      if (!erroDeLinha(error)) throw error;
      erros.push({ linha, mensagem: mensagemDoErro(error) });
    }
  }

  return { simulacao: simular, total_linhas: linhas.length, criados, ignorados, erros };
}
