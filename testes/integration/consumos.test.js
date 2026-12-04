import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import {
  iniciarServidor,
  criarCliente,
  limparBase,
  criarUsuario,
  criarCatalogo,
  fechar,
  Receita,
  // eslint-disable-next-line no-unused-vars
  ReceitaIngrediente,
  RegistoConsumo,
  UUID_INEXISTENTE,
} from "./helpers/ambiente.js";

let req, ana, rui, rPub, rPriv, rAna;

async function receita(autor, nome, extra = {}) {
  const r = await Receita.create({ nome, usuario_id: autor.usuario.id, num_porcoes: 2, ...extra });
  await req("POST", `/receitas/${r.id}/ingredientes`, {
    token: autor.token,
    json: { ingrediente_id: cat.arroz.id, quantidade: 200 },
  });
  return r;
}
let cat;

beforeAll(() => {
  req = criarCliente(iniciarServidor());
});
afterAll(fechar);
beforeEach(async () => {
  await limparBase();
  ana = await criarUsuario("Ana");
  rui = await criarUsuario("Rui");
  cat = await criarCatalogo();
  rPub = await receita(rui, "Pública do Rui", { publica: true });
  rPriv = await receita(rui, "Privada do Rui");
  rAna = await receita(ana, "Privada da Ana");
});

