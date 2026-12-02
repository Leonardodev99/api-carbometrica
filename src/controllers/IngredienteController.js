import Ingrediente, { ESTADOS_ALIMENTO, STATUS_INGREDIENTE } from "../models/Ingrediente.js";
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
      erro: "categoria_id, fonte_dados_id ou utilizador inválido",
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

async function carregarRevisor(revisorId, res) {
  if (!revisorId) {
    res.status(400).json({ erro: "revisor_id é obrigatório" });
    return null;
  }
  const revisor = await Usuario.findByPk(revisorId);
  if (!revisor) {
    res.status(404).json({ erro: "Revisor não encontrado" });
    return null;
  }
  if (!revisor.podeRevisarIngredientes()) {
    res.status(403).json({
      erro: "Apenas nutricionistas ou administradores podem rever ingredientes",
    });
    return null;
  }
  return revisor;
}

// A imagem de um ingrediente é partilhada por todos: só admin ou nutricionista a altera.
// TEMPORÁRIO (sem JWT): o utilizador vem do corpo ou da query. Com JWT, usar req.usuario.
// Devolve o utilizador, ou null depois de já ter respondido com o erro.
async function exigirCurador(req, res) {
  const usuarioId = req.body?.usuario_id ?? req.query?.usuario_id;
  if (!usuarioId) {
    res.status(400).json({ erro: "usuario_id é obrigatório" });
    return null;
  }
  const usuario = await Usuario.findByPk(usuarioId);
  if (!usuario) {
    res.status(404).json({ erro: "Usuário não encontrado" });
    return null;
  }
  if (!usuario.podeRevisarIngredientes()) {
    res.status(403).json({
      erro: "Apenas nutricionistas ou administradores podem alterar a imagem de um ingrediente",
    });
    return null;
  }
  return usuario;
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

      // TEMPORÁRIO (sem JWT): o proponente vem do corpo. Com JWT, usar req.usuario.id
      const ingrediente = await Ingrediente.create({
        ...dados,
        status: "pendente",
        proposto_por: req.body.proposto_por ?? null,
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

      // pesquisa por texto: nome principal e sinónimos (sem paginação)
      if (q) {
        let resultados = await Ingrediente.buscarPorNome(q, {
          apenasAprovados: status === "aprovado",
        });
        resultados = resultados.filter((i) => i.status === status);
        if (categoria_id) resultados = resultados.filter((i) => i.categoria_id === categoria_id);
        if (estado) resultados = resultados.filter((i) => i.estado === estado);
        if (origem_angola !== undefined) {
          resultados = resultados.filter((i) => i.origem_angola === (origem_angola === "true"));
        }
        return res.json(resultados);
      }

      const where = { status };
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
      const ingrediente = await Ingrediente.findByPk(req.params.id, {
        include: [
          { model: CategoriaIngrediente, as: "categoria" },
          { model: FonteDados, as: "fonte" },
          { association: "sinonimos" },
          { association: "medidas" },
        ],
      });
      if (!ingrediente) {
        return res.status(404).json({ erro: "Ingrediente não encontrado" });
      }
      return res.json(ingrediente);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // PUT /ingredientes/:id
  async update(req, res) {
    try {
      const ingrediente = await Ingrediente.findByPk(req.params.id);
      if (!ingrediente) {
        return res.status(404).json({ erro: "Ingrediente não encontrado" });
      }

      await ingrediente.update(extrairDados(req.body));
      return res.json(ingrediente);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // DELETE /ingredientes/:id
  async destroy(req, res) {
    try {
      const ingrediente = await Ingrediente.findByPk(req.params.id);
      if (!ingrediente) {
        return res.status(404).json({ erro: "Ingrediente não encontrado" });
      }
      const imagem = ingrediente.imagem;
      await ingrediente.destroy();
      await removerFicheiro(imagem, PASTA_IMAGENS); // não deixa ficheiros órfãos
      return res.status(204).send();
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // POST /ingredientes/:id/imagem   (multipart: imagem=PNG/JPEG/WEBP até 5 MB, usuario_id)
  // só admin ou nutricionista; substitui a imagem anterior, se existir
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

      const curador = await exigirCurador(req, res);
      if (!curador) {
        await descartarCaminho(ficheiro.path); // o multer já guardou o ficheiro
        return undefined;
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

  // DELETE /ingredientes/:id/imagem?usuario_id=   (só admin ou nutricionista)
  async removerImagem(req, res) {
    try {
      const ingrediente = await Ingrediente.findByPk(req.params.id);
      if (!ingrediente) {
        return res.status(404).json({ erro: "Ingrediente não encontrado" });
      }

      const curador = await exigirCurador(req, res);
      if (!curador) return undefined;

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

  // POST /ingredientes/:id/aprovar   { revisor_id }
  async aprovar(req, res) {
    try {
      const ingrediente = await Ingrediente.findByPk(req.params.id);
      if (!ingrediente) {
        return res.status(404).json({ erro: "Ingrediente não encontrado" });
      }

      // TEMPORÁRIO (sem JWT): o revisor vem do corpo. Com JWT, usar req.usuario
      const revisor = await carregarRevisor(req.body.revisor_id, res);
      if (!revisor) return undefined;

      await ingrediente.aprovar(revisor);
      return res.json(ingrediente);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // POST /ingredientes/:id/rejeitar   { revisor_id, motivo }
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

      const revisor = await carregarRevisor(req.body.revisor_id, res);
      if (!revisor) return undefined;

      await ingrediente.rejeitar(revisor, motivo);
      return res.json(ingrediente);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // GET /ingredientes/:id/calcular?gramas=150
  async calcular(req, res) {
    try {
      const ingrediente = await Ingrediente.findByPk(req.params.id);
      if (!ingrediente) {
        return res.status(404).json({ erro: "Ingrediente não encontrado" });
      }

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
      const ingrediente = await Ingrediente.findByPk(req.params.id);
      if (!ingrediente) {
        return res.status(404).json({ erro: "Ingrediente não encontrado" });
      }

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
      const ingrediente = await Ingrediente.findByPk(req.params.id);
      if (!ingrediente) {
        return res.status(404).json({ erro: "Ingrediente não encontrado" });
      }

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
