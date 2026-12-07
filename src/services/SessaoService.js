import Sessao from "../models/Sessao.js";
import { gerarToken } from "../utils/token.js";

// Abre uma sessão para o usuário: token de acesso (curto) + refresh token (longo).
// Usado no login e quando a própria pessoa muda a senha (a sessão atual continua).
export async function iniciarSessao(usuario, req) {
  await Sessao.limparExpiradas(usuario.id);
  const { token: refresh_token, sessao } = await Sessao.emitir(usuario, {
    user_agent: req?.get?.("user-agent"),
  });
  return { token: gerarToken(usuario, sessao.familia_id), refresh_token };
}
