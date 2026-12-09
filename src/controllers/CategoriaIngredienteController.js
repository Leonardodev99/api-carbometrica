import CategoriaIngrediente from "../models/CategoriaIngrediente.js";
import { lerPaginacao, respostaPaginada } from "../utils/paginacao.js";

function tratarErro(error, res) {
  if (error.name === "SequelizeUniqueConstraintError") {
    return res.status(409).json({ erro: "Já existe uma categoria com este nome" });
  }
  if (error.name === "SequelizeForeignKeyConstraintError") {
    return res.status(409).json({
      erro: "Não é possível apagar: existem ingredientes associados a esta categoria",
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

class CategoriaIngredienteController {
  // POST /categorias
  async store(req, res) {
    try {
      const { nome } = req.body;

      if (!nome) {
        return res.status(400).json({ erro: "nome é obrigatório" });
      }

      const categoria = await CategoriaIngrediente.create({ nome });
      return res.status(201).json(categoria);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // GET /categorias?page=&limit=   → { total, pagina, paginas, dados } (50 por página, máximo 100)
  async index(req, res) {
    try {
      const paginacao = lerPaginacao(req.query, { padrao: 50, maximo: 100 });
      const resultado = await CategoriaIngrediente.findAndCountAll({
        order: [["nome", "ASC"]],
        limit: paginacao.limit,
        offset: paginacao.offset,
      });
      return res.json(respostaPaginada(resultado, paginacao));
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // GET /categorias/:id
  async show(req, res) {
    try {
      const categoria = await CategoriaIngrediente.findByPk(req.params.id);
      if (!categoria) {
        return res.status(404).json({ erro: "Categoria não encontrada" });
      }
      return res.json(categoria);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // GET /categorias/:id/ingredientes?page=&limit=   (só aprovados)
  //   → { total, pagina, paginas, dados } (20 por página, máximo 100, como /ingredientes)
  async ingredientes(req, res) {
    try {
      const categoria = await CategoriaIngrediente.findByPk(req.params.id);
      if (!categoria) {
        return res.status(404).json({ erro: "Categoria não encontrada" });
      }
      const paginacao = lerPaginacao(req.query, { padrao: 20, maximo: 100 });
      const [count, rows] = await Promise.all([
        categoria.contarIngredientes(),
        categoria.listarIngredientes({ limit: paginacao.limit, offset: paginacao.offset }),
      ]);
      return res.json(respostaPaginada({ count, rows }, paginacao));
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // PUT /categorias/:id
  async update(req, res) {
    try {
      const categoria = await CategoriaIngrediente.findByPk(req.params.id);
      if (!categoria) {
        return res.status(404).json({ erro: "Categoria não encontrada" });
      }

      const { nome } = req.body;
      if (nome === undefined) {
        return res.status(400).json({ erro: "nome é obrigatório" });
      }

      await categoria.update({ nome });
      return res.json(categoria);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // DELETE /categorias/:id
  async destroy(req, res) {
    try {
      const categoria = await CategoriaIngrediente.findByPk(req.params.id);
      if (!categoria) {
        return res.status(404).json({ erro: "Categoria não encontrada" });
      }
      await categoria.destroy();
      return res.status(204).send();
    } catch (error) {
      return tratarErro(error, res);
    }
  }
}

export default new CategoriaIngredienteController();
