import { Op } from "sequelize";
import RegistoConsumo, { REFEICOES } from "../models/RegistoConsumo.js";
import Usuario from "../models/Usuario.js";
import PerfilSaude from "../models/PerfilSaude.js";

const LIMITE_POR_PAGINA = 20;
const LIMITE_MAXIMO = 100;

const arredondar = (n) => Math.round(n * 100) / 100;

function tratarErro(error, res) {
  if (error.name === "SequelizeForeignKeyConstraintError") {
    return res.status(400).json({ erro: "usuario_id ou receita_id inválido" });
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

// só o dono vê ou altera um registo
function exigirDono(registo, req, res) {
  const usuarioId = usuarioDoPedido(req);
  if (!usuarioId) {
    res.status(400).json({ erro: "usuario_id é obrigatório" });
    return false;
  }
  if (registo.usuario_id !== usuarioId) {
    res.status(403).json({ erro: "Este registo pertence a outro utilizador" });
    return false;
  }
  return true;
}

// "YYYY-MM-DD" válido?
function dataValida(texto) {
  return (
    typeof texto === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(texto) &&
    !Number.isNaN(new Date(`${texto}T00:00:00Z`).getTime())
  );
}

// total do dia, meta restante e percentagem da meta diária
async function resumoDoDia(usuarioId, data) {
  const { inicio, fim } = RegistoConsumo.intervaloDoDia(data);

  const registos = await RegistoConsumo.findAll({
    where: { usuario_id: usuarioId, data_hora: { [Op.gte]: inicio, [Op.lt]: fim } },
    include: [{ association: "receita", attributes: ["id", "nome"] }],
    order: [["data_hora", "ASC"]],
  });

  const totalDia = arredondar(registos.reduce((s, r) => s + r.carbo_consumido_g, 0));

  const porRefeicao = {};
  for (const r of registos) {
    porRefeicao[r.refeicao] = arredondar((porRefeicao[r.refeicao] ?? 0) + r.carbo_consumido_g);
  }

  const perfil = await PerfilSaude.findOne({ where: { usuario_id: usuarioId } });

  return {
    data: inicio.toISOString().slice(0, 10),
    total_dia_g: totalDia,
    por_refeicao_g: porRefeicao,
    meta_carbo_dia_g: perfil?.meta_carbo_dia_g ?? null,
    meta_restante_g: perfil?.meta_carbo_dia_g ? perfil.metaRestanteHoje(totalDia) : null,
    percentagem_da_meta: perfil ? perfil.percentagemDaMeta(totalDia, "dia") : null,
    registos,
  };
}

class RegistoConsumoController {
  // POST /consumos
  // { usuario_id, refeicao, receita_id?, porcoes_consumidas?, data_hora?, carbo_consumido_g? }
  // com receita_id, os carboidratos são calculados; sem receita, carbo_consumido_g é obrigatório
  async store(req, res) {
    try {
      const usuarioId = usuarioDoPedido(req);
      const { refeicao, receita_id, porcoes_consumidas, data_hora, carbo_consumido_g } = req.body;

      if (!usuarioId || !refeicao) {
        return res.status(400).json({ erro: "usuario_id e refeicao são obrigatórios" });
      }
      if (!receita_id && carbo_consumido_g === undefined) {
        return res.status(400).json({
          erro: "Indica receita_id ou, para um alimento avulso, carbo_consumido_g",
        });
      }

      const usuario = await Usuario.findByPk(usuarioId);
      if (!usuario) {
        return res.status(404).json({ erro: "Usuário não encontrado" });
      }

      const registo = await RegistoConsumo.create({
        usuario_id: usuarioId,
        refeicao,
        receita_id: receita_id ?? null,
        ...(porcoes_consumidas !== undefined && { porcoes_consumidas }),
        ...(data_hora !== undefined && { data_hora }),
        // com receita, o valor é calculado pelo model e o enviado é ignorado
        ...(!receita_id && { carbo_consumido_g }),
      });

      // feedback imediato: ultrapassou a meta da refeição / do dia?
      const perfil = await PerfilSaude.findOne({ where: { usuario_id: usuarioId } });
      const resumo = await resumoDoDia(usuarioId, registo.data_hora);

      return res.status(201).json({
        registo,
        excede_meta_refeicao: registo.excedeMeta(perfil),
        excede_meta_dia: perfil?.meta_carbo_dia_g
          ? resumo.total_dia_g > perfil.meta_carbo_dia_g
          : false,
        dia: {
          total_dia_g: resumo.total_dia_g,
          meta_restante_g: resumo.meta_restante_g,
          percentagem_da_meta: resumo.percentagem_da_meta,
        },
      });
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // GET /consumos?usuario_id=&data=YYYY-MM-DD | &de=YYYY-MM-DD&ate=YYYY-MM-DD&refeicao=&page=&limit=
  async index(req, res) {
    try {
      const usuarioId = usuarioDoPedido(req);
      if (!usuarioId) {
        return res.status(400).json({ erro: "usuario_id é obrigatório" });
      }

      const { data, de, ate, refeicao } = req.query;
      const where = { usuario_id: usuarioId };

      if (refeicao !== undefined) {
        if (!REFEICOES.includes(refeicao)) {
          return res.status(400).json({
            erro: `refeicao deve ser um de: ${REFEICOES.join(", ")}`,
          });
        }
        where.refeicao = refeicao;
      }

      for (const [nome, valor] of Object.entries({ data, de, ate })) {
        if (valor !== undefined && !dataValida(valor)) {
          return res.status(400).json({ erro: `${nome} deve ter o formato YYYY-MM-DD` });
        }
      }

      if (data) {
        const { inicio, fim } = RegistoConsumo.intervaloDoDia(data);
        where.data_hora = { [Op.gte]: inicio, [Op.lt]: fim };
      } else if (de || ate) {
        where.data_hora = {};
        if (de) where.data_hora[Op.gte] = RegistoConsumo.intervaloDoDia(de).inicio;
        if (ate) where.data_hora[Op.lt] = RegistoConsumo.intervaloDoDia(ate).fim;
      }

      const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
      const limit = Math.min(
        Math.max(parseInt(req.query.limit, 10) || LIMITE_POR_PAGINA, 1),
        LIMITE_MAXIMO,
      );

      const { count, rows } = await RegistoConsumo.findAndCountAll({
        where,
        include: [{ association: "receita", attributes: ["id", "nome"] }],
        order: [["data_hora", "DESC"]],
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

  // GET /consumos/resumo?usuario_id=&data=YYYY-MM-DD   (por omissão, hoje)
  async resumo(req, res) {
    try {
      const usuarioId = usuarioDoPedido(req);
      if (!usuarioId) {
        return res.status(400).json({ erro: "usuario_id é obrigatório" });
      }

      const { data } = req.query;
      if (data !== undefined && !dataValida(data)) {
        return res.status(400).json({ erro: "data deve ter o formato YYYY-MM-DD" });
      }

      return res.json(await resumoDoDia(usuarioId, data ?? new Date()));
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // GET /consumos/:id?usuario_id=
  async show(req, res) {
    try {
      const registo = await RegistoConsumo.findByPk(req.params.id, {
        include: [{ association: "receita", attributes: ["id", "nome"] }],
      });
      if (!registo) {
        return res.status(404).json({ erro: "Registo não encontrado" });
      }
      if (!exigirDono(registo, req, res)) return undefined;

      return res.json(registo);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // PUT /consumos/:id   { usuario_id, refeicao?, porcoes_consumidas?, data_hora?, carbo_consumido_g? }
  // carbo_consumido_g só pode ser alterado em registos sem receita
  async update(req, res) {
    try {
      const registo = await RegistoConsumo.findByPk(req.params.id);
      if (!registo) {
        return res.status(404).json({ erro: "Registo não encontrado" });
      }
      if (!exigirDono(registo, req, res)) return undefined;

      const { refeicao, porcoes_consumidas, data_hora, carbo_consumido_g } = req.body;
      await registo.update({
        ...(refeicao !== undefined && { refeicao }),
        ...(porcoes_consumidas !== undefined && { porcoes_consumidas }),
        ...(data_hora !== undefined && { data_hora }),
        ...(!registo.receita_id && carbo_consumido_g !== undefined && { carbo_consumido_g }),
      });

      return res.json(registo);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // DELETE /consumos/:id?usuario_id=
  async destroy(req, res) {
    try {
      const registo = await RegistoConsumo.findByPk(req.params.id);
      if (!registo) {
        return res.status(404).json({ erro: "Registo não encontrado" });
      }
      if (!exigirDono(registo, req, res)) return undefined;

      await registo.destroy();
      return res.status(204).send();
    } catch (error) {
      return tratarErro(error, res);
    }
  }
}

export default new RegistoConsumoController();
