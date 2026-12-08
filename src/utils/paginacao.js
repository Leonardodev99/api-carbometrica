// Paginação das listas: ?page=N&limit=M. Valores inválidos não dão erro: voltam ao padrão
// ("abc" → padrão; 0 ou negativo → o mínimo; acima do máximo → o máximo), como nas outras listas.
const PAGINA_MAXIMA = 1_000_000; // um offset enorme daria erro na base de dados em vez de uma lista vazia

export function lerPaginacao(query = {}, { padrao = 20, maximo = 100 } = {}) {
  const page = Math.min(Math.max(parseInt(query.page, 10) || 1, 1), PAGINA_MAXIMA);
  const limit = Math.min(Math.max(parseInt(query.limit, 10) || padrao, 1), maximo);
  return { page, limit, offset: (page - 1) * limit };
}

// Formato da resposta, igual ao das outras listas: { total, pagina, paginas, dados }
export function respostaPaginada({ count, rows }, { page, limit }) {
  return { total: count, pagina: page, paginas: Math.ceil(count / limit), dados: rows };
}
