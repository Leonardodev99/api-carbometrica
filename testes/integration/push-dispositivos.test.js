import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import {
  iniciarServidor,
  criarCliente,
  limparBase,
  criarUsuario,
  fechar,
  Dispositivo,
  Vinculo,
  Usuario,
} from "./helpers/ambiente.js";

let req, ana, nut, outraNut, rui;
const T = (n) => `ExponentPushToken[token${n}]`;
const registar = (quem, json) => req("POST", "/users/me/dispositivos", { token: quem.token, json });
const remover = (quem, json) =>
  req("DELETE", "/users/me/dispositivos", { token: quem.token, json });
const convidar = (quem, para) =>
  req("POST", "/vinculos", { token: quem.token, json: { email: para.usuario.email } });
const tokensDe = async (p) =>
  (await Dispositivo.findAll({ where: { usuario_id: p.usuario.id } })).map((d) => d.token).sort();

// Substitui só os pedidos à Expo; os pedidos dos testes à própria API passam normalmente.
function simularExpo(resposta) {
  const real = globalThis.fetch;
  const chamadas = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    if (!String(url).startsWith("https://exp.host/")) return real(url, init);
    const mensagens = JSON.parse(init.body);
    chamadas.push({ url: String(url), headers: init.headers, mensagens });
    const r = resposta
      ? resposta(mensagens)
      : { data: mensagens.map(() => ({ status: "ok", id: "ticket" })) };
    if (r instanceof Error) throw r;
    return new Response(JSON.stringify(r.corpo ?? r), { status: r.status ?? 200 });
  });
  return chamadas;
}

// o push não é esperado pela resposta: dá tempo para ele terminar
const esperarPor = (fn) => vi.waitFor(fn, { timeout: 2000 });
const sossegar = () => new Promise((r) => setTimeout(r, 150));

beforeAll(() => {
  req = criarCliente(iniciarServidor());
});
afterAll(fechar);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
beforeEach(async () => {
  await limparBase();
  [ana, nut, outraNut, rui] = [
    await criarUsuario("Ana"),
    await criarUsuario("Nut", "nutricionista"),
    await criarUsuario("Outra", "nutricionista"),
    await criarUsuario("Rui"),
  ];
});

