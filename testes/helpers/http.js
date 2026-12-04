import { vi } from "vitest";

// req/res/next falsos, só com o que os middlewares usam.
export function criarRes() {
  const res = { statusCode: 200, corpo: undefined };
  res.status = vi.fn((codigo) => {
    res.statusCode = codigo;
    return res;
  });
  res.json = vi.fn((corpo) => {
    res.corpo = corpo;
    return res;
  });
  return res;
}

export function criarReq(extra = {}) {
  return { headers: {}, params: {}, ...extra };
}
