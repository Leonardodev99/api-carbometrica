import { Op, fn, col, literal } from "sequelize";
import Receita from "../models/Receita.js";
import DenunciaReceita from "../models/DenunciaReceita.js";
import { notificarModeracao } from "../services/PushService.js";

// Moderação das receitas públicas (só o admin; ver as rotas). O modelo é "depois de publicar":
// a receita fica pública logo, e o admin pode ocultá-la com um motivo. A autora mantém a receita.

const ESTADOS = ["denunciadas", "publicas", "ocultadas", "revisao_pedida"];
const LIMITE_POR_PAGINA = 20;
const LIMITE_MAXIMO = 100;

const COM_AUTOR = { association: "autor", attributes: ["id", "nome", "email"] };

function tratarErro(error, res) {
  if (error.name === "SequelizeValidationError") {
    return res
      .status(400)
      .json({ erro: "Dados inválidos", detalhes: error.errors.map((e) => e.message) });
  }
  console.error(error);
  return res.status(500).json({ erro: "Erro interno do servidor" });
}

const apresentarModeracao = (r) =>
  r.ocultada_em
    ? {
        ocultada_em: r.ocultada_em,
        ocultada_por: r.ocultada_por,
        motivo: r.motivo_moderacao,
        revisao_pedida_em: r.revisao_pedida_em ?? null,
      }
    : null;

function resumo(r, abertas) {
  return {
    id: r.id,
    nome: r.nome,
    autor: r.autor ? { id: r.autor.id, nome: r.autor.nome, email: r.autor.email } : null,
    num_porcoes: r.num_porcoes,
    carbo_total_g: r.carbo_total_g,
    carbo_por_porcao_g: r.carbo_por_porcao_g,
    imagem_url: r.imagem_url,
    publica: r.publica,
    criada_em: r.criada_em,
    denuncias_abertas: abertas.get(r.id) ?? 0,
    moderacao: apresentarModeracao(r),
  };
}

// Só se modera o que é (ou foi) público: as receitas privadas de outras pessoas ficam fora do alcance do admin
const ehModeravel = (r) => Boolean(r && (r.publica || r.ocultada_em));

async function abertasPorReceita(ids) {
  if (ids.length === 0) return new Map();
  const linhas = await DenunciaReceita.findAll({
    where: { receita_id: { [Op.in]: ids }, status: "aberta" },
    attributes: ["receita_id", [fn("COUNT", col("id")), "n"]],
    group: ["receita_id"],
    raw: true,
  });
  return new Map(linhas.map((l) => [l.receita_id, Number(l.n)]));
}

