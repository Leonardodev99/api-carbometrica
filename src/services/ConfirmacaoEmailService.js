import ConfirmacaoEmail from "../models/ConfirmacaoEmail.js";
import { enviarCodigoConfirmacao } from "./EmailService.js";

// Gera um código de confirmação para `email` e envia-o. Não espera pelo SMTP (a resposta tem o
// mesmo tempo com ou sem envio) e uma falha do SMTP só vai para o log: a pessoa pede outro código.
// Devolve true se emitiu um código, false se já tinha pedido um há menos de 1 minuto.
export async function enviarConfirmacao(usuario, email, { troca = false } = {}) {
  const codigo = await ConfirmacaoEmail.emitir(usuario, email);
  if (!codigo) return false;
  enviarCodigoConfirmacao({ para: email, nome: usuario.nome, codigo, troca }).catch((erro) =>
    console.error("Falha ao enviar o email de confirmação:", erro.message),
  );
  return true;
}
