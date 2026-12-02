import { Op } from "sequelize";
import { PASTA_IMAGENS } from "../config/multerConfig.js";
import { descartarCaminho, ehImagemValida, removerFicheiro } from "../utils/arquivos.js";
import Receita from "../models/Receita.js";
import ReceitaIngrediente from "../models/ReceitaIngrediente.js";
import Usuario from "../models/Usuario.js";
import PerfilSaude from "../models/PerfilSaude.js";

// o cliente nunca envia totais calculados, nem "publica" (usa /publicar)
const CAMPOS_PERMITIDOS = ["nome", "descricao", "modo_preparo", "num_porcoes", "peso_final_g"];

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
  if (error.name === "SequelizeForeignKeyConstraintError") {
    // 1451: apagar um pai referenciado; 1452: inserir um filho com pai inexistente
    if (error.original?.errno === 1451) {
      return res.status(409).json({
        erro: "Não é possível apagar: a receita está a ser usada noutros registos",
      });
    }
    return res.status(400).json({
      erro: "usuario_id, ingrediente_id ou medida_caseira_id inválido",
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

// TEMPORÁRIO (sem JWT): o utilizador vem do corpo ou da query.
// Com JWT, trocar por req.usuario.id.
function usuarioDoPedido(req) {
  return req.body?.usuario_id ?? req.query?.usuario_id ?? null;
}

// Só o dono pode alterar a receita. Devolve true se pode continuar.
function exigirDono(receita, req, res) {
  const usuarioId = usuarioDoPedido(req);
  if (!usuarioId) {
    res.status(400).json({ erro: "usuario_id é obrigatório" });
    return false;
  }
  if (receita.usuario_id !== usuarioId) {
    res.status(403).json({ erro: "Só o autor da receita pode alterá-la" });
    return false;
  }
  return true;
}

// Receitas públicas são visíveis a todos; as privadas só ao autor.
function podeVer(receita, usuarioId) {
  return receita.publica || (usuarioId && receita.usuario_id === usuarioId);
}

async function totais(receita) {
  await receita.reload();
  return {
    carbo_total_g: receita.carbo_total_g,
    carbo_por_porcao_g: receita.carbo_por_porcao_g,
    peso_por_porcao_g: receita.pesoPorPorcaoG(),
  };
}

class ReceitaController {
  // POST /receitas
  async store(req, res) {
    try {
      const dados = extrairDados(req.body);
      const usuarioId = usuarioDoPedido(req);

      if (!usuarioId || !dados.nome) {
        return res.status(400).json({ erro: "usuario_id e nome são obrigatórios" });
      }

      const receita = await Receita.create({
        ...dados,
        usuario_id: usuarioId,
        publica: false,
      });
      return res.status(201).json(receita);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // GET /receitas?q=&usuario_id=&page=&limit=
  // sem usuario_id: só receitas públicas. Com usuario_id: as públicas e as dele.
  async index(req, res) {
    try {
      const { q } = req.query;
      const usuarioId = usuarioDoPedido(req);

      const where = {};
      if (usuarioId) {
        where[Op.or] = [{ publica: true }, { usuario_id: usuarioId }];
      } else {
        where.publica = true;
      }
      if (q) {
        const padrao = `%${String(q)
          .trim()
          .replace(/[\\%_]/g, "\\$&")}%`;
        where.nome = { [Op.like]: padrao };
      }

      const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
      const limit = Math.min(
        Math.max(parseInt(req.query.limit, 10) || LIMITE_POR_PAGINA, 1),
        LIMITE_MAXIMO,
      );

      const { count, rows } = await Receita.findAndCountAll({
        where,
        order: [["criada_em", "DESC"]],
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

  // GET /receitas/:id?usuario_id=   (com usuario_id calcula também a % da meta)
  async show(req, res) {
    try {
      const receita = await Receita.findByPk(req.params.id, {
        include: [
          { association: "autor", attributes: ["id", "nome"] },
          {
            association: "itens",
            include: [
              { association: "ingrediente", attributes: ["id", "nome_principal", "estado"] },
              { association: "medida", attributes: ["id", "descricao", "gramas_equivalentes"] },
            ],
          },
        ],
      });
      if (!receita) {
        return res.status(404).json({ erro: "Receita não encontrada" });
      }

      const usuarioId = usuarioDoPedido(req);
      if (!podeVer(receita, usuarioId)) {
        return res.status(403).json({ erro: "Esta receita é privada" });
      }

      let percentagem = null;
      if (usuarioId) {
        const perfil = await PerfilSaude.findOne({ where: { usuario_id: usuarioId } });
        percentagem = receita.calcularPercentagemDaMeta(perfil);
      }

      return res.json({
        ...receita.toJSON(),
        peso_por_porcao_g: receita.pesoPorPorcaoG(),
        percentagem_da_meta: percentagem,
      });
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // PUT /receitas/:id   (também aceita "publica": false para tornar privada)
  async update(req, res) {
    try {
      const receita = await Receita.findByPk(req.params.id);
      if (!receita) {
        return res.status(404).json({ erro: "Receita não encontrada" });
      }
      if (!exigirDono(receita, req, res)) return undefined;

      const dados = extrairDados(req.body);
      if (req.body.publica === false) dados.publica = false;

      await receita.update(dados);
      return res.json(receita);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // DELETE /receitas/:id?usuario_id=
  async destroy(req, res) {
    try {
      const receita = await Receita.findByPk(req.params.id);
      if (!receita) {
        return res.status(404).json({ erro: "Receita não encontrada" });
      }
      if (!exigirDono(receita, req, res)) return undefined;

      const imagem = receita.imagem;
      await receita.destroy();
      await removerFicheiro(imagem, PASTA_IMAGENS); // não deixa ficheiros órfãos
      return res.status(204).send();
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // POST /receitas/:id/ingredientes
  // { usuario_id, ingrediente_id, quantidade, medida_caseira_id? }
  async adicionarIngrediente(req, res) {
    try {
      const receita = await Receita.findByPk(req.params.id);
      if (!receita) {
        return res.status(404).json({ erro: "Receita não encontrada" });
      }
      if (!exigirDono(receita, req, res)) return undefined;

      const { ingrediente_id, quantidade, medida_caseira_id } = req.body;
      if (!ingrediente_id || quantidade === undefined) {
        return res.status(400).json({ erro: "ingrediente_id e quantidade são obrigatórios" });
      }

      const item = await receita.adicionarIngrediente(
        ingrediente_id,
        quantidade,
        medida_caseira_id ?? null,
      );
      return res.status(201).json({ item, receita: await totais(receita) });
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // PUT /receitas/:id/ingredientes/:itemId
  // { usuario_id, quantidade, medida_caseira_id? }
  async alterarIngrediente(req, res) {
    try {
      const receita = await Receita.findByPk(req.params.id);
      if (!receita) {
        return res.status(404).json({ erro: "Receita não encontrada" });
      }
      if (!exigirDono(receita, req, res)) return undefined;

      const item = await ReceitaIngrediente.findOne({
        where: { id: req.params.itemId, receita_id: receita.id },
      });
      if (!item) {
        return res.status(404).json({ erro: "Ingrediente não encontrado nesta receita" });
      }

      const { quantidade, medida_caseira_id } = req.body;
      if (quantidade === undefined) {
        return res.status(400).json({ erro: "quantidade é obrigatória" });
      }

      // se medida_caseira_id não vier, mantém a atual; null passa a gramas
      const medida = medida_caseira_id !== undefined ? medida_caseira_id : item.medida_caseira_id;

      await item.alterarQuantidade(quantidade, medida);
      return res.json({ item, receita: await totais(receita) });
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // DELETE /receitas/:id/ingredientes/:itemId?usuario_id=
  async removerIngrediente(req, res) {
    try {
      const receita = await Receita.findByPk(req.params.id);
      if (!receita) {
        return res.status(404).json({ erro: "Receita não encontrada" });
      }
      if (!exigirDono(receita, req, res)) return undefined;

      const removido = await receita.removerIngrediente(req.params.itemId);
      if (!removido) {
        return res.status(404).json({ erro: "Ingrediente não encontrado nesta receita" });
      }
      return res.json({ receita: await totais(receita) });
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // POST /receitas/:id/imagem   (multipart: imagem=PNG/JPEG/WEBP até 5 MB, usuario_id)
  // substitui a imagem anterior, se existir
  async salvarImagem(req, res) {
    const ficheiro = req.file;
    try {
      if (!ficheiro) {
        return res.status(400).json({ erro: 'Envia a imagem no campo "imagem"' });
      }

      const receita = await Receita.findByPk(req.params.id);
      if (!receita) {
        await descartarCaminho(ficheiro.path);
        return res.status(404).json({ erro: "Receita não encontrada" });
      }
      if (!exigirDono(receita, req, res)) {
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

      const anterior = receita.imagem;
      await receita.update({ imagem: ficheiro.filename });
      await removerFicheiro(anterior, PASTA_IMAGENS);

      return res.json(receita);
    } catch (error) {
      await descartarCaminho(ficheiro?.path);
      return tratarErro(error, res);
    }
  }

  // DELETE /receitas/:id/imagem?usuario_id=
  async removerImagem(req, res) {
    try {
      const receita = await Receita.findByPk(req.params.id);
      if (!receita) {
        return res.status(404).json({ erro: "Receita não encontrada" });
      }
      if (!exigirDono(receita, req, res)) return undefined;

      if (!receita.imagem) {
        return res.status(404).json({ erro: "A receita não tem imagem" });
      }

      const anterior = receita.imagem;
      await receita.update({ imagem: null });
      await removerFicheiro(anterior, PASTA_IMAGENS);

      return res.status(204).send();
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // POST /receitas/:id/publicar   { usuario_id }
  async publicar(req, res) {
    try {
      const receita = await Receita.findByPk(req.params.id);
      if (!receita) {
        return res.status(404).json({ erro: "Receita não encontrada" });
      }
      if (!exigirDono(receita, req, res)) return undefined;

      await receita.tornarPublica();
      return res.json(receita);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // POST /receitas/:id/duplicar   { usuario_id }  -> cópia privada para esse utilizador
  async duplicar(req, res) {
    try {
      const receita = await Receita.findByPk(req.params.id);
      if (!receita) {
        return res.status(404).json({ erro: "Receita não encontrada" });
      }

      const usuarioId = usuarioDoPedido(req);
      if (!usuarioId) {
        return res.status(400).json({ erro: "usuario_id é obrigatório" });
      }
      const usuario = await Usuario.findByPk(usuarioId);
      if (!usuario) {
        return res.status(404).json({ erro: "Usuário não encontrado" });
      }
      if (!podeVer(receita, usuarioId)) {
        return res.status(403).json({ erro: "Esta receita é privada" });
      }

      const copia = await receita.duplicar(usuario);
      return res.status(201).json(copia);
    } catch (error) {
      return tratarErro(error, res);
    }
  }
}

export default new ReceitaController();