class ModeracaoController {
  // GET /moderacao/receitas?estado=denunciadas|publicas|ocultadas|revisao_pedida&q=&page=&limit=
  // por omissão, as denunciadas (as que têm denúncias abertas, as mais denunciadas primeiro)
  async index(req, res) {
    try {
      const estado = req.query.estado ?? "denunciadas";
      if (!ESTADOS.includes(estado)) {
        return res.status(400).json({ erro: `estado deve ser um de: ${ESTADOS.join(", ")}` });
      }

      const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
      const limit = Math.min(
        Math.max(parseInt(req.query.limit, 10) || LIMITE_POR_PAGINA, 1),
        LIMITE_MAXIMO,
      );

      const where = {};
      if (req.query.q) {
        where.nome = {
          [Op.like]: `%${String(req.query.q)
            .trim()
            .replace(/[\\%_]/g, "\\$&")}%`,
        };
      }

      let total;
      let receitas;

      if (estado === "denunciadas") {
        // grupos por receita: as mais denunciadas primeiro; em empate, a denúncia mais recente
        const grupos = await DenunciaReceita.findAll({
          where: { status: "aberta" },
          attributes: [
            "receita_id",
            [fn("COUNT", col("id")), "n"],
            [fn("MAX", col("criada_em")), "ultima"],
          ],
          group: ["receita_id"],
          order: [
            [literal("n"), "DESC"],
            [literal("ultima"), "DESC"],
            ["receita_id", "ASC"],
          ],
          raw: true,
        });
        const ordem = grupos.map((g) => g.receita_id);
        const candidatas = ordem.length
          ? await Receita.findAll({
              where: { ...where, id: { [Op.in]: ordem }, publica: true },
              include: [COM_AUTOR],
            })
          : [];
        const porId = new Map(candidatas.map((r) => [r.id, r]));
        const ordenadas = ordem.filter((id) => porId.has(id)).map((id) => porId.get(id));
        total = ordenadas.length;
        receitas = ordenadas.slice((page - 1) * limit, page * limit);
      } else {
        if (estado === "publicas") {
          where.publica = true;
        } else {
          where.ocultada_em = { [Op.ne]: null };
          if (estado === "revisao_pedida") where.revisao_pedida_em = { [Op.ne]: null };
        }
        const ordem =
          estado === "ocultadas"
            ? [["ocultada_em", "DESC"]]
            : estado === "revisao_pedida"
              ? [["revisao_pedida_em", "ASC"]] // as mais antigas primeiro
              : [["criada_em", "DESC"]];
        const r = await Receita.findAndCountAll({
          where,
          include: [COM_AUTOR],
          order: [...ordem, ["id", "ASC"]],
          limit,
          offset: (page - 1) * limit,
        });
        total = r.count;
        receitas = r.rows;
      }

      const abertas = await abertasPorReceita(receitas.map((r) => r.id));
      return res.json({
        total,
        pagina: page,
        paginas: Math.ceil(total / limit),
        dados: receitas.map((r) => resumo(r, abertas)),
      });
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // GET /moderacao/receitas/:id   (a receita completa, o autor e as denúncias)
  async show(req, res) {
    try {
      const receita = await Receita.findByPk(req.params.id, {
        include: [
          COM_AUTOR,
          {
            association: "itens",
            include: [
              { association: "ingrediente", attributes: ["id", "nome_principal", "estado"] },
            ],
          },
        ],
      });
      if (!ehModeravel(receita)) {
        return res.status(404).json({ erro: "Receita não encontrada" });
      }

      const denuncias = await DenunciaReceita.findAll({
        where: { receita_id: receita.id },
        include: [{ association: "denunciante", attributes: ["id", "nome"] }],
        order: [
          ["criada_em", "DESC"],
          ["id", "ASC"],
        ],
      });
      const abertas = denuncias.filter((d) => d.status === "aberta").length;

      return res.json({
        ...resumo(receita, new Map([[receita.id, abertas]])),
        descricao: receita.descricao,
        modo_preparo: receita.modo_preparo,
        peso_final_g: receita.peso_final_g,
        itens: receita.itens,
        denuncias: denuncias.map((d) => ({
          id: d.id,
          motivo: d.motivo,
          status: d.status,
          resolucao: d.resolucao,
          criada_em: d.criada_em,
          resolvida_em: d.resolvida_em,
          denunciante: d.denunciante ? { id: d.denunciante.id, nome: d.denunciante.nome } : null,
        })),
      });
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // POST /moderacao/receitas/:id/ocultar   { motivo }
  // Tira a receita do público. Também serve para manter oculta uma receita com revisão pedida
  // (atualiza o motivo e limpa o pedido, para a autora poder voltar a pedir depois de corrigir).
  async ocultar(req, res) {
    try {
      const receita = await Receita.findByPk(req.params.id);
      if (!ehModeravel(receita)) {
        return res.status(404).json({ erro: "Receita não encontrada" });
      }

      await Receita.sequelize.transaction(async (transaction) => {
        await receita.ocultar(req.usuario.id, req.body?.motivo, { transaction });
        await DenunciaReceita.resolverAbertas(receita.id, "ocultada", req.usuario.id, {
          transaction,
        });
      });
      notificarModeracao({ tipo: "ocultada", receita, adminId: req.usuario.id });
      return res.json({
        id: receita.id,
        publica: receita.publica,
        moderacao: apresentarModeracao(receita),
      });
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // POST /moderacao/receitas/:id/restaurar   (uma receita ocultada volta a ser pública)
  async restaurar(req, res) {
    try {
      const receita = await Receita.findByPk(req.params.id);
      if (!ehModeravel(receita)) {
        return res.status(404).json({ erro: "Receita não encontrada" });
      }
      if (!receita.ocultada_em) {
        return res.status(409).json({ erro: "Esta receita não está ocultada" });
      }
      await receita.restaurar();
      notificarModeracao({ tipo: "restaurada", receita, adminId: req.usuario.id });
      return res.json({ id: receita.id, publica: receita.publica, moderacao: null });
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // POST /moderacao/receitas/:id/dispensar-denuncias   (as denúncias abertas não tinham razão)
  async dispensarDenuncias(req, res) {
    try {
      const receita = await Receita.findByPk(req.params.id, {
        attributes: ["id", "publica", "ocultada_em"],
      });
      if (!ehModeravel(receita)) {
        return res.status(404).json({ erro: "Receita não encontrada" });
      }
      const dispensadas = await DenunciaReceita.resolverAbertas(
        receita.id,
        "dispensada",
        req.usuario.id,
      );
      if (dispensadas === 0) {
        return res.status(409).json({ erro: "Esta receita não tem denúncias abertas" });
      }
      return res.json({ id: receita.id, denuncias_dispensadas: dispensadas });
    } catch (error) {
      return tratarErro(error, res);
    }
  }
}

export default new ModeracaoController();
