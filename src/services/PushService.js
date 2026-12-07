import Dispositivo from "../models/Dispositivo.js";
import Usuario from "../models/Usuario.js";

// Notificações push pelo serviço da Expo (a app mobile é React Native + Expo).
// https://docs.expo.dev/push-notifications/sending-notifications/
//
//  - NUNCA lança erro nem atrasa a resposta: quem chama não espera e uma falha só vai para o log.
//  - Não escreve tokens nos logs.
//  - Se a Expo disser que o aparelho já não existe (DeviceNotRegistered), apaga o token.
//  - EXPO_ACCESS_TOKEN (opcional): obrigatório só se a "segurança reforçada" estiver ligada no projeto Expo.
//  - PUSH_DISABLED=true desliga o envio (desenvolvimento).
//
// Nota: a Expo devolve primeiro um "ticket" e só depois o "recibo" final. Aqui tratam-se os tickets;
// ver os recibos (a Expo recomenda cerca de 15 minutos depois) fica como melhoria futura.

export const URL_PUSH_EXPO = "https://exp.host/--/api/v2/push/send";
const TEMPO_MAXIMO_MS = 10_000;

export async function enviarPush(usuarioId, { titulo, corpo, dados = {} }) {
  if (process.env.PUSH_DISABLED === "true") return;

  try {
    const dispositivos = await Dispositivo.findAll({ where: { usuario_id: usuarioId } });
    if (dispositivos.length === 0) return;

    const mensagens = dispositivos.map((d) => ({
      to: d.token,
      title: titulo,
      body: corpo,
      data: dados,
      sound: "default",
    }));

    const resposta = await fetch(URL_PUSH_EXPO, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        ...(process.env.EXPO_ACCESS_TOKEN && {
          Authorization: `Bearer ${process.env.EXPO_ACCESS_TOKEN}`,
        }),
      },
      body: JSON.stringify(mensagens),
      signal: AbortSignal.timeout(TEMPO_MAXIMO_MS),
    });

    if (!resposta.ok) {
      console.error(`Push: a Expo respondeu ${resposta.status}`);
      return;
    }

    // os tickets vêm pela mesma ordem das mensagens
    const { data: tickets } = await resposta.json();
    if (!Array.isArray(tickets)) return;

    const mortos = dispositivos
      .filter(
        (_, i) =>
          tickets[i]?.status === "error" && tickets[i]?.details?.error === "DeviceNotRegistered",
      )
      .map((d) => d.id);
    if (mortos.length > 0) await Dispositivo.destroy({ where: { id: mortos } });

    const outrosErros = tickets.filter(
      (t) => t?.status === "error" && t?.details?.error !== "DeviceNotRegistered",
    );
    if (outrosErros.length > 0) {
      console.error(
        `Push: ${outrosErros.length} erro(s) da Expo (${outrosErros[0]?.details?.error ?? "desconhecido"})`,
      );
    }
  } catch (error) {
    console.error("Push: falha ao enviar:", error.message);
  }
}

// Convite novo: avisa quem o recebeu. Não espera pelo envio.
export function notificarConvite({ convite, destinatarioId, remetente, papelDoRemetente }) {
  const quem =
    papelDoRemetente === "nutricionista"
      ? "quer acompanhar-te como nutricionista"
      : "pediu para ser acompanhado(a) por ti";
  return enviarPush(destinatarioId, {
    titulo: "Novo convite de vínculo",
    corpo: `${remetente.nome} ${quem}.`,
    dados: { tipo: "convite_vinculo", vinculo_id: convite.id },
  });
}

// ---- avisos sobre o vínculo (aceite, recusado, terminado) ----------------------------------
// Nunca levam email nem dados de saúde; só o nome de quem fez a ação (como o convite).
// "cancelado" (quem convidou retira o convite) não avisa ninguém: o convite desaparece sem ruído.
const TEXTOS_VINCULO = {
  aceite: { titulo: "Convite aceite", corpo: (nome) => `${nome} aceitou o teu convite.` },
  recusado: { titulo: "Convite recusado", corpo: (nome) => `${nome} recusou o teu convite.` },
  terminado: {
    titulo: "Vínculo terminado",
    corpo: (nome) => `${nome} terminou o vínculo contigo.`,
  },
};

export const TIPOS_VINCULO_COM_PUSH = Object.keys(TEXTOS_VINCULO);

// Avisa a outra parte. Quem fez a ação nunca é avisado (destinatário = ator → nada).
export function notificarVinculo({ tipo, vinculoId, destinatarioId, ator }) {
  const texto = TEXTOS_VINCULO[tipo];
  if (!texto || !destinatarioId || destinatarioId === ator.id) return Promise.resolve();
  return enviarPush(destinatarioId, {
    titulo: texto.titulo,
    corpo: texto.corpo(ator.nome),
    dados: { tipo: `vinculo_${tipo}`, vinculo_id: vinculoId },
  });
}

// ---- avisos da moderação de receitas --------------------------------------------------------
// A autora é avisada quando a receita é ocultada ou restaurada. O motivo NÃO vai no push (aparece
// no ecrã bloqueado): a app mostra-o em `moderacao.motivo` quando a autora abre a receita.
export function notificarModeracao({ tipo, receita, adminId }) {
  if (receita.usuario_id === adminId) return Promise.resolve(); // o admin moderou a sua própria receita
  const ocultada = tipo === "ocultada";
  return enviarPush(receita.usuario_id, {
    titulo: ocultada ? "Receita ocultada" : "Receita restaurada",
    corpo: ocultada
      ? `A tua receita "${receita.nome}" foi ocultada pela moderação. Abre a app para ver o motivo.`
      : `A tua receita "${receita.nome}" voltou a ser pública.`,
    dados: { tipo: `receita_${tipo}`, receita_id: receita.id },
  });
}

// Denúncia nova: avisa todos os admins (um aviso por receita, não por denúncia; ver o controller).
// Não leva o motivo nem quem denunciou.
export async function notificarDenuncia({ receita }) {
  try {
    const admins = await Usuario.findAll({ where: { papel: "admin" }, attributes: ["id"] });
    await Promise.all(
      admins.map((a) =>
        enviarPush(a.id, {
          titulo: "Receita denunciada",
          corpo: `A receita "${receita.nome}" foi denunciada e espera revisão.`,
          dados: { tipo: "denuncia_nova", receita_id: receita.id },
        }),
      ),
    );
  } catch (error) {
    console.error("Push: falha ao avisar os admins:", error.message);
  }
}
