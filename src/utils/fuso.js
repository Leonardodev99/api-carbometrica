// Fuso horário da aplicação: Angola (Africa/Luanda), UTC+1 o ano todo (sem hora de verão).
// É o mesmo fuso configurado na ligação à base de dados (config/database.js: "+01:00"),
// por isso "um dia" na API é o dia em Angola, não em UTC.
export const FUSO = "Africa/Luanda";
export const DESLOCAMENTO_HORAS = 1;

const DESLOCAMENTO_MS = DESLOCAMENTO_HORAS * 60 * 60 * 1000;
const UM_DIA_MS = 24 * 60 * 60 * 1000;

// "AAAA-MM-DD" do dia (em Angola) a que pertence o instante dado
export function dataLocal(instante = new Date()) {
  const d = new Date(instante);
  if (Number.isNaN(d.getTime())) throw new Error("Data inválida");
  return new Date(d.getTime() + DESLOCAMENTO_MS).toISOString().slice(0, 10);
}

// Instante em que o dia (em Angola) começa: 00:00 em Luanda = 23:00 UTC da véspera.
// Aceita "AAAA-MM-DD" ou qualquer Date/instante.
export function inicioDoDiaLocal(data = new Date()) {
  const dia = typeof data === "string" && /^\d{4}-\d{2}-\d{2}$/.test(data) ? data : dataLocal(data);
  const meiaNoiteUtc = new Date(`${dia}T00:00:00Z`);
  if (Number.isNaN(meiaNoiteUtc.getTime())) throw new Error("Data inválida");
  return new Date(meiaNoiteUtc.getTime() - DESLOCAMENTO_MS);
}

// [inicio, fim) do dia em Angola
export function intervaloDoDiaLocal(data = new Date()) {
  const inicio = inicioDoDiaLocal(data);
  return { inicio, fim: new Date(inicio.getTime() + UM_DIA_MS) };
}
