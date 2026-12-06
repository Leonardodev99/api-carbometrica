import cors from "cors";
import helmet from "helmet";

// Cabeçalhos de segurança (helmet) e CORS. Chamar uma vez, logo no início dos middlewares do app,
// antes dos limites de pedidos e do corpo do pedido: assim também as respostas de erro
// (400, 429...) levam os cabeçalhos CORS e o browser consegue lê-las.

// ---------- CORS ----------
// CORS_ORIGINS no .env: lista de origens da app web separadas por vírgula, por exemplo
//   CORS_ORIGINS=https://admin.carbometrica.com,http://localhost:5173
// Só entram origens exatas (esquema + domínio + porta, sem caminho). "*" não é aceite.
// Sem a variável, nenhuma origem de browser é autorizada. A app mobile não é afetada:
// CORS só existe nos browsers.
let brutoEmCache;
let listaEmCache = new Set();

export function origensPermitidas() {
  const bruto = process.env.CORS_ORIGINS ?? "";
  if (bruto === brutoEmCache) return listaEmCache;

  const lista = new Set();
  for (const item of bruto.split(",")) {
    const texto = item.trim();
    if (!texto) continue;

    let url;
    try {
      url = new URL(texto);
    } catch {
      console.warn(
        `CORS_ORIGINS: "${texto}" ignorada (não é um endereço válido; "*" não é aceite)`,
      );
      continue;
    }
    const soOrigem = url.pathname === "/" && !url.search && !url.hash && !url.username;
    if (!/^https?:$/.test(url.protocol) || !soOrigem) {
      console.warn(`CORS_ORIGINS: "${texto}" ignorada (use só esquema, domínio e porta)`);
      continue;
    }
    lista.add(url.origin); // normaliza: minúsculas, sem "/" final, sem porta por omissão
  }

  brutoEmCache = bruto;
  listaEmCache = lista;
  return lista;
}

export const corsDaApi = cors({
  // lida a cada pedido: alterar CORS_ORIGINS (ou os testes) não obriga a recriar o app
  origin: (origem, cb) => cb(null, Boolean(origem) && origensPermitidas().has(origem)),
  methods: ["GET", "POST", "PUT", "DELETE"],
  allowedHeaders: ["Authorization", "Content-Type"],
  // cabeçalhos que a app web precisa de ler (limites de pedidos)
  exposedHeaders: ["Retry-After", "RateLimit", "RateLimit-Policy"],
  credentials: false, // a autenticação é por token no cabeçalho, não por cookies
  maxAge: 600, // o browser guarda a resposta ao "preflight" durante 10 min
  optionsSuccessStatus: 204,
});

// ---------- outros cabeçalhos ----------
// As imagens são carregadas por <img> a partir da app web (outra origem): o helmet põe por
// omissão "Cross-Origin-Resource-Policy: same-origin", que as bloquearia.
function imagensEntreOrigens(req, res, next) {
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  next();
}

// As respostas da API têm tokens e dados de saúde: nunca devem ficar em cache do browser
// ou de proxies. As imagens (públicas) ficam de fora.
function semCache(req, res, next) {
  if (!req.path.startsWith("/images/")) res.setHeader("Cache-Control", "no-store");
  next();
}

export function aplicarSeguranca(app) {
  app.use(corsDaApi);
  app.use(helmet()); // inclui nosniff, HSTS, frame-ancestors, sem X-Powered-By, etc.
  app.use("/images", imagensEntreOrigens);
  app.use(semCache);
}
