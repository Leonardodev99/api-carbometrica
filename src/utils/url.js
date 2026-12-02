export function urlPublica(caminho) {
  if (!caminho) return null;
  const base = String(process.env.BASE_URL ?? "")
    .trim()
    .replace(/\/+$/, "");
  return `${base}${caminho}`;
}
