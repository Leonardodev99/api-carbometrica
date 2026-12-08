# Teste de carga

Mede quantos pedidos por segundo a API aguenta e onde fica o gargalo (pool de ligações à
base de dados, CPU, event loop). Usa uma base **própria** (`<DATABASE>_carga`), nunca a de
desenvolvimento, e o servidor de carga tem os limites de pedidos desligados.

## Como correr

```bash
npm install                 # instala o autocannon (devDependency)
npm run carga:preparar      # recria a base <DATABASE>_carga, aplica as migrações e enche-a de dados
npm run carga:servidor      # terminal 1: a app em http://localhost:3100 (métricas na porta 3101)
npm run carga               # terminal 2: corre todos os cenários
```

Opções do `npm run carga` (com `--`, por exemplo `npm run carga -- --conexoes=100 --cenario=misto`):

| Opção | Padrão | Significado |
|---|---|---|
| `--duracao=N` | 15 | segundos por cenário |
| `--conexoes=N` | 50 | ligações em simultâneo (≈ utilizadores a usar a app ao mesmo tempo) |
| `--cenario=a,b` | todos | `base`, `catalogo`, `receitas`, `consumos`, `escrita`, `misto`, `login`, `interferencia` |
| `--p99=N` | 500 | limite do p99 da latência, em ms |
| `--aquecimento=N` | 3 | segundos de aquecimento antes de medir |
| `--url=...` | `http://localhost:3100` | para testar outro servidor |

`npm run carga:preparar -- --usuarios=100 --ingredientes=5000 --receitas=500 --consumos=100`
muda o volume de dados.

O programa termina com código 1 se algum cenário falhar (pedidos com erro/não-2xx/timeout ou
p99 acima do limite) e 2 se não conseguir correr. Os resultados ficam em `loadtest/resultados/`.

## Como ler o resultado

- **pedidos/s e p99**: capacidade e pior caso típico. Os cenários `login` e `interferencia`
  são só informativos.
- **pool X/Y em uso, "espera"**: se `max_em_uso` chega a Y e há tempo com espera, o pool é o
  gargalo: aumenta `DATABASE_POOL_MAX` (e confirma `max_connections` do MySQL).
- **CPU ≈ 100%** com o pool folgado: o Node (um só núcleo) é o limite; a solução é correr
  várias instâncias (cluster/PM2/containers), o que exige um store externo para os limites de pedidos.
- **event loop p99 alto**: algo bloqueia o servidor. O `login` com `bcryptjs` (JavaScript puro)
  bloqueia o event loop durante o hash; o cenário `interferencia` mostra o efeito nos outros pedidos.

## Boas práticas

- Corre o servidor e o autocannon na mesma máquina só para comparar variações (pool 5 vs 10 vs 25);
  números absolutos só valem com o servidor na máquina/serviço onde vai ficar em produção.
- Muda uma coisa de cada vez e repete 2–3 vezes: a primeira corrida costuma ser mais lenta.
- Os dados de `dados/` e `resultados/` não vão para o repositório.
