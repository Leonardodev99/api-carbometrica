import { describe, it, expect } from "vitest";
import {
  MAX_LINHAS,
  ErroImportacao,
  normalizar,
  lerCsv,
  lerLinha,
} from "../../../src/services/ImportacaoService.js";

const CAB =
  "nome_principal,estado,carbo_100g,fibra_100g,indice_glicemico,origem_angola,categoria,sinonimos";

const categorias = new Map([
  ["tuberculos", "cat-1"],
  ["cereais", "cat-2"],
]);

// replica o que o multer (memoryStorage) entrega
const ficheiro = (texto) => ({ buffer: Buffer.from(texto, "utf8"), originalname: "x.csv" });

function erroDe(fn) {
  try {
    fn();
  } catch (e) {
    return e;
  }
  return null;
}

describe("normalizar", () => {
  it("tira acentos e passa para minúsculas", () => {
    expect(normalizar("Tubérculos")).toBe("tuberculos");
    expect(normalizar("FUNJI  ")).toBe("funji");
    expect(normalizar("Ação")).toBe("acao");
  });

  it("tolera null/undefined/números", () => {
    expect(normalizar(null)).toBe("");
    expect(normalizar(undefined)).toBe("");
    expect(normalizar(42)).toBe("42");
  });

  it("não mexe nos espaços internos", () => {
    expect(normalizar("  Batata Doce ")).toBe("batata doce");
  });
});

describe("lerCsv — leitura do ficheiro", () => {
  it("lê um CSV com vírgulas e devolve objetos por coluna", () => {
    const linhas = lerCsv(
      ficheiro(`${CAB}\nMandioca,cozido,38,1.8,46,sim,Tubérculos,kassawa:kimbundu`),
    );
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toMatchObject({
      nome_principal: "Mandioca",
      estado: "cozido",
      carbo_100g: "38",
      categoria: "Tubérculos",
      sinonimos: "kassawa:kimbundu",
    });
  });

  it("aceita Buffer, string e ficheiro do multer", () => {
    const texto = `${CAB}\nArroz,cozido,28,0.4,73,nao,Cereais,`;
    expect(lerCsv(Buffer.from(texto))).toHaveLength(1);
    expect(lerCsv(texto)).toHaveLength(1);
    expect(lerCsv(ficheiro(texto))).toHaveLength(1);
  });

  it("deteta ';' (Excel em português)", () => {
    const linhas = lerCsv(
      "nome_principal;carbo_100g;categoria\nArroz;28,5;Cereais\nFunji;30;Cereais",
    );
    expect(linhas).toHaveLength(2);
    expect(linhas[0].carbo_100g).toBe("28,5");
    expect(linhas[1].nome_principal).toBe("Funji");
  });

  it("ignora o BOM do UTF-8 (Excel) no início", () => {
    // eslint-disable-next-line no-irregular-whitespace
    const linhas = lerCsv(`﻿nome_principal,carbo_100g,categoria\nArroz,28,Cereais`);
    expect(Object.keys(linhas[0])).toContain("nome_principal");
  });

  it("aceita fins de linha do Windows (CRLF)", () => {
    const linhas = lerCsv(
      "nome_principal,carbo_100g,categoria\r\nArroz,28,Cereais\r\nFunji,30,Cereais\r\n",
    );
    expect(linhas).toHaveLength(2);
    expect(linhas[1].categoria).toBe("Cereais");
  });

  it("normaliza os nomes das colunas (acentos, maiúsculas, espaços)", () => {
    const linhas = lerCsv("Nome Principal,Carbo 100g,Categoria\nArroz,28,Cereais");
    expect(Object.keys(linhas[0])).toEqual(["nome_principal", "carbo_100g", "categoria"]);
  });

  it("ignora linhas em branco e apara os espaços", () => {
    const linhas = lerCsv(`nome_principal,carbo_100g,categoria\n\n  Arroz , 28 , Cereais \n\n`);
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toMatchObject({
      nome_principal: "Arroz",
      carbo_100g: "28",
      categoria: "Cereais",
    });
  });

  it("aceita valores entre aspas com vírgulas dentro", () => {
    const linhas = lerCsv(`${CAB}\n"Arroz, branco",cozido,28,0,73,nao,Cereais,`);
    expect(linhas[0].nome_principal).toBe("Arroz, branco");
  });

  it("aceita linhas com menos colunas que o cabeçalho (a linha curta falha depois, em lerLinha)", () => {
    const linhas = lerCsv(ficheiro(`${CAB}\nArroz,cozido,28,0,73,nao,Cereais,\nFunji,cozido,30`));
    expect(linhas).toHaveLength(2);
    expect(linhas[1].categoria).toBeUndefined();
    expect(erroDe(() => lerLinha(linhas[1], categorias)).message).toBe("categoria é obrigatória");
  });
});

