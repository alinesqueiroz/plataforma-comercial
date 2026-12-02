const $ = (id) => document.getElementById(id);
const msg = (t) => ($("msg").textContent = t);

async function mostrar() {
  const c = await chrome.storage.local.get(["url", "anon", "access_token", "cliente_id"]);
  $("url").value = c.url || "";
  $("anon").value = c.anon || "";
  if (!c.access_token) {
    $("secLogin").style.display = "block";
    $("secCliente").style.display = "none";
    return;
  }
  $("secLogin").style.display = "none";
  $("secCliente").style.display = "block";
  try {
    const { ok, dados, erro } = await new Promise((res) =>
      chrome.runtime.sendMessage({ tipo: "config" }, res));
    if (!ok) throw new Error(erro);
    const s = await chrome.storage.local.get(["url", "anon", "access_token"]);
    const r = await fetch(`${s.url}/rest/v1/clientes?select=id,nome,cor&ativo=eq.true&order=nome`, {
      headers: { apikey: s.anon, Authorization: `Bearer ${s.access_token}` },
    });
    const lista = await r.json();
    $("cliente").innerHTML = lista.map((x) => `<option value="${x.id}" data-cor="${x.cor}" ${x.id === c.cliente_id ? "selected" : ""}>${x.nome}</option>`).join("");
    if (dados.cliente_nome) msg(`Este navegador atende: ${dados.cliente_nome}`);
  } catch (e) {
    msg(String(e.message || e));
  }
}

$("entrar").onclick = async () => {
  const url = $("url").value.trim().replace(/\/$/, "");
  const anon = $("anon").value.trim();
  try {
    const r = await fetch(`${url}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { apikey: anon, "Content-Type": "application/json" },
      body: JSON.stringify({ email: $("email").value.trim(), password: $("senha").value }),
    });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error_description || d.msg || "Falha no login");
    await chrome.storage.local.set({
      url, anon, access_token: d.access_token, refresh_token: d.refresh_token, expira_em: Date.now() + d.expires_in * 1000,
    });
    msg("Entrou. Escolha o cliente deste navegador.");
    mostrar();
  } catch (e) {
    msg(String(e.message || e));
  }
};

$("salvar").onclick = async () => {
  const op = $("cliente").selectedOptions[0];
  if (!op) return;
  await chrome.storage.local.set({ cliente_id: op.value, cliente_nome: op.textContent, cliente_cor: op.dataset.cor });
  msg(`Salvo: este navegador atende ${op.textContent}. Recarregue o WhatsApp Web ou o Direct.`);
};

$("sair").onclick = async () => {
  await chrome.storage.local.remove(["access_token", "refresh_token", "expira_em"]);
  mostrar();
};

mostrar();
