// Usar DEPOIS do auth: router.post("/x", auth, exigirPapel("admin"), ...)
export default function exigirPapel(...papeis) {
  return (req, res, next) => {
    if (!req.usuario || !papeis.includes(req.usuario.papel)) {
      return res.status(403).json({
        erro: `Acesso reservado a: ${papeis.join(" ou ")}`,
      });
    }
    return next();
  };
}
