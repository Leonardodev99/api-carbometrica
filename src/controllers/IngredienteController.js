import Ingrediente, { ESTADOS_ALIMENTO, STATUS_INGREDIENTE } from "../models/Ingrediente.js";
// eslint-disable-next-line no-unused-vars
import Usuario from "../models/Usuario.js";
import CategoriaIngrediente from "../models/CategoriaIngrediente.js";
import FonteDados from "../models/FonteDados.js";
import { PASTA_IMAGENS } from "../config/multerConfig.js";
import { descartarCaminho, ehImagemValida, removerFicheiro } from "../utils/arquivos.js";

// campos que o cliente pode enviar (status e revisado_por nunca vêm do corpo)
const CAMPOS_PERMITIDOS = [
  "nome_principal",
  "estado",
  "carbo_100g",
  "fibra_100g",
  "indice_glicemico",
  "origem_angola",
  "categoria_id",
  "fonte_dados_id",
];

const LIMITE_POR_PAGINA = 20;
const LIMITE_MAXIMO = 100;

function extrairDados(body) {
  const dados = {};
  for (const campo of CAMPOS_PERMITIDOS) {
    if (body[campo] !== undefined) dados[campo] = body[campo];
  }
  return dados;
}

function tratarErro(error, res) {
  if (error.name === "SequelizeUniqueConstraintError") {
    // a restrição da migração chama-se uq_sinonimo_ingrediente_nome_idioma
    const detalhe = error.original?.sqlMessage ?? "";
    if (detalhe.includes("uq_sinonimo")) {
      return res.status(409).json({
        erro: "Este sinónimo já existe para o ingrediente neste idioma",
      });
    }
    if (
      /uq_ingrediente_duplicado|chave_duplicado/.test(`${detalhe}${error.original?.message ?? ""}`)
    ) {
      return res.status(409).json({
        erro: "Já existe um ingrediente com este nome e estado nesta fonte (aprovado ou pendente)",
      });
    }
    if (detalhe.includes("uq_medida")) {
      return res.status(409).json({
        erro: "Esta medida já existe para o ingrediente",
      });
    }
    return res.status(409).json({ erro: "Registo duplicado" });
  }
  if (error.name === "SequelizeForeignKeyConstraintError") {
    // 1451: apagar um pai referenciado; 1452: inserir um filho com pai inexistente
    if (error.original?.errno === 1451) {
      return res.status(409).json({
        erro: "Não é possível apagar: o ingrediente está a ser usado em receitas",
      });
    }
    return res.status(400).json({
      erro: "categoria_id ou fonte_dados_id inválido",
    });
  }
  if (error.name === "SequelizeValidationError") {
    return res.status(400).json({
      erro: "Dados inválidos",
      detalhes: error.errors.map((e) => e.message),
    });
  }
  console.error(error);
  return res.status(500).json({ erro: "Erro interno do servidor" });
}

// Regras de acesso (o login e o papel já foram verificados nas rotas; aqui ficam
// as regras que dependem do ingrediente):
//  - ver: aprovados, qualquer um; pendentes/rejeitados, só o proponente e quem revê
//  - editar/apagar/sinónimos/medidas: quem revê, ou o proponente enquanto "pendente"
const ehCurador = (usuario) => usuario.podeRevisarIngredientes();
const podeVer = (usuario, ing) =>
  ing.status === "aprovado" || ehCurador(usuario) || ing.proposto_por === usuario.id;
const podeEditar = (usuario, ing) =>
  ehCurador(usuario) || (ing.proposto_por === usuario.id && ing.status === "pendente");

// Devolve o ingrediente, ou null depois de já ter respondido com o erro.
// Quem não o pode ver recebe 404 (não revela que existe).
async function carregarVisivel(req, res, opcoes) {
  const ingrediente = await Ingrediente.findByPk(req.params.id, opcoes);
  if (!ingrediente || !podeVer(req.usuario, ingrediente)) {
    res.status(404).json({ erro: "Ingrediente não encontrado" });
    return null;
  }
  return ingrediente;
}

async function carregarEditavel(req, res) {
  const ingrediente = await carregarVisivel(req, res);
  if (!ingrediente) return null;
  if (!podeEditar(req.usuario, ingrediente)) {
    res.status(403).json({
      erro: "Sem permissão: só nutricionistas, administradores ou o proponente (enquanto pendente) podem alterar este ingrediente",
    });
    return null;
  }
  return ingrediente;
}

