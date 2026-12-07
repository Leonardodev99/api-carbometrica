import transporter from "../config/email.js";
import { VALIDADE_MINUTOS } from "../models/RedefinicaoSenha.js";

const escapeHtml = (texto) =>
  String(texto).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );

// remetente: MAIL_FROM no .env (ex.: "CarboMétrica <nao-responder@teudominio.com>")
const remetente = () => process.env.MAIL_FROM || process.env.SMTP_USERNAME;

export async function enviarCodigoRedefinicao({ para, nome, codigo }) {
  const assunto = "CarboMétrica — código para redefinir a senha";

  const texto = [
    `Olá, ${nome}.`,
    "",
    `O teu código para redefinir a senha é: ${codigo}`,
    `Vale ${VALIDADE_MINUTOS} minutos e só pode ser usado uma vez.`,
    "",
    "Se não pediste a redefinição, ignora este email: a tua senha não foi alterada.",
  ].join("\n");

  const html = `
    <p>Olá, ${escapeHtml(nome)}.</p>
    <p>O teu código para redefinir a senha é:</p>
    <p style="font-size:28px;font-weight:bold;letter-spacing:6px">${escapeHtml(codigo)}</p>
    <p>Vale ${VALIDADE_MINUTOS} minutos e só pode ser usado uma vez.</p>
    <p>Se não pediste a redefinição, ignora este email: a tua senha não foi alterada.</p>`;

  return transporter.sendMail({ from: remetente(), to: para, subject: assunto, text: texto, html });
}

export async function enviarCodigoConfirmacao({ para, nome, codigo, troca = false }) {
  const assunto = "CarboMétrica — confirma o teu email";
  const motivo = troca ? "confirmar o teu novo email" : "confirmar o teu email e ativar a conta";

  const texto = [
    `Olá, ${nome}.`,
    "",
    `O teu código para ${motivo} é: ${codigo}`,
    `Vale ${VALIDADE_MINUTOS} minutos e só pode ser usado uma vez.`,
    "",
    "Se não foste tu, ignora este email: nada será ativado.",
  ].join("\n");

  const html = `
    <p>Olá, ${escapeHtml(nome)}.</p>
    <p>O teu código para ${motivo} é:</p>
    <p style="font-size:28px;font-weight:bold;letter-spacing:6px">${escapeHtml(codigo)}</p>
    <p>Vale ${VALIDADE_MINUTOS} minutos e só pode ser usado uma vez.</p>
    <p>Se não foste tu, ignora este email: nada será ativado.</p>`;

  return transporter.sendMail({ from: remetente(), to: para, subject: assunto, text: texto, html });
}
