import "dotenv/config";

// Número inteiro vindo do .env, com valor por omissão se faltar ou for inválido
const inteiro = (valor, padrao) => {
  const n = parseInt(valor, 10);
  return Number.isInteger(n) && n >= 0 ? n : padrao;
};

export default {
  dialect: "mysql",
  host: process.env.DATABASE_HOST,
  port: process.env.DATABASE_PORT,
  username: process.env.DATABASE_USERNAME,
  password: process.env.DATABASE_PASSWORD,
  database: process.env.DATABASE,
  define: {
    timestamps: true,
    underscored: true,
    underscoredAll: true,
    createdAt: "created_at",
    updatedAt: "updated_at",
  },
  dialectOptions: {
    timezone: "+01:00",
  },
  timezone: "+01:00",

  // Sem isto o Sequelize escreve CADA consulta SQL na consola, o que atrasa tudo sob carga.
  // Para depurar, põe DATABASE_LOGGING=true no .env.
  logging: process.env.DATABASE_LOGGING === "true" ? console.log : false,

  // Ligações à base de dados partilhadas por todos os pedidos. O padrão do Sequelize é 5,
  // o que limita a concorrência: com 5 consultas em curso, os restantes pedidos esperam.
  // Regra prática: DATABASE_POOL_MAX abaixo de (max_connections do MySQL ÷ nº de instâncias).
  pool: {
    max: inteiro(process.env.DATABASE_POOL_MAX, 10),
    min: inteiro(process.env.DATABASE_POOL_MIN, 0),
    acquire: inteiro(process.env.DATABASE_POOL_ACQUIRE_MS, 30_000), // espera máxima por uma ligação livre
    idle: inteiro(process.env.DATABASE_POOL_IDLE_MS, 10_000), // fecha ligações paradas há tanto tempo
  },
};
