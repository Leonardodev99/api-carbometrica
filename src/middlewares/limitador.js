import rateLimit, { ipKeyGenerator } from "express-rate-limit";

// Limites de pedidos para as rotas públicas sensíveis. Os contadores ficam em memória:
// reiniciam com o servidor e não são partilhados entre várias instâncias (para isso,
// seria preciso um store externo, por exemplo Redis).

const MINUTO = 60 * 1000;
const HORA = 60 * MINUTO;

const emailDe = (req) =>
  typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";

// ipKeyGenerator trata corretamente os endereços IPv6
const porIp = (req) => ipKeyGenerator(req.ip);
const porIpEEmail = (req) => `${ipKeyGenerator(req.ip)}|${emailDe(req)}`;
// sem email válido no corpo, cai para o IP
const porEmail = (req) => emailDe(req) || ipKeyGenerator(req.ip);

function espera(segundos) {
  if (segundos < 60) return `${segundos} segundo${segundos === 1 ? "" : "s"}`;
  const minutos = Math.ceil(segundos / 60);
  return `${minutos} minuto${minutos === 1 ? "" : "s"}`;
}

function criar({ janela, max, chave, soFalhas = false }) {
  return rateLimit({
    windowMs: janela,
    limit: max,
    keyGenerator: chave,
    skipSuccessfulRequests: soFalhas, // só conta os pedidos que falharam (status >= 400)
    standardHeaders: "draft-7", // RateLimit-* e Retry-After
    legacyHeaders: false,
    // só para desenvolvimento/testes manuais: RATE_LIMIT_DISABLED=true no .env
    skip: () => process.env.RATE_LIMIT_DISABLED === "true",
    handler: (req, res) => {
      const segundos = Math.max(Math.ceil((req.rateLimit.resetTime - Date.now()) / 1000), 1);
      res.status(429).json({
        erro: `Demasiados pedidos. Tenta novamente dentro de ${espera(segundos)}.`,
        tentar_novamente_em_s: segundos,
      });
    },
  });
}

// Login: só contam as tentativas falhadas (um login certo não gasta o limite).
//  - 5 falhas por 15 min para a mesma conta a partir do mesmo IP
//  - 30 falhas por 15 min por IP (quem tenta várias contas)
// A chave "IP + email" evita que um atacante bloqueie a conta de outra pessoa.
export const limiteLogin = [
  criar({ janela: 15 * MINUTO, max: 30, chave: porIp, soFalhas: true }),
  criar({ janela: 15 * MINUTO, max: 5, chave: porIpEEmail, soFalhas: true }),
];

// Pedir código por email (conta todos os pedidos, com ou sem conta, para não revelar nada):
//  - 10 por hora por IP
//  - 5 por hora por email (impede encher a caixa de correio de alguém)
export const limiteEsqueciSenha = [
  criar({ janela: HORA, max: 10, chave: porIp }),
  criar({ janela: HORA, max: 5, chave: porEmail }),
];

// Usar o código: 10 por 15 min por IP (cada código já tem o seu limite de 5 tentativas)
export const limiteRedefinirSenha = criar({ janela: 15 * MINUTO, max: 100, chave: porIp });

// Reenviar o código de confirmação de email (conta todos os pedidos, com ou sem conta):
//  - 10 por hora por IP
//  - 5 por hora por email (impede encher a caixa de correio de alguém)
export const limiteReenviarConfirmacao = [
  criar({ janela: HORA, max: 10, chave: porIp }),
  criar({ janela: HORA, max: 5, chave: porEmail }),
];

// Usar o código de confirmação (rota pública): 100 por 15 min por IP (cada código já tem o seu
// limite de 5 tentativas)
export const limiteConfirmarEmail = criar({ janela: 15 * MINUTO, max: 100, chave: porIp });

// Confirmar o novo email na troca de email (usar DEPOIS do auth): 30 por 15 min por usuário
export const limiteConfirmarNovoEmail = criar({
  janela: 15 * MINUTO,
  max: 30,
  chave: (req) => req.usuario.id,
});

// Criar conta (rota pública): 10 por hora por IP. Conta todos os pedidos, com sucesso ou não,
// para travar tanto a criação em massa de contas como o teste de emails ("já existe").
// O valor é generoso de propósito: várias pessoas na mesma rede (escola, escritório, rede móvel
// com CGNAT) partilham o IP. Para apertar ou aliviar, muda só o "max".
export const limiteRegisto = criar({ janela: HORA, max: 10, chave: porIp });

// Renovar e terminar sessão: 60 por 15 min por IP. O refresh token tem 256 bits (não se adivinha);
// o limite só protege a base de dados de abusos.
export const limiteRefresh = criar({ janela: 15 * MINUTO, max: 60, chave: porIp });

// Convidar nutricionista/paciente: 20 por hora por usuário (usar DEPOIS do auth). Trava o spam de
// convites e a procura de emails; cada pessoa tem o seu contador.
export const limiteConvite = criar({ janela: HORA, max: 20, chave: (req) => req.usuario.id });

// Registar o aparelho para push (usar DEPOIS do auth): 30 por hora por usuário. A app só o faz
// depois do login ou quando o token muda; o limite trava abusos.
export const limiteDispositivo = criar({ janela: HORA, max: 30, chave: (req) => req.usuario.id });

// Denunciar receitas (usar DEPOIS do auth): 20 por hora por usuário. Trava denúncias em massa.
export const limiteDenuncia = criar({ janela: HORA, max: 20, chave: (req) => req.usuario.id });
