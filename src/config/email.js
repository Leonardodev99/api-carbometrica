import nodemailer from "nodemailer";

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: parseInt(process.env.SMTP_PORT, 10),
  secure: process.env.SMTP_SECURE === "true", // true: SSL/TLS direto (normalmente porta 465)
  auth: {
    user: process.env.SMTP_USERNAME,
    pass: process.env.SMTP_PASSWORD,
  },
  // o certificado do servidor é verificado (por omissão). Não desligues isto:
  // os códigos de redefinição passam por aqui e poderiam ser intercetados.
});

export default transporter;
