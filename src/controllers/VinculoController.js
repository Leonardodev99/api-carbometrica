import { Op } from "sequelize";
import Usuario from "../models/Usuario.js";
import Vinculo from "../models/Vinculo.js";
import VinculoEvento, { TIPOS_EVENTO } from "../models/VinculoEvento.js";
import { notificarConvite, notificarVinculo } from "../services/PushService.js";

const LIMITE_POR_PAGINA = 20;
const LIMITE_MAXIMO = 100;
const ESTADOS = ["pendente", "ativo"];

const ATRIBUTOS_DO_OUTRO = ["id", "nome", "email", "papel", "foto"];

// Quem convida quem: o nutricionista convida pacientes (papel "usuario") e o usuário convida
// nutricionistas. O admin não tem vínculos.
const ALVO_POR_PAPEL = {
  nutricionista: { papel: "usuario", nome: "paciente" },
  usuario: { papel: "nutricionista", nome: "nutricionista" },
};

// O que a app recebe de cada vínculo, do ponto de vista de quem pergunta
function apresentar(vinculo, meuId, outro) {
  return {
    id: vinculo.id,
    status: vinculo.status,
    enviado_por_mim: vinculo.convidado_por === meuId,
    pode_aceitar: vinculo.podeAceitar(meuId),
    criado_em: vinculo.criado_em,
    aceito_em: vinculo.aceito_em ?? null,
    outro: {
      id: outro.id,
      nome: outro.nome,
      email: outro.email,
      papel: outro.papel,
      foto_url: outro.foto_url,
    },
  };
}

// O que a app recebe de cada acontecimento do histórico
function apresentarEvento(evento, meuId) {
  const outro = evento.nutricionista_id === meuId ? evento.paciente : evento.nutricionista;
  return {
    id: evento.id,
    vinculo_id: evento.vinculo_id,
    tipo: evento.tipo,
    feito_por_mim: evento.ator_id === meuId,
    criado_em: evento.criado_em,
    outro: {
      id: outro.id,
      nome: outro.nome,
      email: outro.email,
      papel: outro.papel,
      foto_url: outro.foto_url,
    },
  };
}

// Escreve o acontecimento no histórico (dentro da mesma transação da mudança)
const registarEvento = (vinculo, tipo, atorId, transaction) =>
  VinculoEvento.create(
    {
      vinculo_id: vinculo.id,
      nutricionista_id: vinculo.nutricionista_id,
      paciente_id: vinculo.paciente_id,
      tipo,
      ator_id: atorId,
    },
    { transaction },
  );