describe("criar", () => {
  it("exige refeição e (receita ou carbo)", async () => {
    expect(
      (await req("POST", "/consumos", { token: ana.token, json: { carbo_consumido_g: 10 } }))
        .status,
    ).toBe(400);
    expect(
      (await req("POST", "/consumos", { token: ana.token, json: { refeicao: "almoco" } })).status,
    ).toBe(400);
  });

  it("avulso: o dono vem do token, nunca do corpo", async () => {
    const r = await req("POST", "/consumos", {
      token: ana.token,
      json: { refeicao: "almoco", carbo_consumido_g: 30, usuario_id: rui.usuario.id },
    });
    expect(r.status).toBe(201);
    expect(r.corpo.registo.usuario_id).toBe(ana.usuario.id);
  });

  it("com receita pública de outro e com receita própria", async () => {
    const a = await req("POST", "/consumos", {
      token: ana.token,
      json: { refeicao: "jantar", receita_id: rPub.id, porcoes_consumidas: 1 },
    });
    expect(a.status).toBe(201);
    expect(Number(a.corpo.registo.carbo_consumido_g)).toBeGreaterThan(0);
    expect(
      (
        await req("POST", "/consumos", {
          token: ana.token,
          json: { refeicao: "lanche", receita_id: rAna.id },
        })
      ).status,
    ).toBe(201);
  });

  it("receita privada de outro ou inexistente → 404", async () => {
    expect(
      (
        await req("POST", "/consumos", {
          token: ana.token,
          json: { refeicao: "jantar", receita_id: rPriv.id },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await req("POST", "/consumos", {
          token: ana.token,
          json: { refeicao: "jantar", receita_id: UUID_INEXISTENTE },
        })
      ).status,
    ).toBe(404);
  });
});

describe("listar e resumo (só os meus)", () => {
  beforeEach(async () => {
    await req("POST", "/consumos", {
      token: ana.token,
      json: { refeicao: "almoco", carbo_consumido_g: 30 },
    });
    await req("POST", "/consumos", {
      token: ana.token,
      json: { refeicao: "jantar", carbo_consumido_g: 20 },
    });
    await req("POST", "/consumos", {
      token: rui.token,
      json: { refeicao: "ceia", carbo_consumido_g: 5 },
    });
  });

  it("a lista ignora ?usuario_id", async () => {
    const r = await req("GET", `/consumos?usuario_id=${rui.usuario.id}`, { token: ana.token });
    expect(r.corpo.total).toBe(2);
    expect(r.corpo.dados.every((x) => x.usuario_id === ana.usuario.id)).toBe(true);
  });

  it("filtro de refeição inválido → 400", async () => {
    expect((await req("GET", "/consumos?refeicao=xyz", { token: ana.token })).status).toBe(400);
  });

  it("resumo do dia soma só os meus", async () => {
    const r = await req("GET", "/consumos/resumo", { token: ana.token });
    expect(r.status).toBe(200);
    expect(r.corpo.total_dia_g).toBe(50);
    const outro = await req("GET", `/consumos/resumo?usuario_id=${ana.usuario.id}`, {
      token: rui.token,
    });
    expect(outro.corpo.total_dia_g).toBe(5);
  });

  it("data inválida no resumo → 400", async () => {
    expect((await req("GET", "/consumos/resumo?data=ontem", { token: ana.token })).status).toBe(
      400,
    );
  });
});

describe("ver, editar e apagar", () => {
  let registo;
  beforeEach(async () => {
    registo = (
      await req("POST", "/consumos", {
        token: ana.token,
        json: { refeicao: "almoco", carbo_consumido_g: 30 },
      })
    ).corpo.registo;
  });

  it("registo de outra pessoa → 404 (não revela que existe)", async () => {
    expect((await req("GET", `/consumos/${registo.id}`, { token: rui.token })).status).toBe(404);
    expect(
      (
        await req("PUT", `/consumos/${registo.id}`, {
          token: rui.token,
          json: { carbo_consumido_g: 1 },
        })
      ).status,
    ).toBe(404);
    expect((await req("DELETE", `/consumos/${registo.id}`, { token: rui.token })).status).toBe(404);
    expect(Number((await RegistoConsumo.findByPk(registo.id)).carbo_consumido_g)).toBe(30);
  });

  it("o dono edita (sem trocar o dono) e apaga", async () => {
    const e = await req("PUT", `/consumos/${registo.id}`, {
      token: ana.token,
      json: { carbo_consumido_g: 40, usuario_id: rui.usuario.id },
    });
    expect(e.status).toBe(200);
    expect(Number(e.corpo.carbo_consumido_g)).toBe(40);
    expect(e.corpo.usuario_id).toBe(ana.usuario.id);
    expect((await req("DELETE", `/consumos/${registo.id}`, { token: ana.token })).status).toBe(204);
    expect((await req("DELETE", `/consumos/${registo.id}`, { token: ana.token })).status).toBe(404);
  });
});

describe("o dia conta em Angola (UTC+1), não em UTC", () => {
  const registar = (data_hora, carbo, quem = ana) =>
    req("POST", "/consumos", {
      token: quem.token,
      json: { refeicao: "ceia", carbo_consumido_g: carbo, data_hora },
    });

  beforeEach(async () => {
    await registar("2026-12-01T22:30:00Z", 10); // 23:30 em Luanda, dia 01
    await registar("2026-12-01T23:30:00Z", 20); // 00:30 em Luanda, dia 02
    await registar("2026-12-02T22:59:59Z", 40); // 23:59:59 em Luanda, dia 02
    await registar("2026-12-02T23:00:00Z", 80); // 00:00:00 em Luanda, dia 03
  });

  const resumo = (data) => req("GET", `/consumos/resumo?data=${data}`, { token: ana.token });

  it("o resumo de cada dia só soma os registos desse dia em Luanda", async () => {
    expect((await resumo("2026-12-01")).corpo.total_dia_g).toBe(10);
    expect((await resumo("2026-12-02")).corpo.total_dia_g).toBe(60);
    expect((await resumo("2026-12-03")).corpo.total_dia_g).toBe(80);
  });

  it("o resumo devolve o dia pedido", async () => {
    expect((await resumo("2026-12-02")).corpo.data).toBe("2026-12-02");
  });

  it("a listagem por ?data= segue o mesmo corte", async () => {
    const r = await req("GET", "/consumos?data=2026-12-02", { token: ana.token });
    expect(r.corpo.total).toBe(2);
    expect(r.corpo.dados.map((x) => Number(x.carbo_consumido_g)).sort((a, b) => a - b)).toEqual([
      20, 40,
    ]);
  });

  it("o intervalo ?de=&ate= inclui o dia 'ate' inteiro (até 23:59:59 de Luanda)", async () => {
    const r = await req("GET", "/consumos?de=2026-12-02&ate=2026-12-02", { token: ana.token });
    expect(r.corpo.total).toBe(2);
    const dois = await req("GET", "/consumos?de=2026-12-01&ate=2026-12-02", { token: ana.token });
    expect(dois.corpo.total).toBe(3);
  });

  it("os registos do dia 02 aparecem só nesse dia (sem repetição)", async () => {
    const soma = [];
    for (const d of ["2026-12-01", "2026-12-02", "2026-12-03"]) {
      soma.push((await resumo(d)).corpo.registos.length);
    }
    expect(soma).toEqual([1, 2, 1]);
  });
});

describe("'hoje' é o dia de Luanda", () => {
  afterEach(() => vi.useRealTimers());

  it("às 23:30 UTC já é o dia seguinte: resumo por omissão e registo sem data_hora", async () => {
    // só o relógio (Date) é simulado; rede e temporizadores continuam reais
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-04T23:30:00Z"));
    const quem = await criarUsuario("Hoje");

    const antes = await req("GET", "/consumos/resumo", { token: quem.token });
    expect(antes.corpo.data).toBe("2026-12-05");
    expect(antes.corpo.total_dia_g).toBe(0);

    await req("POST", "/consumos", {
      token: quem.token,
      json: { refeicao: "ceia", carbo_consumido_g: 25 },
    });
    expect((await req("GET", "/consumos/resumo", { token: quem.token })).corpo.total_dia_g).toBe(
      25,
    );
    expect(
      (await req("GET", "/consumos/resumo?data=2026-12-04", { token: quem.token })).corpo
        .total_dia_g,
    ).toBe(0);
    expect(
      (await req("GET", "/consumos/resumo?data=2026-12-05", { token: quem.token })).corpo
        .total_dia_g,
    ).toBe(25);
  });
});