describe("lerCsv — erros do ficheiro inteiro", () => {
  it.each([
    ["string vazia", ""],
    ["só espaços e quebras de linha", "  \n \r\n "],
  ])("rejeita ficheiro vazio (%s)", (_n, texto) => {
    const erro = erroDe(() => lerCsv(ficheiro(texto)));
    expect(erro).toBeInstanceOf(ErroImportacao);
    expect(erro.message).toBe("O ficheiro está vazio");
  });

  it("rejeita ficheiro nulo", () => {
    expect(erroDe(() => lerCsv(undefined))).toBeInstanceOf(ErroImportacao);
    expect(erroDe(() => lerCsv(null))).toBeInstanceOf(ErroImportacao);
  });

  it("rejeita ficheiro que não está em UTF-8 (Latin-1)", () => {
    const latin1 = Buffer.from(
      "nome_principal,carbo_100g,categoria\nFarinha de milho, 70, Cereais é\n",
      "latin1",
    );
    const erro = erroDe(() => lerCsv({ buffer: latin1 }));
    expect(erro).toBeInstanceOf(ErroImportacao);
    expect(erro.message).toMatch(/UTF-8/);
  });

  it("rejeita ficheiro só com cabeçalho", () => {
    const erro = erroDe(() => lerCsv(ficheiro("nome_principal,carbo_100g,categoria\n")));
    expect(erro).toBeInstanceOf(ErroImportacao);
    expect(erro.message).toBe("O ficheiro não tem linhas de dados");
  });

  it("indica as colunas obrigatórias em falta", () => {
    const erro = erroDe(() => lerCsv(ficheiro("nome_principal,fibra_100g\nArroz,1")));
    expect(erro).toBeInstanceOf(ErroImportacao);
    expect(erro.message).toBe("Colunas obrigatórias em falta: carbo_100g, categoria");
  });

  it("rejeita CSV malformado (aspas por fechar) com ErroImportacao", () => {
    const erro = erroDe(() =>
      lerCsv(ficheiro('nome_principal,carbo_100g,categoria\n"Arroz,28,Cereais')),
    );
    expect(erro).toBeInstanceOf(ErroImportacao);
    expect(erro.message).toMatch(/^CSV inválido/);
  });

  it("aceita exatamente MAX_LINHAS e rejeita MAX_LINHAS + 1", () => {
    const gerar = (n) =>
      "nome_principal,carbo_100g,categoria\n" +
      Array.from({ length: n }, (_, i) => `Item ${i},10,Cereais`).join("\n");

    expect(lerCsv(ficheiro(gerar(MAX_LINHAS)))).toHaveLength(MAX_LINHAS);

    const erro = erroDe(() => lerCsv(ficheiro(gerar(MAX_LINHAS + 1))));
    expect(erro).toBeInstanceOf(ErroImportacao);
    expect(erro.message).toContain(String(MAX_LINHAS + 1));
    expect(erro.message).toContain(String(MAX_LINHAS));
  });

  it("ErroImportacao tem o name certo (o controller usa-o)", () => {
    expect(new ErroImportacao("x").name).toBe("ErroImportacao");
    expect(MAX_LINHAS).toBe(5000);
  });
});