class IngredienteController {
  // POST /ingredientes — proposta de novo ingrediente (fica sempre "pendente")
  async store(req, res) {
    try {
      const dados = extrairDados(req.body);

      if (!dados.nome_principal || dados.carbo_100g === undefined || !dados.categoria_id) {
        return res.status(400).json({
          erro: "nome_principal, carbo_100g e categoria_id são obrigatórios",
        });
      }

      // o proponente é sempre o utilizador autenticado
      const ingrediente = await Ingrediente.create({
        ...dados,
        status: "pendente",
        proposto_por: req.usuario.id,
      });

      return res.status(201).json(ingrediente);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // GET /ingredientes?q=&status=&categoria_id=&estado=&origem_angola=&page=&limit=
  async index(req, res) {
    try {
      const { q, status = "aprovado", categoria_id, estado, origem_angola } = req.query;

      if (!STATUS_INGREDIENTE.includes(status)) {
        return res.status(400).json({
          erro: `status deve ser um de: ${STATUS_INGREDIENTE.join(", ")}`,
        });
      }
      if (estado !== undefined && !ESTADOS_ALIMENTO.includes(estado)) {
        return res.status(400).json({
          erro: `estado deve ser um de: ${ESTADOS_ALIMENTO.join(", ")}`,
        });
      }

      // pendentes e rejeitados: quem não revê só vê as suas próprias propostas
      const soMeus = status !== "aprovado" && !ehCurador(req.usuario);

      // pesquisa por texto: nome principal e sinónimos (sem paginação)
      if (q) {
        let resultados = await Ingrediente.buscarPorNome(q, {
          apenasAprovados: status === "aprovado",
        });
        resultados = resultados.filter((i) => i.status === status);
        if (soMeus) resultados = resultados.filter((i) => i.proposto_por === req.usuario.id);
        if (categoria_id) resultados = resultados.filter((i) => i.categoria_id === categoria_id);
        if (estado) resultados = resultados.filter((i) => i.estado === estado);
        if (origem_angola !== undefined) {
          resultados = resultados.filter((i) => i.origem_angola === (origem_angola === "true"));
        }
        return res.json(resultados);
      }

      const where = { status };
      if (soMeus) where.proposto_por = req.usuario.id;
      if (categoria_id) where.categoria_id = categoria_id;
      if (estado) where.estado = estado;
      if (origem_angola !== undefined) where.origem_angola = origem_angola === "true";

      const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
      const limit = Math.min(
        Math.max(parseInt(req.query.limit, 10) || LIMITE_POR_PAGINA, 1),
        LIMITE_MAXIMO,
      );

      const { count, rows } = await Ingrediente.findAndCountAll({
        where,
        order: [["nome_principal", "ASC"]],
        limit,
        offset: (page - 1) * limit,
      });

      return res.json({
        total: count,
        pagina: page,
        paginas: Math.ceil(count / limit),
        dados: rows,
      });
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // GET /ingredientes/:id
  async show(req, res) {
    try {
      const ingrediente = await carregarVisivel(req, res, {
        include: [
          { model: CategoriaIngrediente, as: "categoria" },
          { model: FonteDados, as: "fonte" },
          { association: "sinonimos" },
          { association: "medidas" },
        ],
      });
      if (!ingrediente) return undefined;
      return res.json(ingrediente);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // PUT /ingredientes/:id
  async update(req, res) {
    try {
      const ingrediente = await carregarEditavel(req, res);
      if (!ingrediente) return undefined;

      await ingrediente.update(extrairDados(req.body));
      return res.json(ingrediente);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // DELETE /ingredientes/:id
  async destroy(req, res) {
    try {
      const ingrediente = await carregarEditavel(req, res);
      if (!ingrediente) return undefined;
      const imagem = ingrediente.imagem;
      await ingrediente.destroy();
      await removerFicheiro(imagem, PASTA_IMAGENS); // não deixa ficheiros órfãos
      return res.status(204).send();
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // POST /ingredientes/:id/imagem   (multipart: imagem=PNG/JPEG/WEBP até 5 MB)
  // só admin ou nutricionista (garantido na rota, antes do multer); substitui a imagem anterior, se existir
  async salvarImagem(req, res) {
    const ficheiro = req.file;
    try {
      if (!ficheiro) {
        return res.status(400).json({ erro: 'Envia a imagem no campo "imagem"' });
      }

      const ingrediente = await Ingrediente.findByPk(req.params.id);
      if (!ingrediente) {
        await descartarCaminho(ficheiro.path);
        return res.status(404).json({ erro: "Ingrediente não encontrado" });
      }

      // o tipo enviado pelo cliente pode ser falso: confirma pelo conteúdo
      if (!(await ehImagemValida(ficheiro.path))) {
        await descartarCaminho(ficheiro.path);
        return res
          .status(400)
          .json({ erro: "O ficheiro não é uma imagem válida (PNG, JPEG ou WEBP)" });
      }

      const anterior = ingrediente.imagem;
      await ingrediente.update({ imagem: ficheiro.filename });
      await removerFicheiro(anterior, PASTA_IMAGENS);

      return res.json(ingrediente);
    } catch (error) {
      await descartarCaminho(ficheiro?.path);
      return tratarErro(error, res);
    }
  }

  // DELETE /ingredientes/:id/imagem   (só admin ou nutricionista)
  async removerImagem(req, res) {
    try {
      const ingrediente = await Ingrediente.findByPk(req.params.id);
      if (!ingrediente) {
        return res.status(404).json({ erro: "Ingrediente não encontrado" });
      }

      if (!ingrediente.imagem) {
        return res.status(404).json({ erro: "O ingrediente não tem imagem" });
      }

      const anterior = ingrediente.imagem;
      await ingrediente.update({ imagem: null });
      await removerFicheiro(anterior, PASTA_IMAGENS);

      return res.status(204).send();
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // POST /ingredientes/:id/resubmeter   [corpo opcional com correções]
  // só o proponente, e só enquanto "rejeitado": volta a "pendente" para nova revisão.
  // Quem não vê o ingrediente recebe 404; quem vê mas não é o proponente, 403.
  async resubmeter(req, res) {
    try {
      const ingrediente = await carregarVisivel(req, res);
      if (!ingrediente) return undefined;
      if (ingrediente.proposto_por !== req.usuario.id) {
        return res.status(403).json({
          erro: "Só o proponente pode submeter de novo um ingrediente rejeitado",
        });
      }
      if (ingrediente.status !== "rejeitado") {
        return res.status(409).json({
          erro: "Só um ingrediente rejeitado pode ser submetido de novo",
        });
      }
      await ingrediente.resubmeter(extrairDados(req.body ?? {}));
      return res.json(ingrediente);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // POST /ingredientes/:id/aprovar   (só admin ou nutricionista; o revisor é quem faz o pedido)
  async aprovar(req, res) {
    try {
      const ingrediente = await Ingrediente.findByPk(req.params.id);
      if (!ingrediente) {
        return res.status(404).json({ erro: "Ingrediente não encontrado" });
      }

      await ingrediente.aprovar(req.usuario);
      return res.json(ingrediente);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // POST /ingredientes/:id/rejeitar   { motivo }   (só admin ou nutricionista)
  async rejeitar(req, res) {
    try {
      const ingrediente = await Ingrediente.findByPk(req.params.id);
      if (!ingrediente) {
        return res.status(404).json({ erro: "Ingrediente não encontrado" });
      }

      const { motivo } = req.body;
      if (!motivo || !String(motivo).trim()) {
        return res.status(400).json({ erro: "O motivo da rejeição é obrigatório" });
      }

      await ingrediente.rejeitar(req.usuario, motivo);
      return res.json(ingrediente);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // GET /ingredientes/:id/calcular?gramas=150
  async calcular(req, res) {
    try {
      const ingrediente = await carregarVisivel(req, res);
      if (!ingrediente) return undefined;

      const gramas = Number(req.query.gramas);
      if (!req.query.gramas || Number.isNaN(gramas) || gramas <= 0) {
        return res.status(400).json({ erro: "gramas deve ser um número maior que 0" });
      }

      return res.json({
        ingrediente: ingrediente.nome_principal,
        estado: ingrediente.estado,
        gramas,
        carbo_g: ingrediente.calcularCarbo(gramas),
        carbo_liquido_g: ingrediente.calcularCarboLiquido(gramas),
        aprovado: ingrediente.estaAprovado(),
      });
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // POST /ingredientes/:id/sinonimos   { nome, idioma }
  async adicionarSinonimo(req, res) {
    try {
      const ingrediente = await carregarEditavel(req, res);
      if (!ingrediente) return undefined;

      const { nome, idioma } = req.body;
      if (!nome) {
        return res.status(400).json({ erro: "nome é obrigatório" });
      }

      const sinonimo = await ingrediente.adicionarSinonimo(nome, idioma);
      return res.status(201).json(sinonimo);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // POST /ingredientes/:id/medidas   { descricao, gramas_equivalentes }
  async adicionarMedida(req, res) {
    try {
      const ingrediente = await carregarEditavel(req, res);
      if (!ingrediente) return undefined;

      const { descricao, gramas_equivalentes } = req.body;
      if (!descricao || gramas_equivalentes === undefined) {
        return res.status(400).json({ erro: "descricao e gramas_equivalentes são obrigatórios" });
      }

      const medida = await ingrediente.adicionarMedida(descricao, gramas_equivalentes);
      return res.status(201).json(medida);
    } catch (error) {
      return tratarErro(error, res);
    }
  }
}

export default new IngredienteController();
