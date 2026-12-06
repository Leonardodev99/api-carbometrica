import Vinculo from "../models/Vinculo.js";

// Usar DEPOIS do auth. O parâmetro indica qual parâmetro da rota tem o id do utilizador.

// Só o próprio utilizador (nem o admin passa): foto, senha.
export function soProprio(param = "id") {
  return (req, res, next) => {
    if (req.usuario?.id !== req.params[param]) {
      return res.status(403).json({ erro: "Só podes aceder aos teus próprios dados" });
    }
    return next();
  };
}

// O próprio utilizador ou um admin: ver, editar e apagar a conta, perfil de saúde.
export function proprioOuAdmin(param = "id") {
  return (req, res, next) => {
    const ehProprio = req.usuario?.id === req.params[param];
    if (!ehProprio && req.usuario?.papel !== "admin") {
      return res.status(403).json({ erro: "Sem permissão para aceder a estes dados" });
    }
    return next();
  };
}

// O próprio, um admin, ou um nutricionista com vínculo ATIVO com essa pessoa (perfil e metas).
// O papel vem de req.usuario (lido da base de dados em cada pedido): se o admin tirar o papel de
// nutricionista, o acesso acaba logo, mesmo com o vínculo ainda gravado.
export function proprioAdminOuNutricionistaVinculado(param = "id") {
  return async (req, res, next) => {
    const alvo = req.params[param];
    if (req.usuario?.id === alvo || req.usuario?.papel === "admin") return next();

    if (req.usuario?.papel === "nutricionista" && (await Vinculo.ativo(req.usuario.id, alvo))) {
      return next();
    }
    return res.status(403).json({ erro: "Sem permissão para aceder a estes dados" });
  };
}

// SÓ um nutricionista com vínculo ATIVO com essa pessoa (nem o próprio, nem o admin).
// Para dados que o paciente já vê pelas suas próprias rotas (ex.: /consumos) e que o nutricionista
// vinculado pode consultar em modo leitura.
export function soNutricionistaVinculado(param = "id") {
  return async (req, res, next) => {
    const alvo = req.params[param];
    if (req.usuario?.papel === "nutricionista" && (await Vinculo.ativo(req.usuario.id, alvo))) {
      return next();
    }
    return res.status(403).json({ erro: "Sem permissão para aceder a estes dados" });
  };
}
