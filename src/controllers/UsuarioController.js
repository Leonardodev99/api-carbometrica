import Usuario from "../models/Usuario.js";
import bcrypt from "bcryptjs";

const SENHA_MIN = 8;
const SENHA_MAX = 72; // limite do bcrypt
const SALT_ROUNDS = 10;

function senhaValida(senha) {
  return typeof senha === "string" && senha.length >= SENHA_MIN && senha.length <= SENHA_MAX;
}

function tratarErro(error, res) {
  if (error.name === "SequelizeUniqueConstraintError") {
    return res.status(409).json({ erro: "Email já existe" });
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

class UsuarioController {
  // POST /usuarios — registar
  async store(req, res) {
    try {
      const { nome, email, senha } = req.body;

      if (!nome || !email || !senha) {
        return res.status(400).json({ erro: "nome, email e senha são obrigatórios" });
      }
      if (!senhaValida(senha)) {
        return res.status(400).json({
          erro: `A senha deve ter entre ${SENHA_MIN} e ${SENHA_MAX} caracteres`,
        });
      }

      const senha_hash = await bcrypt.hash(senha, SALT_ROUNDS);

      // papel nunca vem do cliente: o registo público cria sempre "usuario"
      const usuario = await Usuario.create({ nome, email, senha_hash, papel: "usuario" });

      return res.status(201).json(usuario);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // GET /usuarios
  async index(req, res) {
    try {
      const usuarios = await Usuario.findAll({
        attributes: { exclude: ["senha_hash"] },
        order: [["criado_em", "DESC"]],
      });
      return res.json(usuarios);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // GET /usuarios/:id
  async show(req, res) {
    try {
      const usuario = await Usuario.findByPk(req.params.id, {
        attributes: { exclude: ["senha_hash"] },
      });
      if (!usuario) {
        return res.status(404).json({ erro: "Usuário não encontrado" });
      }
      return res.json(usuario);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // PUT /usuarios/:id — atualiza nome e email
  async update(req, res) {
    try {
      const usuario = await Usuario.findByPk(req.params.id);
      if (!usuario) {
        return res.status(404).json({ erro: "Usuário não encontrado" });
      }

      const { nome, email } = req.body;
      await usuario.update({
        ...(nome !== undefined && { nome }),
        ...(email !== undefined && { email }),
      });

      return res.json(usuario);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // PUT /usuarios/:id/senha — alterarSenha(atual, nova)
  async updatePassword(req, res) {
    try {
      const { senha_atual, nova_senha } = req.body;

      if (!senha_atual || !nova_senha) {
        return res.status(400).json({ erro: "senha_atual e nova_senha são obrigatórias" });
      }
      if (!senhaValida(nova_senha)) {
        return res.status(400).json({
          erro: `A nova senha deve ter entre ${SENHA_MIN} e ${SENHA_MAX} caracteres`,
        });
      }

      const usuario = await Usuario.findByPk(req.params.id);
      if (!usuario) {
        return res.status(404).json({ erro: "Usuário não encontrado" });
      }

      if (!(await usuario.checkPassword(senha_atual))) {
        return res.status(401).json({ erro: "Senha atual incorreta" });
      }

      await usuario.update({ senha_hash: await bcrypt.hash(nova_senha, SALT_ROUNDS) });
      return res.status(204).send();
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // DELETE /usuarios/:id
  async destroy(req, res) {
    try {
      const usuario = await Usuario.findByPk(req.params.id);
      if (!usuario) {
        return res.status(404).json({ erro: "Usuário não encontrado" });
      }
      await usuario.destroy();
      return res.status(204).send();
    } catch (error) {
      return tratarErro(error, res);
    }
  }
}

export default new UsuarioController();
