import jwt from "jsonwebtoken";

// Token de acesso (curto: 15 minutos por omissão; a app renova-o com o refresh token, ver
// models/Sessao.js). Leva o id e a versão da sessão ("tv"): quando a senha muda, a versão
// do usuário sobe e os tokens antigos deixam de valer (ver middlewares/auth.js).
// `sid` (opcional) é o id da sessão (família do refresh token) a que este token pertence: serve
// para a lista de sessões ativas saber qual é "esta" (GET /auth/sessoes). Não dá acesso a nada.
export function gerarToken(usuario, sid) {
  return jwt.sign(
    { id: usuario.id, tv: usuario.token_versao ?? 0, ...(sid && { sid }) },
    process.env.TOKEN_SECRET,
    {
      algorithm: "HS256",
      expiresIn: process.env.TOKEN_EXPIRATION || "15m",
    },
  );
}
