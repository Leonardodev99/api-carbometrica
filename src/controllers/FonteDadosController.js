import FonteDados, { NIVEIS_CONFIANCA } from "../models/FonteDados.js";
import Usuario from "../models/Usuario.js";

const CAMPOS_PERMITIDOS = ["nome", "referencia", "ano", "nivel_confianca"];

function extrairDados(body) {
  const dados = {};
  for (const campo of CAMPOS_PERMITIDOS) {
    if (body[campo] !== undefined) dados[campo] = body[campo];
  }
  return dados;
}

function tratarErro(error, res) {
  if (error.name === "ErroImportacao") {
    return res.status(400).json({ erro: error.message });
  }
  if (error.name === "SequelizeUniqueConstraintError") {
    return res.status(409).json({ erro: "Já existe uma fonte de dados com este nome" });
  }
  if (error.name === "SequelizeForeignKeyConstraintError") {
    return res.status(409).json({
      erro: "Não é possível apagar: existem ingredientes associados a esta fonte",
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

class FonteDadosController {
  // POST /fontes-dados
  async store(req, res) {
    try {
      const dados = extrairDados(req.body);

      if (!dados.nome) {
        return res.status(400).json({ erro: "nome é obrigatório" });
      }

      const fonte = await FonteDados.create(dados);
      return res.status(201).json(fonte);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // GET /fontes-dados?nivel_confianca=alto
  async index(req, res) {
    try {
      const { nivel_confianca } = req.query;
      const where = {};

      if (nivel_confianca !== undefined) {
        if (!NIVEIS_CONFIANCA.includes(nivel_confianca)) {
          return res.status(400).json({
            erro: `nivel_confianca deve ser um de: ${NIVEIS_CONFIANCA.join(", ")}`,
          });
        }
        where.nivel_confianca = nivel_confianca;
      }

      const fontes = await FonteDados.findAll({
        where,
        order: [["nome", "ASC"]],
      });
      return res.json(fontes);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // GET /fontes-dados/:id
  async show(req, res) {
    try {
      const fonte = await FonteDados.findByPk(req.params.id);
      if (!fonte) {
        return res.status(404).json({ erro: "Fonte de dados não encontrada" });
      }
      return res.json({ ...fonte.toJSON(), confiavel: fonte.ehConfiavel() });
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // PUT /fontes-dados/:id
  async update(req, res) {
    try {
      const fonte = await FonteDados.findByPk(req.params.id);
      if (!fonte) {
        return res.status(404).json({ erro: "Fonte de dados não encontrada" });
      }

      await fonte.update(extrairDados(req.body));
      return res.json(fonte);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // POST /fontes-dados/:id/importar?simular=true   (multipart: ficheiro=CSV, usuario_id)
  async importar(req, res) {
    try {
      const fonte = await FonteDados.findByPk(req.params.id);
      if (!fonte) {
        return res.status(404).json({ erro: "Fonte de dados não encontrada" });
      }
      if (!req.file) {
        return res.status(400).json({ erro: 'Envia o ficheiro CSV no campo "ficheiro"' });
      }

      // TEMPORÁRIO (sem JWT): o utilizador vem do corpo ou da query. Só admin importa.
      // Com JWT, usar req.usuario.
      const usuarioId = req.body?.usuario_id ?? req.query?.usuario_id;
      if (!usuarioId) {
        return res.status(400).json({ erro: "usuario_id é obrigatório" });
      }
      const usuario = await Usuario.findByPk(usuarioId);
      if (!usuario) {
        return res.status(404).json({ erro: "Usuário não encontrado" });
      }
      if (usuario.papel !== "admin") {
        return res.status(403).json({ erro: "Apenas administradores podem importar dados" });
      }

      const simular = (req.query.simular ?? req.body?.simular) === "true";
      const relatorio = await fonte.importarDados(req.file, { revisor: usuario, simular });

      // nada importado e só erros: 422
      const status = relatorio.criados === 0 && relatorio.erros.length > 0 ? 422 : 200;
      return res.status(status).json(relatorio);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // DELETE /fontes-dados/:id
  async destroy(req, res) {
    try {
      const fonte = await FonteDados.findByPk(req.params.id);
      if (!fonte) {
        return res.status(404).json({ erro: "Fonte de dados não encontrada" });
      }
      await fonte.destroy();
      return res.status(204).send();
    } catch (error) {
      return tratarErro(error, res);
    }
  }
}

export default new FonteDadosController();
