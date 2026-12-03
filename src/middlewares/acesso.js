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
