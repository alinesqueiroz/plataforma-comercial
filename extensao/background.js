// Fala com o Supabase em nome da extensão e renova o login quando expira.

async function cfg() {
  return chrome.storage.local.get(["url", "anon", "access_token", "refresh_token", "expira_em", "cliente_id"]);
}

async function token() {
  const c = await cfg();
  if (!c.access_token) throw new Error("Faça login no ícone da extensão");
  if (Date.now() < (c.expira_em || 0) - 60000) return c;
  const r = await fetch(`${c.url}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST",
    headers: { apikey: c.anon, "Content-Type": "application/json" },
    body: JSON.stringify({ refresh_token: c.refresh_token }),
  });
  if (!r.ok) throw new Error("Login expirou: entre de novo pelo ícone da extensão");
  const d = await r.json();
  const novo = { access_token: d.access_token, refresh_token: d.refresh_token, expira_em: Date.now() + d.expires_in * 1000 };
  await chrome.storage.local.set(novo);
  return { ...c, ...novo };
}

async function rest(caminho, { metodo = "GET", corpo } = {}) {
  const c = await token();
  const r = await fetch(`${c.url}/rest/v1/${caminho}`, {
    method: metodo,
    headers: {
      apikey: c.anon,
      Authorization: `Bearer ${c.access_token}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const txt = await r.text();
  if (!r.ok) throw new Error(txt);
  return txt ? JSON.parse(txt) : null;
}

chrome.runtime.onMessage.addListener((msg, _rem, responder) => {
  (async () => {
    const c = await cfg();
    switch (msg.tipo) {
      case "config":
        return { cliente_id: c.cliente_id, ...(await chrome.storage.local.get(["cliente_nome", "cliente_cor"])), logado: !!c.access_token };
      case "captura":
        return rest("rpc/registrar_captura", {
          metodo: "POST",
          corpo: { p_cliente: c.cliente_id, p_canal: msg.canal, p_contato: msg.contato, p_nome: msg.nome, p_mensagens: msg.mensagens },
        });
      case "evento":
        return rest("eventos", { metodo: "POST", corpo: { cliente_id: c.cliente_id, lead_id: msg.lead_id, tipo: msg.evento, detalhe: msg.detalhe ?? null } });
      case "tarefa":
        return rest(`tarefas?id=eq.${msg.id}`, { metodo: "PATCH", corpo: { status: msg.status, rascunho: msg.rascunho } });
      default:
        throw new Error("pedido desconhecido");
    }
  })().then((dados) => responder({ ok: true, dados }), (e) => responder({ ok: false, erro: String(e.message || e) }));
  return true;
});
