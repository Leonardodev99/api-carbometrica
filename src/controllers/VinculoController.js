import { Op } from "sequelize";
import Usuario from "../models/Usuario.js";
import Vinculo from "../models/Vinculo.js";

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
        where: { email: email.trim().toLowerCase(), papel: alvo.papel },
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
        await existente.update({ status: "ativo", aceito_em: new Date() });
        return res.status(200).json(apresentar(existente, req.usuario.id, outro));
      }

      const vinculo = await Vinculo.create({
        nutricionista_id,
        paciente_id,
        convidado_por: req.usuario.id,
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

      await vinculo.update({ status: "ativo", aceito_em: new Date() });
      const outro =
        vinculo.nutricionista_id === req.usuario.id ? vinculo.paciente : vinculo.nutricionista;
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
      await vinculo.destroy();
      return res.status(204).send();
    } catch (error) {
      return tratarErro(error, res);
    }
  }
}

export default new VinculoController();
