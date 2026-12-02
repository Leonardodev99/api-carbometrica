import Usuario from "../models/Usuario.js";
import bcrypt from "bcryptjs";
import { PASTA_IMAGENS } from "../config/multerConfig.js";
import { descartarCaminho, ehImagemValida, removerFicheiro } from "../utils/arquivos.js";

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

// A foto é pessoal: só o próprio utilizador a altera.
// TEMPORÁRIO (sem JWT): quem faz o pedido vem em usuario_id (corpo ou query).
// Com JWT, trocar por: req.usuario.id !== req.params.id
// Devolve true se pode continuar; caso contrário já respondeu com o erro.
function exigirProprioUsuario(req, res) {
  const solicitante = req.body?.usuario_id ?? req.query?.usuario_id;
  if (!solicitante) {
    res.status(400).json({ erro: "usuario_id é obrigatório" });
    return false;
  }
  if (solicitante !== req.params.id) {
    res.status(403).json({ erro: "Só podes alterar a tua própria foto" });
    return false;
  }
  return true;
}

class UsuarioController {
  // POST /users — registar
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

  // GET /users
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

  // GET /users/:id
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

  // PUT /users/:id — atualiza nome e email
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

  // PUT /users/:id/senha — alterarSenha(atual, nova)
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

  // POST /users/:id/foto   (multipart: foto=PNG/JPEG/WEBP até 5 MB, usuario_id)
  // só o próprio utilizador; substitui a foto anterior, se existir
  async salvarFoto(req, res) {
    const ficheiro = req.file;
    try {
      if (!ficheiro) {
        return res.status(400).json({ erro: 'Envia a imagem no campo "foto"' });
      }

      const usuario = await Usuario.findByPk(req.params.id);
      if (!usuario) {
        await descartarCaminho(ficheiro.path);
        return res.status(404).json({ erro: "Usuário não encontrado" });
      }

      if (!exigirProprioUsuario(req, res)) {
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

      const anterior = usuario.foto;
      await usuario.update({ foto: ficheiro.filename });
      await removerFicheiro(anterior, PASTA_IMAGENS);

      return res.json(usuario);
    } catch (error) {
      await descartarCaminho(ficheiro?.path);
      return tratarErro(error, res);
    }
  }

  // DELETE /users/:id/foto?usuario_id=   (só o próprio utilizador)
  async removerFoto(req, res) {
    try {
      const usuario = await Usuario.findByPk(req.params.id);
      if (!usuario) {
        return res.status(404).json({ erro: "Usuário não encontrado" });
      }

      if (!exigirProprioUsuario(req, res)) return undefined;

      if (!usuario.foto) {
        return res.status(404).json({ erro: "O usuário não tem foto" });
      }

      const anterior = usuario.foto;
      await usuario.update({ foto: null });
      await removerFicheiro(anterior, PASTA_IMAGENS);

      return res.status(204).send();
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // DELETE /users/:id
  async destroy(req, res) {
    try {
      const usuario = await Usuario.findByPk(req.params.id);
      if (!usuario) {
        return res.status(404).json({ erro: "Usuário não encontrado" });
      }
      const foto = usuario.foto;
      await usuario.destroy();
      await removerFicheiro(foto, PASTA_IMAGENS); // não deixa ficheiros órfãos
      return res.status(204).send();
    } catch (error) {
      return tratarErro(error, res);
    }
  }
}

export default new UsuarioController();
