import jwt from "jsonwebtoken";
import Usuario from "../models/Usuario.js";

// Exige "Authorization: Bearer <token>". Se for válido, deixa o utilizador
// carregado em req.usuario (o papel vem sempre da base de dados, não do token).
export default async function auth(req, res, next) {
  const [esquema, token] = (req.headers.authorization ?? "").split(" ");

  if (esquema !== "Bearer" || !token) {
    return res.status(401).json({ erro: "Token não enviado" });
  }

  try {
    const { id } = jwt.verify(token, process.env.TOKEN_SECRET, {
      algorithms: ["HS256"],
    });

    const usuario = await Usuario.findByPk(id, {
      attributes: { exclude: ["senha_hash"] },
    });
    if (!usuario) {
      return res.status(401).json({ erro: "Usuário do token não existe" });
    }

    req.usuario = usuario;
    return next();
  } catch (error) {
    if (error.name === "TokenExpiredError") {
      return res.status(401).json({ erro: "Token expirado" });
    }
    if (error.name === "JsonWebTokenError" || error.name === "NotBeforeError") {
      return res.status(401).json({ erro: "Token inválido" });
    }
    // erro inesperado (ex.: base de dados em baixo): não é culpa do token
    console.error(error);
    return res.status(500).json({ erro: "Erro interno do servidor" });
  }
}