function tratarErro(error, res) {
  if (error.name === "SequelizeUniqueConstraintError") {
    return res.status(409).json({ erro: "Já existe um vínculo ou convite com esta pessoa" });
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

class VinculoController {
  // POST /vinculos   { email }
  // Convida a outra pessoa. Se ela já tinha convidado quem convida, o vínculo fica ativo logo
  // (os dois quiseram: é um consentimento mútuo).
  async store(req, res) {
    try {
      const alvo = ALVO_POR_PAPEL[req.usuario.papel];
      if (!alvo) {
        return res.status(403).json({ erro: "Os administradores não têm vínculos" });
      }

      const { email } = req.body;
      if (!email || typeof email !== "string") {
        return res.status(400).json({ erro: "email é obrigatório" });
      }

      const outro = await Usuario.findOne({
        where: {
          email: email.trim().toLowerCase(),
          papel: alvo.papel,
          email_confirmado_em: { [Op.ne]: null },
        },
        attributes: ATRIBUTOS_DO_OUTRO,
      });
      // mesma resposta para "não existe" e "existe mas não é um(a) {nutricionista|paciente}"
      if (!outro) {
        return res.status(404).json({ erro: `Não encontrámos um ${alvo.nome} com esse email` });
      }

      const ehNutricionista = req.usuario.papel === "nutricionista";
      const nutricionista_id = ehNutricionista ? req.usuario.id : outro.id;
      const paciente_id = ehNutricionista ? outro.id : req.usuario.id;

      const existente = await Vinculo.findOne({ where: { nutricionista_id, paciente_id } });
      if (existente) {
        if (existente.status === "ativo") {
          return res.status(409).json({ erro: "Já estão vinculados" });
        }
        if (existente.convidado_por === req.usuario.id) {
          return res.status(409).json({ erro: "Já enviaste um convite a esta pessoa" });
        }
        // a outra pessoa já tinha convidado: aceitar
        await Vinculo.sequelize.transaction(async (transaction) => {
          await existente.update({ status: "ativo", aceito_em: new Date() }, { transaction });
          await registarEvento(existente, "aceite", req.usuario.id, transaction);
        });
        // quem tinha convidado primeiro fica a saber que o convite foi aceite
        notificarVinculo({
          tipo: "aceite",
          vinculoId: existente.id,
          destinatarioId: outro.id,
          ator: req.usuario,
        });
        return res.status(200).json(apresentar(existente, req.usuario.id, outro));
      }

      const vinculo = await Vinculo.sequelize.transaction(async (transaction) => {
        const novo = await Vinculo.create(
          { nutricionista_id, paciente_id, convidado_por: req.usuario.id },
          { transaction },
        );
        await registarEvento(novo, "convite", req.usuario.id, transaction);
        return novo;
      });

      // avisa a outra pessoa; não espera pelo envio (uma falha do push não estraga o convite)
      notificarConvite({
        convite: vinculo,
        destinatarioId: outro.id,
        remetente: req.usuario,
        papelDoRemetente: req.usuario.papel,
      });
      return res.status(201).json(apresentar(vinculo, req.usuario.id, outro));
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // GET /vinculos?status=pendente|ativo&page=&limit=   (só os meus)
  async index(req, res) {
    try {
      const meuId = req.usuario.id;
      const { status } = req.query;
      if (status !== undefined && !ESTADOS.includes(status)) {
        return res.status(400).json({ erro: `status deve ser um de: ${ESTADOS.join(", ")}` });
      }

      const where = { [Op.or]: [{ nutricionista_id: meuId }, { paciente_id: meuId }] };
      if (status) where.status = status;

      const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
      const limit = Math.min(
        Math.max(parseInt(req.query.limit, 10) || LIMITE_POR_PAGINA, 1),
        LIMITE_MAXIMO,
      );

      const { count, rows } = await Vinculo.findAndCountAll({
        where,
        include: [
          { association: "nutricionista", attributes: ATRIBUTOS_DO_OUTRO },
          { association: "paciente", attributes: ATRIBUTOS_DO_OUTRO },
        ],
        order: [
          ["criado_em", "DESC"],
          ["id", "ASC"],
        ],
        limit,
        offset: (page - 1) * limit,
      });

      return res.json({
        total: count,
        pagina: page,
        paginas: Math.ceil(count / limit),
        dados: rows.map((v) =>
          apresentar(v, meuId, v.nutricionista_id === meuId ? v.paciente : v.nutricionista),
        ),
      });
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // GET /vinculos/historico?tipo=&page=&limit=   (só os meus; mais recentes primeiro)
  async historico(req, res) {
    try {
      const meuId = req.usuario.id;
      const { tipo } = req.query;
      if (tipo !== undefined && !TIPOS_EVENTO.includes(tipo)) {
        return res.status(400).json({ erro: `tipo deve ser um de: ${TIPOS_EVENTO.join(", ")}` });
      }

      const where = { [Op.or]: [{ nutricionista_id: meuId }, { paciente_id: meuId }] };
      if (tipo) where.tipo = tipo;

      const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
      const limit = Math.min(
        Math.max(parseInt(req.query.limit, 10) || LIMITE_POR_PAGINA, 1),
        LIMITE_MAXIMO,
      );

      const { count, rows } = await VinculoEvento.findAndCountAll({
        where,
        include: [
          { association: "nutricionista", attributes: ATRIBUTOS_DO_OUTRO },
          { association: "paciente", attributes: ATRIBUTOS_DO_OUTRO },
        ],
        order: [
          ["criado_em", "DESC"],
          ["id", "ASC"],
        ],
        limit,
        offset: (page - 1) * limit,
      });

      return res.json({
        total: count,
        pagina: page,
        paginas: Math.ceil(count / limit),
        dados: rows.map((e) => apresentarEvento(e, meuId)),
      });
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // POST /vinculos/:id/aceitar   (só quem recebeu o convite)
  async aceitar(req, res) {
    try {
      const vinculo = await Vinculo.findByPk(req.params.id, {
        include: [
          { association: "nutricionista", attributes: ATRIBUTOS_DO_OUTRO },
          { association: "paciente", attributes: ATRIBUTOS_DO_OUTRO },
        ],
      });
      // vínculos de outras pessoas respondem 404, como os outros recursos privados
      if (!vinculo || !vinculo.envolve(req.usuario.id)) {
        return res.status(404).json({ erro: "Vínculo não encontrado" });
      }
      if (vinculo.status === "ativo") {
        return res.status(409).json({ erro: "O vínculo já está ativo" });
      }
      if (!vinculo.podeAceitar(req.usuario.id)) {
        return res.status(403).json({ erro: "Só quem recebeu o convite o pode aceitar" });
      }

      await Vinculo.sequelize.transaction(async (transaction) => {
        await vinculo.update({ status: "ativo", aceito_em: new Date() }, { transaction });
        await registarEvento(vinculo, "aceite", req.usuario.id, transaction);
      });
      const outro =
        vinculo.nutricionista_id === req.usuario.id ? vinculo.paciente : vinculo.nutricionista;
      notificarVinculo({
        tipo: "aceite",
        vinculoId: vinculo.id,
        destinatarioId: vinculo.convidado_por,
        ator: req.usuario,
      });
      return res.json(apresentar(vinculo, req.usuario.id, outro));
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // DELETE /vinculos/:id   recusar, cancelar ou terminar (qualquer um dos dois lados)
  async destroy(req, res) {
    try {
      const vinculo = await Vinculo.findByPk(req.params.id);
      if (!vinculo || !vinculo.envolve(req.usuario.id)) {
        return res.status(404).json({ erro: "Vínculo não encontrado" });
      }
      // o que aconteceu, para o histórico: terminar um ativo, ou recusar/cancelar um pendente
      let tipo = "terminado";
      if (vinculo.status === "pendente") {
        tipo = vinculo.convidado_por === req.usuario.id ? "cancelado" : "recusado";
      }
      await Vinculo.sequelize.transaction(async (transaction) => {
        await registarEvento(vinculo, tipo, req.usuario.id, transaction);
        await vinculo.destroy({ transaction });
      });
      // recusado: avisa quem convidou; terminado: avisa a outra parte; cancelado: ninguém
      const outraParte =
        vinculo.nutricionista_id === req.usuario.id
          ? vinculo.paciente_id
          : vinculo.nutricionista_id;
      notificarVinculo({
        tipo,
        vinculoId: vinculo.id,
        destinatarioId: outraParte,
        ator: req.usuario,
      });
      return res.status(204).send();
    } catch (error) {
      return tratarErro(error, res);
    }
  }
}

export default new VinculoController();