describe("lerLinha — conversão e validação de uma linha", () => {
  const base = {
    nome_principal: "Mandioca",
    estado: "cozido",
    carbo_100g: "38",
    fibra_100g: "1,8",
    indice_glicemico: "46",
    origem_angola: "sim",
    categoria: "Tubérculos",
    sinonimos: "kassawa:kimbundu|fúnji",
  };

  it("converte uma linha completa", () => {
    const { dados, sinonimos } = lerLinha(base, categorias);
    expect(dados).toEqual({
      nome_principal: "Mandioca",
      estado: "cozido",
      carbo_100g: 38,
      fibra_100g: 1.8,
      indice_glicemico: 46,
      origem_angola: true,
      categoria_id: "cat-1",
    });
    expect(sinonimos).toEqual([
      { nome: "kassawa", idioma: "kimbundu" },
      { nome: "fúnji", idioma: "pt" },
    ]);
  });

  it("aplica os valores por omissão", () => {
    const { dados, sinonimos } = lerLinha(
      { nome_principal: "Arroz", carbo_100g: "28", categoria: "cereais" },
      categorias,
    );
    expect(dados.estado).toBe("cru");
    expect(dados.fibra_100g).toBe(0);
    expect(dados.indice_glicemico).toBeNull();
    expect(dados.origem_angola).toBe(false);
    expect(sinonimos).toEqual([]);
  });

  it("apara o nome", () => {
    expect(
      lerLinha({ ...base, nome_principal: "  Mandioca  " }, categorias).dados.nome_principal,
    ).toBe("Mandioca");
  });

  it("estado e categoria ignoram maiúsculas e acentos", () => {
    const { dados } = lerLinha(
      { ...base, estado: "COZIDO", categoria: "  TUBÉRCULOS " },
      categorias,
    );
    expect(dados.estado).toBe("cozido");
    expect(dados.categoria_id).toBe("cat-1");
  });

  it.each(["cru", "cozido", "seco", "frito"])("aceita o estado %s", (estado) => {
    expect(lerLinha({ ...base, estado }, categorias).dados.estado).toBe(estado);
  });

  it("aceita vírgula decimal e ponto decimal", () => {
    expect(lerLinha({ ...base, carbo_100g: "28,5" }, categorias).dados.carbo_100g).toBe(28.5);
    expect(lerLinha({ ...base, carbo_100g: "28.5" }, categorias).dados.carbo_100g).toBe(28.5);
  });

  it("aceita carbo 0", () => {
    expect(lerLinha({ ...base, carbo_100g: "0" }, categorias).dados.carbo_100g).toBe(0);
  });

  it.each([
    ["nome em falta", { nome_principal: "" }, "nome_principal é obrigatório"],
    ["nome só com espaços", { nome_principal: "   " }, "nome_principal é obrigatório"],
    ["estado inválido", { estado: "assado" }, 'estado inválido: "assado"'],
    ["categoria em falta", { categoria: "" }, "categoria é obrigatória"],
    ["categoria desconhecida", { categoria: "Doces" }, 'A categoria "Doces" não existe'],
    ["carbo em falta", { carbo_100g: "" }, "carbo_100g é obrigatório"],
    ["carbo não numérico", { carbo_100g: "muito" }, 'carbo_100g inválido: "muito"'],
    ["fibra não numérica", { fibra_100g: "abc" }, 'fibra_100g inválido: "abc"'],
    ["IG não numérico", { indice_glicemico: "alto" }, 'indice_glicemico inválido: "alto"'],
    [
      "origem_angola inválida",
      { origem_angola: "talvez" },
      'origem_angola deve ser "sim" ou "não"',
    ],
  ])("rejeita: %s", (_n, alteracao, mensagem) => {
    const erro = erroDe(() => lerLinha({ ...base, ...alteracao }, categorias));
    expect(erro).not.toBeNull();
    expect(erro.name).toBe("ErroLinha");
    expect(erro.message).toContain(mensagem);
  });

  it("a mensagem do estado inválido lista os estados aceites", () => {
    const erro = erroDe(() => lerLinha({ ...base, estado: "x" }, categorias));
    expect(erro.message).toContain("cru, cozido, seco, frito");
  });

  it("um erro de linha NÃO é ErroImportacao (não aborta o ficheiro)", () => {
    const erro = erroDe(() => lerLinha({ ...base, estado: "x" }, categorias));
    expect(erro).not.toBeInstanceOf(ErroImportacao);
  });

  it.each(["sim", "SIM", "Sim", "s", "true", "1", "yes", "y"])(
    "origem_angola verdadeiro: %s",
    (v) => {
      expect(lerLinha({ ...base, origem_angola: v }, categorias).dados.origem_angola).toBe(true);
    },
  );

  it.each(["", "não", "nao", "NÃO", "n", "false", "0", "no"])("origem_angola falso: %j", (v) => {
    expect(lerLinha({ ...base, origem_angola: v }, categorias).dados.origem_angola).toBe(false);
  });

  it("origem_angola ausente é falso", () => {
    const { origem_angola, ...semOrigem } = base;
    expect(lerLinha(semOrigem, categorias).dados.origem_angola).toBe(false);
  });

  describe("sinónimos", () => {
    const sin = (valor) => lerLinha({ ...base, sinonimos: valor }, categorias).sinonimos;

    it("sem idioma assume pt", () => {
      expect(sin("macaxeira")).toEqual([{ nome: "macaxeira", idioma: "pt" }]);
    });

    it("idioma em minúsculas", () => {
      expect(sin("kassawa:Kimbundu")).toEqual([{ nome: "kassawa", idioma: "kimbundu" }]);
    });

    it("ignora partes vazias e espaços", () => {
      expect(sin(" a : pt || :kimbundu | b ")).toEqual([
        { nome: "a", idioma: "pt" },
        { nome: "b", idioma: "pt" },
      ]);
    });

    it("remove repetidos (mesmo nome sem acentos/maiúsculas e mesmo idioma)", () => {
      expect(sin("Fúnji|funji|FUNJI:pt")).toEqual([{ nome: "Fúnji", idioma: "pt" }]);
    });

    it("o mesmo nome em idiomas diferentes não é repetido", () => {
      expect(sin("kassawa:kimbundu|kassawa:umbundu")).toHaveLength(2);
    });

    it("vazio ou ausente dá lista vazia", () => {
      expect(sin("")).toEqual([]);
      expect(sin(undefined)).toEqual([]);
    });
  });
});

describe("lerCsv + lerLinha em conjunto", () => {
  it("o ficheiro modelo do Excel (';', vírgula decimal) chega aos dados certos", () => {
    const texto =
      "nome_principal;estado;carbo_100g;fibra_100g;indice_glicemico;origem_angola;categoria;sinonimos\n" +
      "Mandioca;cozido;38,1;1,8;46;Sim;Tubérculos;kassawa:kimbundu\n";
    const [linha] = lerCsv(ficheiro(texto));
    const { dados, sinonimos } = lerLinha(linha, categorias);
    expect(dados.carbo_100g).toBe(38.1);
    expect(dados.fibra_100g).toBe(1.8);
    expect(dados.origem_angola).toBe(true);
    expect(dados.categoria_id).toBe("cat-1");
    expect(sinonimos).toEqual([{ nome: "kassawa", idioma: "kimbundu" }]);
  });
});
