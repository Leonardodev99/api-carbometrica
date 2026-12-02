import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import Usuario from "../models/Usuario.js";

// hash falso: gasta o mesmo tempo quando o email não existe,
// para não revelar (pelo tempo de resposta) quais emails estão registados
const HASH_FALSO = bcrypt.hashSync("senha-inexistente", 10);

function gerarToken(usuario) {
  return jwt.sign({ id: usuario.id }, process.env.TOKEN_SECRET, {
    algorithm: "HS256",
    expiresIn: process.env.TOKEN_EXPIRATION || "7d",
  });
}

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

      return res.json({ token: gerarToken(usuario), usuario });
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
