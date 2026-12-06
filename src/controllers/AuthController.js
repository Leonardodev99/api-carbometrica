import { gerarToken } from "../utils/token.js";
import bcrypt from "bcryptjs";
import Usuario from "../models/Usuario.js";
import Sessao from "../models/Sessao.js";
import Dispositivo from "../models/Dispositivo.js";
import { iniciarSessao } from "../services/SessaoService.js";
import RedefinicaoSenha, { VALIDADE_MINUTOS } from "../models/RedefinicaoSenha.js";
import { enviarCodigoRedefinicao } from "../services/EmailService.js";

const SENHA_MIN = 8;
const SENHA_MAX = 72; // limite do bcrypt
const SALT_ROUNDS = 10;

const MENSAGEM_PEDIDO = "Se o email estiver registado, enviámos um código de 6 dígitos para ele.";
const ERRO_CODIGO = "Código inválido ou expirado. Se precisares, pede um novo código.";

const normalizarEmail = (email) => String(email).trim().toLowerCase();

// hash falso: gasta o mesmo tempo quando o email não existe,
// para não revelar (pelo tempo de resposta) quais emails estão registados
const HASH_FALSO = bcrypt.hashSync("senha-inexistente", 10);

class AuthController {
  // POST /auth/login   { email, senha }
  async login(req, res) {
    try {
      const { email, senha } = req.body;

      if (!email || !senha || typeof senha !== "string") {
        return res.status(400).json({ erro: "email e senha são obrigatórios" });
      }

      const usuario = await Usuario.findOne({
        where: { email: String(email).trim().toLowerCase() },
      });

      const senhaCorreta = usuario
        ? await usuario.checkPassword(senha)
        : await bcrypt.compare(senha, HASH_FALSO).then(() => false);

      // mesma resposta para email desconhecido e senha errada
      if (!usuario || !senhaCorreta) {
        return res.status(401).json({ erro: "Email ou senha inválidos" });
      }

      return res.json({ ...(await iniciarSessao(usuario, req)), usuario });
    } catch (error) {
      console.error(error);
      return res.status(500).json({ erro: "Erro interno do servidor" });
    }
  }

  // POST /auth/esqueci-senha   { email }   (público)
  // responde sempre o mesmo, exista o email ou não, para não revelar quem tem conta
  async esqueciSenha(req, res) {
    try {
      const { email } = req.body;
      if (!email || typeof email !== "string") {
        return res.status(400).json({ erro: "email é obrigatório" });
      }

      const usuario = await Usuario.findOne({ where: { email: normalizarEmail(email) } });

      if (usuario) {
        const codigo = await RedefinicaoSenha.emitir(usuario); // null se pedido há menos de 1 min
        if (codigo) {
          // não espera pelo SMTP: a resposta tem o mesmo tempo com ou sem conta
          enviarCodigoRedefinicao({ para: usuario.email, nome: usuario.nome, codigo }).catch(
            (erro) => console.error("Falha ao enviar o email de redefinição:", erro.message),
          );
        }
      } else {
        await bcrypt.hash("tempo-equivalente", SALT_ROUNDS); // gasta tempo parecido
      }

      return res.json({ mensagem: MENSAGEM_PEDIDO, validade_minutos: VALIDADE_MINUTOS });
    } catch (error) {
      console.error(error);
      return res.status(500).json({ erro: "Erro interno do servidor" });
    }
  }

  // POST /auth/redefinir-senha   { email, codigo, nova_senha }   (público)
  async redefinirSenha(req, res) {
    try {
      const { email, codigo, nova_senha } = req.body;

      if (!email || !codigo || !nova_senha) {
        return res.status(400).json({ erro: "email, codigo e nova_senha são obrigatórios" });
      }
      // valida a senha ANTES de gastar uma tentativa do código
      if (
        typeof nova_senha !== "string" ||
        nova_senha.length < SENHA_MIN ||
        nova_senha.length > SENHA_MAX
      ) {
        return res.status(400).json({
          erro: `A nova senha deve ter entre ${SENHA_MIN} e ${SENHA_MAX} caracteres`,
        });
      }

      const usuario =
        typeof email === "string"
          ? await Usuario.findOne({ where: { email: normalizarEmail(email) } })
          : null;

      // mesma resposta para email desconhecido, código errado, expirado ou já usado
      const valido = usuario ? await RedefinicaoSenha.consumir(usuario, String(codigo)) : false;
      if (!valido) {
        return res.status(400).json({ erro: ERRO_CODIGO });
      }

      await usuario.definirSenha(await bcrypt.hash(nova_senha, SALT_ROUNDS));
      await RedefinicaoSenha.limpar(usuario);

      return res.json({ mensagem: "Senha redefinida. Já podes entrar com a nova senha." });
    } catch (error) {
      console.error(error);
      return res.status(500).json({ erro: "Erro interno do servidor" });
    }
  }

  // POST /auth/refresh   { refresh_token }   (público: o refresh token é a credencial)
  // Troca o refresh token por um token de acesso novo e um refresh token novo (rotação).
  async refresh(req, res) {
    try {
      const { refresh_token } = req.body;
      if (!refresh_token || typeof refresh_token !== "string") {
        return res.status(400).json({ erro: "refresh_token é obrigatório" });
      }

      const renovada = await Sessao.rodar(refresh_token, { user_agent: req.get("user-agent") });
      // mesma resposta para token desconhecido, expirado, já usado ou de sessão terminada
      if (!renovada) {
        return res.status(401).json({ erro: "Sessão inválida ou expirada. Entra novamente" });
      }

      return res.json({
        token: gerarToken(renovada.usuario),
        refresh_token: renovada.refresh_token,
      });
    } catch (error) {
      console.error(error);
      return res.status(500).json({ erro: "Erro interno do servidor" });
    }
  }

  // POST /auth/logout   { refresh_token }   (público: funciona mesmo com o token de acesso expirado)
  // Termina a sessão deste dispositivo. Responde sempre 204, exista o token ou não.
  async logout(req, res) {
    try {
      const { refresh_token } = req.body;
      if (!refresh_token || typeof refresh_token !== "string") {
        return res.status(400).json({ erro: "refresh_token é obrigatório" });
      }
      await Sessao.terminar(refresh_token);
      return res.status(204).end();
    } catch (error) {
      console.error(error);
      return res.status(500).json({ erro: "Erro interno do servidor" });
    }
  }

  // POST /auth/logout-todos   (precisa de token) — termina as sessões de TODOS os dispositivos
  async logoutTodos(req, res) {
    try {
      await req.usuario.terminarSessoes();
      // sem sessões, sem push: a app volta a registar o aparelho no próximo login
      await Dispositivo.destroy({ where: { usuario_id: req.usuario.id } });
      return res.status(204).end();
    } catch (error) {
      console.error(error);
      return res.status(500).json({ erro: "Erro interno do servidor" });
    }
  }

  // GET /auth/me   (precisa de token) — devolve o utilizador do token
  async me(req, res) {
    return res.json(req.usuario);
  }
}

export default new AuthController();
