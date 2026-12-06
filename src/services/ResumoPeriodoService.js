import { dataLocal } from "../utils/fuso.js";

// Resumo de vários dias (gráficos semanais do nutricionista). Os dias são os de Angola (UTC+1),
// como no resto da API. A parte de cálculo é pura (sem base de dados): recebe os registos e o perfil.

export const DIAS_POR_OMISSAO = 7;
export const MAX_DIAS = 93; // cerca de 3 meses

const UM_DIA_MS = 24 * 60 * 60 * 1000;
const arredondar = (n) => Math.round(n * 100) / 100;

const FORMATO_DATA = /^\d{4}-\d{2}-\d{2}$/;

// "AAAA-MM-DD" existe mesmo? (rejeita 2026-02-31)
function dataExiste(texto) {
  if (typeof texto !== "string" || !FORMATO_DATA.test(texto)) return false;
  const d = new Date(`${texto}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === texto;
}

const somarDias = (texto, dias) =>
  new Date(new Date(`${texto}T00:00:00Z`).getTime() + dias * UM_DIA_MS).toISOString().slice(0, 10);

const diferencaEmDias = (de, ate) =>
  Math.round((new Date(`${ate}T00:00:00Z`) - new Date(`${de}T00:00:00Z`)) / UM_DIA_MS);

// Decide o período a partir de ?de= e ?ate= (ambos opcionais):
//  - nenhum: os últimos 7 dias, até hoje (em Angola)
//  - só "ate": os 7 dias que terminam nesse dia
//  - só "de": os 7 dias que começam nesse dia
// Devolve { de, ate } ou { erro } (mensagem pronta para o 400).
export function resolverPeriodo({ de, ate } = {}, agora = new Date()) {
  for (const [nome, valor] of Object.entries({ de, ate })) {
    if (valor !== undefined && !dataExiste(valor)) {
      return { erro: `${nome} deve ter o formato YYYY-MM-DD` };
    }
  }

  let inicio = de;
  let fim = ate;
  if (inicio === undefined && fim === undefined) {
    fim = dataLocal(agora);
    inicio = somarDias(fim, -(DIAS_POR_OMISSAO - 1));
  } else if (inicio === undefined) {
    inicio = somarDias(fim, -(DIAS_POR_OMISSAO - 1));
  } else if (fim === undefined) {
    fim = somarDias(inicio, DIAS_POR_OMISSAO - 1);
  }

  if (inicio > fim) return { erro: "de não pode ser depois de ate" };
  if (diferencaEmDias(inicio, fim) + 1 > MAX_DIAS) {
    return { erro: `O período não pode ter mais de ${MAX_DIAS} dias` };
  }
  return { de: inicio, ate: fim };
}

// Todos os dias de "de" a "ate", inclusive
export function diasDoPeriodo(de, ate) {
  const total = diferencaEmDias(de, ate) + 1;
  return Array.from({ length: total }, (_, i) => somarDias(de, i));
}

// registos: [{ data_hora, refeicao, carbo_consumido_g }]; perfil: PerfilSaude ou null
// Os dias sem registos entram com 0 (o gráfico não tem buracos).
export function montarResumo({ de, ate, registos, perfil }) {
  const metaDia = perfil?.meta_carbo_dia_g ?? null;
  const metaRefeicao = perfil?.meta_carbo_refeicao_g ?? null;

  const porDia = new Map(
    diasDoPeriodo(de, ate).map((data) => [data, { total: 0, refeicoes: {}, registos: 0 }]),
  );
  for (const r of registos) {
    const dia = porDia.get(dataLocal(r.data_hora));
    if (!dia) continue; // fora do período (não devia acontecer)
    const g = Number(r.carbo_consumido_g);
    dia.total += g;
    dia.refeicoes[r.refeicao] = (dia.refeicoes[r.refeicao] ?? 0) + g;
    dia.registos += 1;
  }

  const dias = [...porDia].map(([data, d]) => {
    const total = arredondar(d.total);
    const porRefeicao = Object.fromEntries(
      Object.entries(d.refeicoes).map(([k, v]) => [k, arredondar(v)]),
    );
    return {
      data,
      total_g: total,
      por_refeicao_g: porRefeicao,
      num_registos: d.registos,
      percentagem_da_meta: metaDia ? arredondar((total / metaDia) * 100) : null,
      acima_da_meta: metaDia ? total > metaDia : null,
      // refeições cujo total do dia passou a meta por refeição
      refeicoes_acima_da_meta: metaRefeicao
        ? Object.entries(porRefeicao)
            .filter(([, g]) => g > metaRefeicao)
            .map(([k]) => k)
        : null,
    };
  });

  const comRegisto = dias.filter((d) => d.num_registos > 0);
  const total = arredondar(dias.reduce((s, d) => s + d.total_g, 0));
  const maximo = comRegisto.reduce((m, d) => (m === null || d.total_g > m.total_g ? d : m), null);

  return {
    de,
    ate,
    total_dias: dias.length,
    meta_carbo_dia_g: metaDia,
    meta_carbo_refeicao_g: metaRefeicao,
    dias,
    totais: {
      total_g: total,
      media_dia_g: arredondar(total / dias.length),
      dias_com_registo: comRegisto.length,
      media_dias_com_registo_g:
        comRegisto.length > 0 ? arredondar(total / comRegisto.length) : null,
      dias_acima_da_meta: metaDia ? dias.filter((d) => d.acima_da_meta).length : null,
      maximo: maximo ? { data: maximo.data, total_g: maximo.total_g } : null,
    },
  };
}
