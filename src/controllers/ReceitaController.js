import { Op } from "sequelize";
import { PASTA_IMAGENS } from "../config/multerConfig.js";
import { descartarCaminho, ehImagemValida, removerFicheiro } from "../utils/arquivos.js";
import Receita from "../models/Receita.js";
import ReceitaIngrediente from "../models/ReceitaIngrediente.js";
import PerfilSaude from "../models/PerfilSaude.js";
import DenunciaReceita from "../models/DenunciaReceita.js";
import { notificarDenuncia } from "../services/PushService.js";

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
      erro: "ingrediente_id ou medida_caseira_id inválido",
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

// Receitas públicas são visíveis a todos; as privadas só ao autor.
function podeVer(receita, usuarioId) {
  return receita.publica || receita.usuario_id === usuarioId;
}

async function totais(receita) {
  await receita.reload();
  return {
    carbo_total_g: receita.carbo_total_g,
    carbo_por_porcao_g: receita.carbo_por_porcao_g,
    peso_por_porcao_g: receita.pesoPorPorcaoG(),
  };
}

// O login (auth) é exigido em todas as rotas. Nos métodos "só o autor", o middleware
// carregarReceitaDoAutor já verificou o autor e deixou a receita em req.receita.
class ReceitaController {
  // POST /receitas
  async store(req, res) {
    try {
      const dados = extrairDados(req.body);

      if (!dados.nome) {
        return res.status(400).json({ erro: "nome é obrigatório" });
      }

      // o autor é sempre o utilizador autenticado
      const receita = await Receita.create({
        ...dados,
        usuario_id: req.usuario.id,
        publica: false,
      });
      return res.status(201).json(receita);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // GET /receitas?q=&minhas=true&page=&limit=
  // devolve as receitas públicas e as do próprio; com minhas=true, só as do próprio.
  async index(req, res) {
    try {
      const { q, minhas } = req.query;
      const usuarioId = req.usuario.id;

      const where = {};
      if (minhas === "true") {
        where.usuario_id = usuarioId;
      } else {
        where[Op.or] = [{ publica: true }, { usuario_id: usuarioId }];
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

  // GET /receitas/:id   (calcula também a % da meta do utilizador autenticado)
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

      // receita privada de outra pessoa: responde como se não existisse
      if (!receita || !podeVer(receita, req.usuario.id)) {
        return res.status(404).json({ erro: "Receita não encontrada" });
      }

      const perfil = await PerfilSaude.findOne({ where: { usuario_id: req.usuario.id } });
      const percentagem = receita.calcularPercentagemDaMeta(perfil);

      return res.json({
        ...receita.toJSON(),
        peso_por_porcao_g: receita.pesoPorPorcaoG(),
        percentagem_da_meta: percentagem,
      });
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // PUT /receitas/:id   (só o autor; também aceita "publica": false para tornar privada)
  async update(req, res) {
    try {
      const receita = req.receita;

      const dados = extrairDados(req.body);
      if (req.body.publica === false) dados.publica = false;

      await receita.update(dados);
      return res.json(receita);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // DELETE /receitas/:id   (só o autor)
  async destroy(req, res) {
    try {
      const receita = req.receita;

      const imagem = receita.imagem;
      await receita.destroy();
      await removerFicheiro(imagem, PASTA_IMAGENS); // não deixa ficheiros órfãos
      return res.status(204).send();
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // POST /receitas/:id/ingredientes   (só o autor)
  // { ingrediente_id, quantidade, medida_caseira_id? }
  async adicionarIngrediente(req, res) {
    try {
      const receita = req.receita;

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

  // PUT /receitas/:id/ingredientes/:itemId   (só o autor)
  // { quantidade, medida_caseira_id? }
  async alterarIngrediente(req, res) {
    try {
      const receita = req.receita;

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

  // DELETE /receitas/:id/ingredientes/:itemId   (só o autor)
  async removerIngrediente(req, res) {
    try {
      const receita = req.receita;

      const removido = await receita.removerIngrediente(req.params.itemId);
      if (!removido) {
        return res.status(404).json({ erro: "Ingrediente não encontrado nesta receita" });
      }
      return res.json({ receita: await totais(receita) });
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // POST /receitas/:id/imagem   (multipart: imagem=PNG/JPEG/WEBP até 5 MB) — só o autor
  // substitui a imagem anterior, se existir
  async salvarImagem(req, res) {
    const ficheiro = req.file;
    try {
      if (!ficheiro) {
        return res.status(400).json({ erro: 'Envia a imagem no campo "imagem"' });
      }

      const receita = req.receita; // o autor já foi verificado na rota, antes do multer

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

  // DELETE /receitas/:id/imagem   (só o autor)
  async removerImagem(req, res) {
    try {
      const receita = req.receita;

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

  // POST /receitas/:id/publicar   (só o autor)
  async publicar(req, res) {
    try {
      const receita = req.receita;

      // uma receita ocultada pela moderação só volta a ser pública por decisão do admin
      if (receita.estaOcultada()) {
        return res.status(409).json({
          erro: "Esta receita foi ocultada pela moderação. Corrige-a e pede uma revisão",
        });
      }

      await receita.tornarPublica();
      return res.json(receita);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // POST /receitas/:id/pedir-revisao   (só a autora)
  // Depois de corrigir uma receita ocultada, a autora pede ao admin que a reveja.
  async pedirRevisao(req, res) {
    try {
      const receita = req.receita;
      if (!receita.estaOcultada()) {
        return res.status(409).json({ erro: "Esta receita não foi ocultada pela moderação" });
      }
      if (receita.revisao_pedida_em) {
        return res.status(409).json({ erro: "Já pediste a revisão desta receita" });
      }
      await receita.pedirRevisao();
      return res.json(receita);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // POST /receitas/:id/denunciar   { motivo }   (qualquer usuário, receitas públicas de outras pessoas)
  async denunciar(req, res) {
    try {
      const receita = await Receita.findByPk(req.params.id, {
        attributes: ["id", "nome", "usuario_id", "publica"],
      });
      // só se denuncia o que se pode ver: privadas (e ocultadas) respondem como se não existissem
      if (!receita || !receita.publica) {
        return res.status(404).json({ erro: "Receita não encontrada" });
      }
      if (receita.usuario_id === req.usuario.id) {
        return res.status(409).json({ erro: "Não podes denunciar a tua própria receita" });
      }

      // os admins são avisados na primeira denúncia aberta de uma receita (as seguintes entram na
      // fila mas não geram mais avisos, para não os encher de notificações)
      const abertasAntes = await DenunciaReceita.count({
        where: { receita_id: receita.id, status: "aberta" },
      });
      const { estado } = await DenunciaReceita.registar(
        receita.id,
        req.usuario.id,
        req.body?.motivo,
      );
      if (estado === "repetida") {
        return res.status(409).json({ erro: "Já denunciaste esta receita" });
      }
      if (abertasAntes === 0) notificarDenuncia({ receita });
      return res.status(estado === "criada" ? 201 : 200).json({ mensagem: "Denúncia registada" });
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // POST /receitas/:id/duplicar  -> cópia privada para o utilizador autenticado
  async duplicar(req, res) {
    try {
      const receita = await Receita.findByPk(req.params.id);
      if (!receita || !podeVer(receita, req.usuario.id)) {
        return res.status(404).json({ erro: "Receita não encontrada" });
      }

      const copia = await receita.duplicar(req.usuario);
      return res.status(201).json(copia);
    } catch (error) {
      return tratarErro(error, res);
    }
  }
}

export default new ReceitaController();
