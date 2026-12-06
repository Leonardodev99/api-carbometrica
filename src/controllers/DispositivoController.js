import Dispositivo, { tokenExpoValido } from "../models/Dispositivo.js";

function tratarErro(error, res) {
  if (error.name === "SequelizeValidationError") {
    return res
      .status(400)
      .json({ erro: "Dados inválidos", detalhes: error.errors.map((e) => e.message) });
  }
  console.error(error);
  return res.status(500).json({ erro: "Erro interno do servidor" });
}

class DispositivoController {
  // POST /users/me/dispositivos   { token, plataforma? }
  // A app chama isto depois do login (e sempre que o token mudar). Repetir é seguro.
  async registar(req, res) {
    try {
      const { token, plataforma } = req.body;
      if (!tokenExpoValido(token)) {
        return res.status(400).json({ erro: "token inválido (esperado um ExpoPushToken)" });
      }
      if (
        plataforma !== undefined &&
        plataforma !== null &&
        !["ios", "android"].includes(plataforma)
      ) {
        return res.status(400).json({ erro: "plataforma deve ser ios ou android" });
      }

      const { dispositivo, criado } = await Dispositivo.registar(
        req.usuario.id,
        token,
        plataforma ?? null,
      );
      await Dispositivo.limitar(req.usuario.id);

      return res.status(criado ? 201 : 200).json({
        id: dispositivo.id,
        plataforma: dispositivo.plataforma,
        atualizado_em: dispositivo.atualizado_em,
      });
    } catch (error) {
      return tratarErro(error, res);
    }
  }

  // DELETE /users/me/dispositivos   { token }
  // A app chama isto ao terminar sessão. Só apaga aparelhos da própria pessoa; responde 204 sempre.
  async remover(req, res) {
    try {
      const { token } = req.body ?? {};
      if (typeof token !== "string" || token === "") {
        return res.status(400).json({ erro: "token é obrigatório" });
      }
      await Dispositivo.destroy({ where: { token, usuario_id: req.usuario.id } });
      return res.status(204).send();
    } catch (error) {
      return tratarErro(error, res);
    }
  }
}

export default new DispositivoController();
