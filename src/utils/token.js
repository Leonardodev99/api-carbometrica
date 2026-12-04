import jwt from "jsonwebtoken";

// Token de sessão. Leva o id e a versão da sessão ("tv"): quando a senha muda, a versão
// do usuário sobe e os tokens antigos deixam de valer (ver middlewares/auth.js).
export function gerarToken(usuario) {
  return jwt.sign({ id: usuario.id, tv: usuario.token_versao ?? 0 }, process.env.TOKEN_SECRET, {
    algorithm: "HS256",
    expiresIn: process.env.TOKEN_EXPIRATION || "7d",
  });
}
