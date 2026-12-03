import Receita from "../models/Receita.js";

// Usar DEPOIS do auth. Só deixa passar o autor da receita e guarda-a em req.receita.
//  - receita inexistente, ou privada de outra pessoa → 404 (não revela que existe)
//  - receita pública de outra pessoa → 403 (pode vê-la, mas não alterá-la)
// Nas rotas de upload vai antes do multer: pedidos recusados não gravam ficheiros.
export default async function carregarReceitaDoAutor(req, res, next) {
  try {
    const receita = await Receita.findByPk(req.params.id);
    const ehAutor = receita?.usuario_id === req.usuario.id;

    if (!receita || (!receita.publica && !ehAutor)) {
      return res.status(404).json({ erro: "Receita não encontrada" });
    }
    if (!ehAutor) {
      return res.status(403).json({ erro: "Só o autor da receita pode alterá-la" });
    }

    req.receita = receita;
    return next();
  } catch (error) {
    console.error(error);
    return res.status(500).json({ erro: "Erro interno do servidor" });
  }
}