describe("registar e remover aparelhos", () => {
  it("regista (201), repetir é seguro (200) e atualiza a plataforma", async () => {
    const a = await registar(ana, { token: T(1), plataforma: "android" });
    expect(a.status).toBe(201);
    expect(a.corpo).toMatchObject({ plataforma: "android" });
    expect(JSON.stringify(a.corpo)).not.toContain("token1");
    const b = await registar(ana, { token: T(1), plataforma: "ios" });
    expect(b.status).toBe(200);
    expect(b.corpo.id).toBe(a.corpo.id);
    expect(b.corpo.plataforma).toBe("ios");
    expect(await Dispositivo.count()).toBe(1);
  });

  it("aceita os dois formatos de token da Expo e plataforma opcional", async () => {
    expect((await registar(ana, { token: "ExpoPushToken[abc-123_X]" })).status).toBe(201);
    expect((await registar(ana, { token: T(2), plataforma: null })).status).toBe(201);
  });

  it("recusa tokens e plataformas inválidos (400) e pedidos sem login (401)", async () => {
    for (const json of [
      {},
      { token: "" },
      { token: 5 },
      { token: ["ExponentPushToken[a]"] },
      { token: "fcm-token-qualquer" },
      { token: "ExponentPushToken[]" },
      { token: "ExponentPushToken[a b]" },
      { token: `ExponentPushToken[${"a".repeat(300)}]` },
      { token: T(1), plataforma: "windows" },
    ]) {
      expect((await registar(ana, json)).status, JSON.stringify(json).slice(0, 40)).toBe(400);
    }
    expect(await Dispositivo.count()).toBe(0);
    expect((await req("POST", "/users/me/dispositivos", { json: { token: T(1) } })).status).toBe(
      401,
    );
    expect((await req("DELETE", "/users/me/dispositivos", { json: { token: T(1) } })).status).toBe(
      401,
    );
  });

  it("o mesmo aparelho com outra conta passa para a conta nova", async () => {
    await registar(ana, { token: T(1) });
    expect((await registar(rui, { token: T(1) })).status).toBe(200);
    expect(await tokensDe(ana)).toEqual([]);
    expect(await tokensDe(rui)).toEqual([T(1)]);
    expect(await Dispositivo.count()).toBe(1);
  });

  it("no máximo 10 aparelhos por pessoa: ficam os mais recentes", async () => {
    for (let i = 1; i <= 12; i++) {
      expect((await registar(ana, { token: T(i) })).status).toBe(201);
      await new Promise((r) => setTimeout(r, 5));
    }
    const tokens = await tokensDe(ana);
    expect(tokens).toHaveLength(10);
    expect(tokens).not.toContain(T(1));
    expect(tokens).not.toContain(T(2));
    expect(tokens).toContain(T(12));
    // quem volta a registar um antigo põe-no outra vez como o mais recente
    await registar(ana, { token: T(3) });
    await registar(ana, { token: T(13) });
    expect(await tokensDe(ana)).toContain(T(3));
  });

  it("remover só apaga o aparelho da própria pessoa; responde sempre 204", async () => {
    await registar(ana, { token: T(1) });
    await registar(ana, { token: T(2) });
    await registar(rui, { token: T(3) });
    expect((await remover(ana, { token: T(1) })).status).toBe(204);
    expect((await remover(ana, { token: T(1) })).status).toBe(204); // já não existe
    expect((await remover(ana, { token: T(3) })).status).toBe(204); // é do Rui: não apaga
    expect(await tokensDe(ana)).toEqual([T(2)]);
    expect(await tokensDe(rui)).toEqual([T(3)]);
    expect((await remover(ana, {})).status).toBe(400);
    expect((await remover(ana, { token: 5 })).status).toBe(400);
  });

  it("limite de 30 registos por hora por pessoa", async () => {
    vi.stubEnv("RATE_LIMIT_DISABLED", "false");
    for (let i = 0; i < 30; i++)
      expect((await registar(ana, { token: T(i) })).status).toBeLessThan(429);
    expect((await registar(ana, { token: T(99) })).status).toBe(429);
    expect((await registar(rui, { token: T(98) })).status).toBe(201); // contador próprio
  });
});

