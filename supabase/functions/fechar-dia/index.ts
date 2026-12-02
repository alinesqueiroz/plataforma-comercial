// Fechar o dia: transforma o Diário em relatório diário e registros prontos para o CRM do cliente.
import { claudeJSON, clienteDoUsuario, cors, horaBR, json } from "../_shared/comum.ts";

const MODELO = Deno.env.get("FECHAMENTO_MODEL") ?? "claude-haiku-5-5";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const sb = await clienteDoUsuario(req);
  if (!sb) return json({ erro: "não autenticado" }, 401);

  try {
    const { cliente_id, dia } = await req.json();
    if (!cliente_id || !dia) return json({ erro: "cliente_id e dia obrigatórios" }, 400);
    const ini = new Date(`${dia}T00:00:00-03:00`).toISOString();
    const fim = new Date(Date.parse(ini) + 86400e3).toISOString();

    const [{ data: cliente }, { data: eventos }, { data: novos }, { data: etapas }] = await Promise.all([
      sb.from("clientes").select("*").eq("id", cliente_id).single(),
      sb.from("eventos").select("*, leads(nome, contato, canal)").eq("cliente_id", cliente_id)
        .gte("criado_em", ini).lt("criado_em", fim).order("criado_em"),
      sb.from("leads").select("id").eq("cliente_id", cliente_id).gte("criado_em", ini).lt("criado_em", fim),
      sb.from("etapas").select("id, nome").eq("cliente_id", cliente_id),
    ]);
    if (!cliente) return json({ erro: "cliente não encontrado" }, 404);

    const conta = (tipo: string) => (eventos ?? []).filter((e: any) => e.tipo === tipo).length;
    const numeros = {
      leads_novos: novos?.length ?? 0,
      mensagens_enviadas: conta("mensagem_enviada"),
      tarefas_feitas: conta("tarefa_feita"),
      ligacoes: conta("ligou"),
      agendamentos: conta("agendou"),
      comparecimentos: conta("compareceu"),
      faltas: conta("faltou"),
      pagamentos: conta("pagou"),
      perdidos: conta("perdido"),
    };

    // Leads tocados no dia, com o estado atual de cada um.
    const idsLeads = [...new Set((eventos ?? []).map((e: any) => e.lead_id).filter(Boolean))];
    const { data: leads } = idsLeads.length
      ? await sb.from("leads").select("*").in("id", idsLeads)
      : { data: [] as any[] };
    const nomeEtapa = new Map((etapas ?? []).map((e: any) => [e.id, e.nome]));

    const diarioTxt = (eventos ?? []).filter((e: any) => e.tipo !== "mensagem_enviada")
      .map((e: any) => `${horaBR(e.criado_em)} [${e.tipo}] ${e.leads?.nome ?? e.leads?.contato ?? ""} ${e.detalhe ?? ""}`).join("\n");
    const leadsTxt = (leads ?? []).map((l: any) =>
      `- ${l.nome ?? "-"} | ${l.canal} ${l.contato} | etapa ${nomeEtapa.get(l.etapa_id) ?? "-"} | ${l.temperatura ?? "-"} | status ${l.status}\n  Resumo: ${l.resumo ?? "-"}\n  Próximo passo: ${l.proximo_passo ?? "-"}`
    ).join("\n");

    const sistema = `Você prepara o fechamento do dia comercial do cliente ${cliente.nome}. Escreva em português do Brasil, objetivo, sem travessão, sem elogios. Use só os dados fornecidos; não invente números nem acontecimentos.
Como o CRM deste cliente pede os registros: ${cliente.crm_instrucoes ?? "um registro por lead com nome, contato, etapa, resumo do dia e próximo passo"}.
Responda só com JSON válido.`;

    const usuario = `Dia: ${dia}
Números do dia (calculados pelo sistema, use exatamente estes): ${JSON.stringify(numeros)}

Diário (ações do vendedor):
${diarioTxt || "(sem ações registradas além de mensagens)"}

Leads trabalhados hoje:
${leadsTxt || "(nenhum)"}

Devolva:
{"relatorio": "relatório diário em markdown: números, destaques, gargalos e prioridades de amanhã",
 "registros": [{"lead": "nome", "contato": "...", "etapa": "...", "registro": "texto pronto para colar no CRM", "proximo_passo": "..."}]}`;

    let saida: any;
    let tokens = 0;
    if (Deno.env.get("ANTHROPIC_API_KEY")) {
      ({ saida, tokens } = await claudeJSON(MODELO, sistema, usuario, 6000));
    } else {
      // Modo sem IA: relatório montado com os números e o Diário, sem custo de API.
      const rotulos: Record<string, string> = {
        leads_novos: "Leads novos", mensagens_enviadas: "Mensagens enviadas", tarefas_feitas: "Tarefas feitas",
        ligacoes: "Ligações", agendamentos: "Agendamentos", comparecimentos: "Comparecimentos",
        faltas: "Faltas", pagamentos: "Pagamentos", perdidos: "Perdidos",
      };
      const linhas = Object.entries(numeros).map(([k, v]) => `- ${rotulos[k] ?? k}: ${v}`).join("\n");
      saida = {
        relatorio: `# Fechamento do dia ${dia} · ${cliente.nome}\n\n## Números\n${linhas}\n\n## Ações registradas\n${diarioTxt || "Sem ações além de mensagens."}\n\n_Relatório gerado sem IA. Com crédito na API do Claude, ele passa a trazer destaques, gargalos e prioridades de amanhã._`,
        registros: (leads ?? []).map((l: any) => {
          const acoes = [...new Set((eventos ?? []).filter((e: any) => e.lead_id === l.id).map((e: any) => e.tipo))].join(", ");
          return {
            lead: l.nome ?? l.contato, contato: l.contato, etapa: nomeEtapa.get(l.etapa_id) ?? "-",
            registro: `Canal: ${l.canal}. ${l.resumo ?? "Sem resumo."} Ações de hoje: ${acoes || "nenhuma"}.`,
            proximo_passo: l.proximo_passo ?? "",
          };
        }),
      };
    }

    const { data: fech, error } = await sb.from("fechamentos").upsert({
      cliente_id, dia, numeros, relatorio: saida.relatorio ?? "", registros_crm: saida.registros ?? [], status: "rascunho",
    }, { onConflict: "cliente_id,dia" }).select().single();
    if (error) throw error;

    return json({ fechamento: fech, tokens });
  } catch (e) {
    return json({ erro: String(e) }, 500);
  }
});
