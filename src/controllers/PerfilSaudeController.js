import Usuario from "../models/Usuario.js";
import PerfilSaude from "../models/PerfilSaude.js";

// campos que o cliente pode enviar (usuario_id, id e definido_por nunca vêm do corpo:
// o definido_por é calculado pelo servidor, ver origemDasMetas)
const CAMPOS_PERMITIDOS = ["tipo_diabetes", "meta_carbo_dia_g", "meta_carbo_refeicao_g", "peso_kg"];

const CAMPOS_METAS = ["meta_carbo_dia_g", "meta_carbo_refeicao_g"];

// "" e undefined contam como "sem valor"; números e strings numéricas comparam-se como números
const normalizar = (valor) =>
  valor === undefined || valor === null || valor === "" ? null : Number(valor);

function extrairDados(body) {
  const dados = {};
  for (const campo of CAMPOS_PERMITIDOS) {
    if (body[campo] !== undefined) dados[campo] = body[campo];
  }
  return dados;
}

// Alguma das metas vai mesmo mudar com este pedido? (reenviar os mesmos valores não conta)
function metasMudam(dados, perfil) {
  return CAMPOS_METAS.some(
    (campo) => campo in dados && normalizar(dados[campo]) !== normalizar(perfil?.[campo]),
  );
}

// Quem definiu as metas, decidido pelo servidor (o cliente não escolhe):
//  - "medico": nutricionista ou admin a definir as metas de OUTRA pessoa
//  - "proprio": o utilizador a definir as suas próprias metas (qualquer que seja o seu papel)
function origemDasMetas(requisitante, usuarioId) {
  const ehOutraPessoa = requisitante.id !== usuarioId;
  return ehOutraPessoa && requisitante.podeRevisarIngredientes() ? "medico" : "proprio";
}

function tratarErro(error, res) {
  if (error.name === "SequelizeUniqueConstraintError") {
    return res.status(409).json({ erro: "Este usuário já tem um perfil de saúde" });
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

class PerfilSaudeController {
  // GET /usuarios/:usuarioId/perfil
  async show(req, res) {
    try {
      const perfil = await PerfilSaude.findOne({
        where: { usuario_id: req.params.usuarioId },
      });

      if (!perfil) {
        const usuario = await Usuario.findByPk(req.params.usuarioId);
        if (!usuario) {
          return res.status(404).json({ erro: "Usuário não encontrado" });
        }
        return res.status(404).json({ erro: "Perfil de saúde ainda não criado" });
      }

      return res.json({ ...perfil.toJSON(), metas_definidas: perfil.metasDefinidas() });
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // PUT /usuarios/:usuarioId/perfil — cria se não existir, senão atualiza
  async upsert(req, res) {
    try {
      const { usuarioId } = req.params;

      const usuario = await Usuario.findByPk(usuarioId);
      if (!usuario) {
        return res.status(404).json({ erro: "Usuário não encontrado" });
      }

      const dados = extrairDados(req.body);
      let perfil = await PerfilSaude.findOne({ where: { usuario_id: usuarioId } });

      // definido_por só muda quando as metas mudam, e conforme quem faz o pedido:
      // se o paciente só atualiza o peso, as metas do médico continuam a ser do médico
      if (metasMudam(dados, perfil)) {
        dados.definido_por = origemDasMetas(req.usuario, usuarioId);
      }

      let criado = false;
      if (perfil) {
        await perfil.update(dados);
      } else {
        perfil = await PerfilSaude.create({ ...dados, usuario_id: usuarioId });
        criado = true;
      }

      return res
        .status(criado ? 201 : 200)
        .json({ ...perfil.toJSON(), metas_definidas: perfil.metasDefinidas() });
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // GET /usuarios/:usuarioId/perfil/progresso?consumido_g=120&refeicao_g=45
  async progresso(req, res) {
    try {
      const perfil = await PerfilSaude.findOne({
        where: { usuario_id: req.params.usuarioId },
      });
      if (!perfil) {
        return res.status(404).json({ erro: "Perfil de saúde ainda não criado" });
      }
      if (!perfil.metasDefinidas()) {
        return res.status(400).json({ erro: "As metas ainda não foram definidas" });
      }

      const consumido = Number(req.query.consumido_g ?? 0);
      const refeicao = Number(req.query.refeicao_g ?? 0);
      if (Number.isNaN(consumido) || Number.isNaN(refeicao) || consumido < 0 || refeicao < 0) {
        return res.status(400).json({ erro: "Valores de consumo inválidos" });
      }

      return res.json({
        meta_carbo_dia_g: perfil.meta_carbo_dia_g,
        meta_carbo_refeicao_g: perfil.meta_carbo_refeicao_g,
        meta_restante_hoje_g: perfil.metaRestanteHoje(consumido),
        percentagem_do_dia: perfil.percentagemDaMeta(consumido, "dia"),
        percentagem_da_refeicao: perfil.percentagemDaMeta(refeicao, "refeicao"),
      });
    } catch (error) {
      return tratarErro(error, res);
    }
  }
}

export default new PerfilSaudeController();