describe("push quando há um convite novo", () => {
  it("o nutricionista convida: a paciente recebe, em todos os aparelhos dela", async () => {
    await registar(ana, { token: T(1), plataforma: "ios" });
    await registar(ana, { token: T(2), plataforma: "android" });
    await registar(nut, { token: T(9) });
    const chamadas = simularExpo();

    const r = await convidar(nut, ana);
    expect(r.status).toBe(201);
    await esperarPor(() => expect(chamadas).toHaveLength(1));

    const [c] = chamadas;
    expect(c.url).toBe("https://exp.host/--/api/v2/push/send");
    expect(c.mensagens.map((m) => m.to).sort()).toEqual([T(1), T(2)]);
    expect(c.mensagens[0]).toMatchObject({
      title: "Novo convite de vínculo",
      data: { tipo: "convite_vinculo", vinculo_id: r.corpo.id },
      sound: "default",
    });
    expect(c.mensagens[0].body).toContain("Nut");
    expect(c.mensagens[0].body).toContain("nutricionista");
    expect(JSON.stringify(c.mensagens)).not.toMatch(/@teste\.com|senha/);
    expect(c.headers.Authorization).toBeUndefined();
  });

  it("o usuário convida um nutricionista: ele recebe, e quem convidou não recebe nada", async () => {
    await registar(nut, { token: T(1) });
    await registar(ana, { token: T(2) });
    const chamadas = simularExpo();
    await convidar(ana, nut);
    await esperarPor(() => expect(chamadas).toHaveLength(1));
    expect(chamadas[0].mensagens.map((m) => m.to)).toEqual([T(1)]);
    expect(chamadas[0].mensagens[0].body).toContain("Ana");
    expect(chamadas[0].mensagens[0].body).toContain("acompanhado");
  });

  it("com EXPO_ACCESS_TOKEN envia o cabeçalho Authorization", async () => {
    vi.stubEnv("EXPO_ACCESS_TOKEN", "segredo-da-expo");
    await registar(ana, { token: T(1) });
    const chamadas = simularExpo();
    await convidar(nut, ana);
    await esperarPor(() => expect(chamadas).toHaveLength(1));
    expect(chamadas[0].headers.Authorization).toBe("Bearer segredo-da-expo");
  });

  it("sem aparelhos registados, ou com PUSH_DISABLED=true, não chama a Expo", async () => {
    const chamadas = simularExpo();
    expect((await convidar(nut, rui)).status).toBe(201); // Rui não tem aparelhos
    await registar(ana, { token: T(1) });
    vi.stubEnv("PUSH_DISABLED", "true");
    expect((await convidar(nut, ana)).status).toBe(201);
    await sossegar();
    expect(chamadas).toHaveLength(0);
  });

  it("só convites novos avisam: pedidos recusados e convites cruzados não", async () => {
    await registar(ana, { token: T(1) });
    await registar(nut, { token: T(2) });
    const chamadas = simularExpo();
    await convidar(nut, ana);
    await esperarPor(() => expect(chamadas).toHaveLength(1));

    expect((await convidar(nut, ana)).status).toBe(409); // repetido
    expect((await convidar(nut, outraNut)).status).toBe(404); // papel errado
    expect((await req("POST", "/vinculos", { token: nut.token, json: {} })).status).toBe(400);
    expect((await convidar(ana, nut)).status).toBe(200); // cruzado: fica ativo, não é convite novo
    await sossegar();
    expect(chamadas).toHaveLength(1);
  });

  it("uma falha da Expo nunca estraga o convite (rede em baixo, 500, resposta estranha)", async () => {
    await registar(ana, { token: T(1) });
    const erros = vi.spyOn(console, "error").mockImplementation(() => {});
    const cenarios = [
      () => new Error("rede em baixo"),
      () => ({ status: 500, corpo: { erro: "x" } }),
      () => ({ corpo: { nada: true } }),
      () => ({ corpo: "isto não é json {" }),
    ];
    for (const [i, cenario] of cenarios.entries()) {
      vi.restoreAllMocks();
      vi.spyOn(console, "error").mockImplementation(() => {});
      const chamadas = simularExpo(cenario);
      const rui2 = await criarUsuario(`Alvo${i}`);
      await registar(rui2, { token: T(50 + i) });
      const r = await convidar(nut, rui2);
      expect(r.status).toBe(201);
      await esperarPor(() => expect(chamadas).toHaveLength(1));
      await sossegar();
      expect(await Vinculo.findByPk(r.corpo.id)).not.toBeNull();
      expect(await tokensDe(rui2)).toEqual([T(50 + i)]); // falha geral não apaga aparelhos
    }
    expect(erros).toBeDefined();
  });

  it("DeviceNotRegistered apaga só esse aparelho; outros erros mantêm-no", async () => {
    await registar(ana, { token: T(1) });
    await registar(ana, { token: T(2) });
    await registar(ana, { token: T(3) });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const chamadas = simularExpo((mensagens) => ({
      data: mensagens.map((m) => {
        if (m.to === T(1))
          return { status: "error", message: "x", details: { error: "DeviceNotRegistered" } };
        if (m.to === T(2))
          return { status: "error", message: "y", details: { error: "MessageRateExceeded" } };
        return { status: "ok", id: "t" };
      }),
    }));
    await convidar(nut, ana);
    await esperarPor(() => expect(chamadas).toHaveLength(1));
    await esperarPor(async () => expect(await tokensDe(ana)).toEqual([T(2), T(3)]));
  });
});

describe("limpeza dos aparelhos", () => {
  it("terminar todas as sessões apaga os aparelhos de quem pediu (só dele)", async () => {
    await registar(ana, { token: T(1) });
    await registar(rui, { token: T(2) });
    expect((await req("POST", "/auth/logout-todos", { token: ana.token })).status).toBe(204);
    expect(await tokensDe(ana)).toEqual([]);
    expect(await tokensDe(rui)).toEqual([T(2)]);
  });

  it("apagar a conta apaga os aparelhos", async () => {
    await registar(ana, { token: T(1) });
    await registar(ana, { token: T(2) });
    await Usuario.destroy({ where: { id: ana.usuario.id } });
    expect(await Dispositivo.count()).toBe(0);
  });
});
