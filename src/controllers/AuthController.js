import { gerarToken } from "../utils/token.js";
import bcrypt from "bcryptjs";
import Usuario from "../models/Usuario.js";
import Sessao from "../models/Sessao.js";
import Dispositivo from "../models/Dispositivo.js";
import { iniciarSessao } from "../services/SessaoService.js";
import RedefinicaoSenha, { VALIDADE_MINUTOS } from "../models/RedefinicaoSenha.js";
import { enviarCodigoRedefinicao } from "../services/EmailService.js";
import ConfirmacaoEmail from "../models/ConfirmacaoEmail.js";
import { enviarConfirmacao } from "../services/ConfirmacaoEmailService.js";

const SENHA_MIN = 8;
const SENHA_MAX = 72; // limite do bcrypt
const SALT_ROUNDS = 10;

const MENSAGEM_PEDIDO = "Se o email estiver registado, enviámos um código de 6 dígitos para ele.";
const MENSAGEM_CONFIRMACAO =
  "Se houver uma conta por confirmar com este email, enviámos um código de 6 dígitos para ele.";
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

      // a senha está certa mas o email ainda não foi confirmado: não abre sessão. Só quem sabe a
      // senha vê esta resposta (um desconhecido recebe o 401 igual ao de sempre)
      if (!usuario.emailConfirmado()) {
        return res.status(403).json({
          erro: "Confirma o teu email para entrar. Pede um novo código se precisares.",
          codigo: "EMAIL_NAO_CONFIRMADO",
        });
      }

      return res.json({ ...(await iniciarSessao(usuario, req)), usuario });
    } catch (error) {
      console.error(error);
      return res.status(500).json({ erro: "Erro interno do servidor" });
    }
  }

  // POST /auth/confirmar-email   { email, codigo }   (público)
  // Confirma o email do registo. Não abre sessão: a app faz o login a seguir, com a senha.
  async confirmarEmail(req, res) {
    try {
      const { email, codigo } = req.body ?? {};
      if (!email || !codigo) {
        return res.status(400).json({ erro: "email e codigo são obrigatórios" });
      }

      const usuario =
        typeof email === "string"
          ? await Usuario.findOne({ where: { email: normalizarEmail(email) } })
          : null;

      // mesma resposta para email desconhecido, conta já confirmada, código errado, expirado ou usado
      let valido = false;
      if (usuario && !usuario.emailConfirmado()) {
        valido = (await ConfirmacaoEmail.consumir(usuario, String(codigo), usuario.email)) !== null;
      } else {
        await bcrypt.compare("000000", HASH_FALSO); // gasta tempo parecido
      }
      if (!valido) {
        return res.status(400).json({ erro: ERRO_CODIGO });
      }

      await usuario.confirmarEmail();
      return res.json({ mensagem: "Email confirmado. Já podes entrar." });
    } catch (error) {
      console.error(error);
      return res.status(500).json({ erro: "Erro interno do servidor" });
    }
  }

  // POST /auth/reenviar-confirmacao   { email }   (público)
  // responde sempre o mesmo, exista a conta ou não, para não revelar quem tem conta
  async reenviarConfirmacao(req, res) {
    try {
      const { email } = req.body ?? {};
      if (!email || typeof email !== "string") {
        return res.status(400).json({ erro: "email é obrigatório" });
      }

      const usuario = await Usuario.findOne({ where: { email: normalizarEmail(email) } });
      if (usuario && !usuario.emailConfirmado()) {
        await enviarConfirmacao(usuario, usuario.email); // não envia se pedido há menos de 1 min
      } else {
        await bcrypt.hash("tempo-equivalente", SALT_ROUNDS); // gasta tempo parecido
      }

      return res.json({ mensagem: MENSAGEM_CONFIRMACAO, validade_minutos: VALIDADE_MINUTOS });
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
      // o código chegou ao email dela: isso prova o acesso, por isso também confirma o email
      if (!usuario.emailConfirmado()) await usuario.confirmarEmail();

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
        token: gerarToken(renovada.usuario, renovada.familia_id),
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

  // GET /auth/sessoes   (precisa de token) — os dispositivos com sessão aberta (só os do próprio)
  async sessoes(req, res) {
    try {
      const ativas = await Sessao.ativasDoUsuario(req.usuario);
      return res.json(ativas.map((s) => ({ ...s, atual: s.id === req.sessaoId })));
    } catch (error) {
      console.error(error);
      return res.status(500).json({ erro: "Erro interno do servidor" });
    }
  }

  // DELETE /auth/sessoes/:id   (precisa de token) — termina uma sessão (pode ser a atual)
  // 404 se o id não é de uma sessão ativa DESTA pessoa (nunca se distingue "não existe" de "é de outra")
  async terminarSessao(req, res) {
    try {
      const terminada = await Sessao.terminarDoUsuario(req.usuario, req.params.id);
      if (!terminada) return res.status(404).json({ erro: "Sessão não encontrada" });
      return res.status(204).end();
    } catch (error) {
      console.error(error);
      return res.status(500).json({ erro: "Erro interno do servidor" });
    }
  }

  // DELETE /auth/sessoes   (precisa de token) — termina todas as sessões menos a atual
  async terminarOutrasSessoes(req, res) {
    try {
      // sem saber qual é a atual (token emitido antes desta função existir) não se arrisca a
      // terminá-la sem querer: pede-se um novo login
      if (!req.sessaoId) {
        return res.status(400).json({ erro: "Entra novamente para usar esta função" });
      }
      const terminadas = await Sessao.terminarOutras(req.usuario, req.sessaoId);
      return res.json({ terminadas });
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
