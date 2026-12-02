// Ronda: analisa em lote só as conversas que tiveram movimento (ou follow-up vencido)
// e devolve as tarefas do bloco, montadas a partir da biblioteca de estratégia.
import { claudeJSON, clienteDoUsuario, cors, horaBR, json } from "../_shared/comum.ts";

const MODELO = Deno.env.get("RONDA_MODEL") ?? "claude-sonnet-5-5";
const MAX_LEADS = 36;
const POR_CHAMADA = 12;
const MSGS_POR_LEAD = 25;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const sb = await clienteDoUsuario(req);
  if (!sb) return json({ erro: "não autenticado" }, 401);

  let rondaId: string | null = null;
  try {
    const { cliente_id, bloco } = await req.json();
    if (!cliente_id) return json({ erro: "cliente_id obrigatório" }, 400);

    const [{ data: cliente }, { data: etapas }, { data: modelos }, { data: leads }] = await Promise.all([
      sb.from("clientes").select("*").eq("id", cliente_id).single(),
      sb.from("etapas").select("*").eq("cliente_id", cliente_id).order("ordem"),
      sb.from("modelos").select("*").eq("cliente_id", cliente_id).eq("ativo", true),
      sb.from("leads").select("*").eq("cliente_id", cliente_id).eq("status", "aberto"),
    ]);
    if (!cliente) return json({ erro: "cliente não encontrado" }, 404);

    const agora = Date.now();
    const etapaPorId = new Map((etapas ?? []).map((e: any) => [e.id, e]));
    const etapaPorOrdem = new Map((etapas ?? []).map((e: any) => [e.ordem, e]));

    // Quem entra na ronda: conversa nova/movimentada, retomada vencida ou follow-up vencido.
    const candidatos = (leads ?? []).filter((l: any) => {
      const analisado = l.analisado_em ? Date.parse(l.analisado_em) : 0;
      if (!l.analisado_em) return true;
      if (l.ultima_captura && Date.parse(l.ultima_captura) > analisado) return true;
      if (l.retomar_em && Date.parse(l.retomar_em) <= agora) return true;
      const et: any = etapaPorId.get(l.etapa_id);
      const vend = l.ultima_msg_vendedor ? Date.parse(l.ultima_msg_vendedor) : 0;
      const ldd = l.ultima_msg_lead ? Date.parse(l.ultima_msg_lead) : 0;
      if (et?.followup_horas && vend > ldd && agora - vend > et.followup_horas * 3600e3 && analisado < vend + et.followup_horas * 3600e3) return true;
      return false;
    }).sort((a: any, b: any) => (Date.parse(b.ultima_msg_lead ?? "") || 0) - (Date.parse(a.ultima_msg_lead ?? "") || 0))
      .slice(0, MAX_LEADS);

    const { data: ronda } = await sb.from("rondas").insert({ cliente_id, bloco }).select().single();
    rondaId = ronda.id;

    if (candidatos.length === 0) {
      await sb.from("rondas").update({ concluida_em: new Date().toISOString(), visao_geral: "Nenhuma conversa com movimento desde a última ronda." }).eq("id", rondaId);
      return json({ ronda_id: rondaId, leads: 0, tarefas: 0, visao_geral: "Nenhuma conversa com movimento desde a última ronda." });
    }

    // Mensagens novas de cada lead (desde a última análise; se nunca analisado, as últimas).
    const ids = candidatos.map((l: any) => l.id);
    const { data: msgs } = await sb.from("mensagens").select("*").in("lead_id", ids).order("capturada_em");
    const msgsPorLead = new Map<string, any[]>();
    for (const m of msgs ?? []) {
      const lead: any = candidatos.find((l: any) => l.id === m.lead_id);
      if (lead?.analisado_em && Date.parse(m.capturada_em) <= Date.parse(lead.analisado_em)) continue;
      const arr = msgsPorLead.get(m.lead_id) ?? [];
      arr.push(m);
      msgsPorLead.set(m.lead_id, arr);
    }

    const refsModelo = new Map<string, any>();
    const bibliotecaTxt = (modelos ?? []).map((m: any, i: number) => {
      const ref = `M${i + 1}`;
      refsModelo.set(ref, m);
      const et: any = etapaPorId.get(m.etapa_id);
      return `[${ref}] (${m.tipo}${et ? `, etapa ${et.ordem}` : ""}, canal ${m.canal}) ${m.titulo}\n  Quando usar: ${m.gatilho ?? "-"}\n  Texto: ${m.texto}`;
    }).join("\n");

    const etapasTxt = (etapas ?? []).map((e: any) =>
      `${e.ordem}. ${e.nome}: objetivo ${e.objetivo ?? "-"}; sai da etapa quando ${e.criterio_saida ?? "-"}; follow-up após ${e.followup_horas ?? "-"} h`
    ).join("\n");

    const sistema = `Você é o assistente comercial que apoia um vendedor humano. Você nunca conversa com o lead: você lê as conversas, classifica cada lead e prepara a próxima ação e a mensagem pronta que o vendedor vai revisar e enviar.

Cliente: ${cliente.nome} (${cliente.nicho ?? ""})
Persona do vendedor neste cliente: ${cliente.persona ?? "não definida, escreva de forma neutra e cordial"}
Tom e regras de escrita: ${cliente.tom ?? "cordial, direto, frases curtas, português do Brasil, sem travessão"}

Etapas do funil:
${etapasTxt}

Biblioteca de estratégia do estrategista (siga à risca; use os modelos como base e adapte ao que o lead disse):
${bibliotecaTxt || "(biblioteca ainda vazia: use boas práticas de atendimento e qualificação)"}

Regras:
- A estratégia é do estrategista. Não invente oferta, preço, condição ou promessa que não esteja na biblioteca ou na conversa.
- Uma mensagem só por tarefa, completa, pronta para enviar.
- Prioridade 1 = lead quente esperando resposta; 5 = pode esperar.
- Se não há nada a fazer agora, use tarefa.tipo "nenhuma".
- Responda só com JSON válido, sem texto fora dele.`;

    const resultados: any[] = [];
    let tokens = 0;
    let visao = "";
    const temIA = !!Deno.env.get("ANTHROPIC_API_KEY");

    // Modo sem IA: tarefas por regras de horário e modelos da Biblioteca (sem custo de API).
    if (!temIA) {
      visao = "Modo sem IA: tarefas geradas por regras de horário e pelos modelos da Biblioteca. Coloque crédito na API do Claude para a análise completa das conversas.";
      const refDe = new Map<string, string>();
      refsModelo.forEach((m, ref) => refDe.set(m.id, ref));
      const modeloPara = (l: any, tipo: string) => (modelos ?? []).find((m: any) =>
        m.tipo === tipo && (!m.etapa_id || m.etapa_id === l.etapa_id) && (m.canal === "ambos" || m.canal === l.canal));
      const primeiroNome = (l: any) => String(l.nome ?? "").split(" ")[0];
      const preencher = (t: string | undefined, l: any) => String(t ?? "").replace(/\{nome\}/gi, primeiroNome(l));
      for (const l of candidatos as any[]) {
        const ldd = Date.parse(l.ultima_msg_lead ?? "") || 0;
        const vend = Date.parse(l.ultima_msg_vendedor ?? "") || 0;
        const et: any = etapaPorId.get(l.etapa_id) ?? (etapas ?? [])[0];
        const ultimas = (msgsPorLead.get(l.id) ?? []).slice(-3)
          .map((m: any) => `${m.autor === "lead" ? "Lead" : "Vendedor"}: ${m.texto}`).join(" | ");
        const resumo = ultimas ? `${l.resumo ? l.resumo + " " : ""}Últimas mensagens: ${ultimas}`.slice(-600) : l.resumo;
        let tarefa: any = { tipo: "nenhuma" };
        let prox = l.proximo_passo;
        if (ldd > vend) {
          const h = (agora - ldd) / 3600e3;
          const m: any = modeloPara(l, "abordagem") ?? modeloPara(l, "objecao");
          tarefa = {
            tipo: "responder", titulo: "Responder o lead",
            motivo: `Lead esperando resposta há ${h < 1 ? Math.round(h * 60) + " min" : Math.round(h) + " h"}${m ? "" : ". Biblioteca sem modelo para esta etapa"}`,
            rascunho: preencher(m?.texto, l), modelo_ref: m ? refDe.get(m.id) : null, prioridade: h < 1 ? 1 : 2,
          };
          prox = "Responder a última mensagem do lead";
        } else if (vend > ldd && et?.followup_horas && agora - vend > et.followup_horas * 3600e3) {
          const m: any = modeloPara(l, "followup");
          const nome = primeiroNome(l);
          tarefa = {
            tipo: "followup", titulo: "Fazer follow-up",
            motivo: `Sem resposta do lead desde ${horaBR(l.ultima_msg_vendedor)}`,
            rascunho: preencher(m?.texto, l) || `Oi${nome ? " " + nome : ""}, tudo bem? Passando para saber se ficou alguma dúvida.`,
            modelo_ref: m ? refDe.get(m.id) : null, prioridade: 3,
          };
          prox = "Retomar o contato";
        }
        resultados.push({ lead: l, r: { etapa_ordem: et?.ordem, temperatura: l.temperatura, resumo, proximo_passo: prox, retomar_em_horas: null, status: "aberto", tarefa } });
      }
    }

    for (let i = 0; temIA && i < candidatos.length; i += POR_CHAMADA) {
      const lote = candidatos.slice(i, i + POR_CHAMADA);
      const leadsTxt = lote.map((l: any, j: number) => {
        const et: any = etapaPorId.get(l.etapa_id);
        const novas = (msgsPorLead.get(l.id) ?? []).slice(-MSGS_POR_LEAD)
          .map((m: any) => `  ${horaBR(m.enviada_em ?? m.capturada_em)} ${m.autor === "lead" ? "LEAD" : "VENDEDOR"}: ${m.texto}`).join("\n");
        return `### L${i + j + 1}
Canal: ${l.canal} | Nome: ${l.nome ?? "-"} | Origem: ${l.origem ?? "-"}
Etapa atual: ${et ? `${et.ordem}. ${et.nome}` : "sem etapa"} | Temperatura: ${l.temperatura ?? "-"}
Última msg do lead: ${horaBR(l.ultima_msg_lead) || "-"} | Última msg do vendedor: ${horaBR(l.ultima_msg_vendedor) || "-"}
Resumo até agora: ${l.resumo ?? "(primeira análise)"}
Mensagens novas:
${novas || "  (nenhuma mensagem nova: avalie se cabe follow-up)"}`;
      }).join("\n\n");

      const usuario = `Agora: ${horaBR(new Date().toISOString())}. Bloco do dia: ${bloco ?? "-"}.

${leadsTxt}

Devolva:
{"visao_geral": "2 a 3 frases sobre oportunidades e gaps deste lote",
 "leads": [{"ref": "L1", "etapa_ordem": 2, "temperatura": "quente|morno|frio",
   "resumo": "resumo acumulado em até 4 frases, incorporando o resumo anterior",
   "proximo_passo": "uma frase",
   "retomar_em_horas": null,
   "status": "aberto|perdido",
   "tarefa": {"tipo": "responder|followup|confirmar|retomar|nenhuma", "titulo": "curto",
              "motivo": "por que agora", "rascunho": "mensagem pronta", "modelo_ref": "M1 ou null", "prioridade": 1}}]}`;

      const { saida, tokens: t } = await claudeJSON(MODELO, sistema, usuario);
      tokens += t;
      if (saida.visao_geral) visao += (visao ? " " : "") + saida.visao_geral;
      for (const r of saida.leads ?? []) {
        const idx = parseInt(String(r.ref ?? "").replace(/\D/g, ""), 10) - 1;
        const lead = candidatos[idx];
        if (lead) resultados.push({ lead, r });
      }
    }

    // Grava classificação, substitui tarefas antigas e cria as novas.
    let criadas = 0;
    const agoraIso = new Date().toISOString();
    for (const { lead, r } of resultados) {
      const etapa: any = etapaPorOrdem.get(Number(r.etapa_ordem));
      const upd: any = {
        temperatura: ["quente", "morno", "frio"].includes(r.temperatura) ? r.temperatura : lead.temperatura,
        resumo: r.resumo ?? lead.resumo,
        proximo_passo: r.proximo_passo ?? lead.proximo_passo,
        analisado_em: agoraIso,
        retomar_em: r.retomar_em_horas ? new Date(Date.now() + Number(r.retomar_em_horas) * 3600e3).toISOString() : null,
      };
      if (etapa) upd.etapa_id = etapa.id;
      if (r.status === "perdido") upd.status = "perdido";
      await sb.from("leads").update(upd).eq("id", lead.id);

      if (etapa && etapa.id !== lead.etapa_id) {
        await sb.from("eventos").insert({ cliente_id, lead_id: lead.id, tipo: "etapa", detalhe: `Ronda moveu para ${etapa.nome}` });
      }
      await sb.from("tarefas").update({ status: "substituida" }).eq("lead_id", lead.id).eq("status", "pendente");

      const t = r.tarefa;
      if (t && t.tipo && t.tipo !== "nenhuma" && r.status !== "perdido") {
        await sb.from("tarefas").insert({
          cliente_id, lead_id: lead.id, ronda_id: rondaId, tipo: t.tipo,
          titulo: t.titulo ?? "Próximo passo", motivo: t.motivo, rascunho: t.rascunho,
          modelo_id: refsModelo.get(t.modelo_ref)?.id ?? null,
          prioridade: Math.min(5, Math.max(1, Number(t.prioridade) || 3)),
        });
        criadas++;
      }
    }

    await sb.from("rondas").update({
      concluida_em: new Date().toISOString(), leads_analisados: resultados.length, visao_geral: visao, tokens,
    }).eq("id", rondaId);
    await sb.from("eventos").insert({ cliente_id, tipo: "ronda", detalhe: `${resultados.length} leads analisados, ${criadas} tarefas` });

    return json({ ronda_id: rondaId, leads: resultados.length, tarefas: criadas, visao_geral: visao, tokens });
  } catch (e) {
    if (rondaId) await sb.from("rondas").update({ erro: String(e), concluida_em: new Date().toISOString() }).eq("id", rondaId);
    return json({ erro: String(e) }, 500);
  }
});
