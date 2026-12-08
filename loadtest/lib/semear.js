import bcrypt from "bcryptjs";
import { SENHA, DOMINIO } from "./ambiente.js";

// Enche a base de dados com dados de carga, pelos models. Devolve o que o teste precisa de saber.
export async function semear(conexao, { N_USUARIOS, N_INGREDIENTES, N_RECEITAS, N_CONSUMOS }) {
  const {
    Usuario,
    PerfilSaude,
    FonteDados,
    CategoriaIngrediente,
    Ingrediente,
    Receita,
    RegistoConsumo,
  } = conexao.models;

  const hash = await bcrypt.hash(SENHA, 10); // o mesmo custo que a produção; um só hash para todos

  const fonte = await FonteDados.create({ nome: "Tabela de carga", nivel_confianca: "alto" });
  const nomesCategorias = [
    "Cereais",
    "Frutas",
    "Legumes",
    "Leguminosas",
    "Laticínios",
    "Carnes",
    "Peixes",
    "Bebidas",
    "Doces",
    "Raízes",
  ];
  const categorias = await CategoriaIngrediente.bulkCreate(
    nomesCategorias.map((nome) => ({ nome })),
  );
  // mais fontes/categorias para a paginação ter páginas
  await FonteDados.bulkCreate(
    Array.from({ length: 60 }, (_, i) => ({ nome: `Fonte ${i}`, nivel_confianca: "medio" })),
  );
  await CategoriaIngrediente.bulkCreate(
    Array.from({ length: 80 }, (_, i) => ({ nome: `Categoria extra ${i}` })),
  );

  const palavras = [
    "Arroz",
    "Feijão",
    "Mandioca",
    "Banana",
    "Batata",
    "Milho",
    "Funge",
    "Pão",
    "Massa",
    "Maçã",
    "Cenoura",
    "Leite",
    "Ovo",
    "Peixe",
    "Frango",
  ];
  const estados = ["cru", "cozido"];
  const ingredientes = [];
  for (let i = 0; i < N_INGREDIENTES; i++) {
    ingredientes.push({
      nome_principal: `${palavras[i % palavras.length]} ${i}`,
      estado: estados[i % 2],
      carbo_100g: (i % 70) + 1,
      categoria_id: categorias[i % categorias.length].id,
      fonte_dados_id: fonte.id,
      status: "aprovado",
    });
  }
  const criados = [];
  for (let i = 0; i < ingredientes.length; i += 500) {
    criados.push(...(await Ingrediente.bulkCreate(ingredientes.slice(i, i + 500))));
  }
  console.log(`${criados.length} ingredientes.`);

  const usuarios = [];
  for (let i = 0; i < N_USUARIOS; i++) {
    const u = await Usuario.create({
      nome: `Carga${i}`,
      email: `carga${i}@${DOMINIO}`,
      senha_hash: hash,
      papel: "usuario",
      email_confirmado_em: new Date(),
    });
    await PerfilSaude.create({ usuario_id: u.id, meta_carbo_dia_g: 180 }).catch(() => {});
    usuarios.push(u);
  }
  console.log(`${usuarios.length} utilizadores.`);

  const receitas = [];
  for (let i = 0; i < N_RECEITAS; i++) {
    const dono = usuarios[i % usuarios.length];
    const r = await Receita.create({
      nome: `Receita de carga ${i}`,
      usuario_id: dono.id,
      num_porcoes: 2,
      publica: i % 4 !== 0,
    });
    for (let k = 0; k < 4; k++)
      await r.adicionarIngrediente(criados[(i * 7 + k) % criados.length].id, 50 + k * 25);
    receitas.push(r);
  }
  console.log(`${receitas.length} receitas.`);

  const refeicoes = ["pequeno_almoco", "almoco", "lanche", "jantar", "ceia"];
  const registos = [];
  const agora = Date.now();
  for (const u of usuarios) {
    for (let i = 0; i < N_CONSUMOS; i++) {
      registos.push({
        usuario_id: u.id,
        refeicao: refeicoes[i % 5],
        carbo_consumido_g: 20 + (i % 40),
        data_hora: new Date(agora - Math.floor(i / 5) * 86_400_000 - (i % 5) * 3_600_000),
      });
    }
  }
  for (let i = 0; i < registos.length; i += 500)
    await RegistoConsumo.bulkCreate(registos.slice(i, i + 500), { validate: false });
  console.log(`${registos.length} registos de consumo.`);

  return {
    senha: SENHA,
    emails: usuarios.map((u) => u.email),
    receitas_publicas: receitas.filter((r) => r.publica).map((r) => r.id),
    ingredientes: criados.slice(0, 200).map((i) => i.id),
  };
}
