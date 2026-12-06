import Usuario from "../models/Usuario.js";
import { iniciarSessao } from "../services/SessaoService.js";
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

// Quem pode chamar cada método é decidido nas rotas (auth, soProprio, proprioOuAdmin, exigirPapel).
class UsuarioController {
  // POST /users — registar (público)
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

  // GET /users — só admin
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

  // GET /users/:id — o próprio ou admin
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

  // PUT /users/:id — atualiza nome e email (o próprio ou admin)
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

  // PUT /users/me/senha — alterarSenha(atual, nova): muda a senha de quem tem o token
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

      const usuario = await Usuario.findByPk(req.usuario.id);
      if (!usuario) {
        return res.status(404).json({ erro: "Usuário não encontrado" });
      }

      if (!(await usuario.checkPassword(senha_atual))) {
        return res.status(401).json({ erro: "Senha atual incorreta" });
      }

      await usuario.definirSenha(await bcrypt.hash(nova_senha, SALT_ROUNDS));
      // as outras sessões (e este token) terminam; devolve um token novo para esta continuar
      return res.json({ mensagem: "Senha alterada", ...(await iniciarSessao(usuario, req)) });
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // PUT /users/:id/papel   { papel }   — só admin
  async atualizarPapel(req, res) {
    try {
      const { papel } = req.body;
      const papeisValidos = Usuario.getAttributes().papel.values;

      if (!papeisValidos.includes(papel)) {
        return res.status(400).json({
          erro: `papel deve ser um de: ${papeisValidos.join(", ")}`,
        });
      }

      // evita que o último admin se despromova e deixe o sistema sem admin
      if (req.params.id === req.usuario.id) {
        return res.status(400).json({ erro: "Não podes alterar o teu próprio papel" });
      }

      const usuario = await Usuario.findByPk(req.params.id);
      if (!usuario) {
        return res.status(404).json({ erro: "Usuário não encontrado" });
      }

      await usuario.update({ papel });
      return res.json(usuario);
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // POST /users/me/foto   (multipart: foto=PNG/JPEG/WEBP até 5 MB)
  // é sempre a foto de quem tem o token; substitui a anterior, se existir
  async salvarFoto(req, res) {
    const ficheiro = req.file;
    try {
      if (!ficheiro) {
        return res.status(400).json({ erro: 'Envia a imagem no campo "foto"' });
      }

      const usuario = await Usuario.findByPk(req.usuario.id);
      if (!usuario) {
        await descartarCaminho(ficheiro.path);
        return res.status(404).json({ erro: "Usuário não encontrado" });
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

  // DELETE /users/me/foto — remove a foto de quem tem o token
  async removerFoto(req, res) {
    try {
      const usuario = await Usuario.findByPk(req.usuario.id);
      if (!usuario) {
        return res.status(404).json({ erro: "Usuário não encontrado" });
      }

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

  // DELETE /users/:id — o próprio ou admin
  // apaga em cascata o perfil, as receitas e os consumos (definido nas migrações)
  async destroy(req, res) {
    try {
      const usuario = await Usuario.findByPk(req.params.id);
      if (!usuario) {
        return res.status(404).json({ erro: "Usuário não encontrado" });
      }

      // nunca deixar o sistema sem administradores
      if (usuario.papel === "admin" && (await Usuario.count({ where: { papel: "admin" } })) <= 1) {
        return res.status(409).json({ erro: "Não é possível apagar o último administrador" });
      }

      // o cascade apaga as receitas na base de dados, não as imagens: guarda os nomes antes
      const receitas = await usuario.getReceitas({ attributes: ["id", "imagem"] });
      const ficheiros = [usuario.foto, ...receitas.map((r) => r.imagem)].filter(Boolean);

      await usuario.destroy();

      // a conta já foi apagada: uma falha ao limpar ficheiros não deve devolver erro
      const limpeza = await Promise.allSettled(
        ficheiros.map((nome) => removerFicheiro(nome, PASTA_IMAGENS)),
      );
      for (const r of limpeza) if (r.status === "rejected") console.error(r.reason);

      return res.status(204).send();
    } catch (error) {
      return tratarErro(error, res);
    }
  }
}

export default new UsuarioController();
