import { Op } from "sequelize";

// Apaga (ou só conta, com `simular`) as linhas de `Modelo` que cumprem `where`, aos poucos:
// um único DELETE enorme bloquearia a tabela. Cada lote repete as condições no DELETE, por isso
// uma linha que entretanto deixou de cumpri-las não é apagada. Devolve o número de linhas.
export async function apagarEmLotes(Modelo, where, { lote = 500, simular = false } = {}) {
  if (simular) return Modelo.count({ where });

  let apagadas = 0;
  for (;;) {
    const ids = (await Modelo.findAll({ where, attributes: ["id"], limit: lote })).map((x) => x.id);
    if (ids.length === 0) break;
    apagadas += await Modelo.destroy({ where: { ...where, id: { [Op.in]: ids } } });
    if (ids.length < lote) break;
  }
  return apagadas;
}
