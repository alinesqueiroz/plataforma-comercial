import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const $app = document.getElementById("app");
const TZ = "America/Sao_Paulo";

// ---------------------------------------------------------------- utilidades
const E = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const hojeISO = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });
const inicioDoDia = (dia = hojeISO()) => new Date(`${dia}T00:00:00-03:00`).toISOString();
const hora = (d) => (d ? new Date(d).toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }) : "");
const dataHora = (d) => (d ? new Date(d).toLocaleString("pt-BR", { timeZone: TZ, dateStyle: "short", timeStyle: "short" }) : "");
const ms = (d) => (d ? Date.parse(d) : 0);
const durTxt = (seg) => {
  if (seg == null || isNaN(seg)) return "-";
  const m = Math.round(seg / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h} h ${m % 60} min` : `${Math.floor(h / 24)} dias`;
};
const toast = (msg) => {
  const t = document.createElement("div");
  t.className = "toast";
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2600);
};
const copiar = async (txt) => { await navigator.clipboard.writeText(txt ?? ""); toast("Copiado"); };

// ---------------------------------------------------------------- estado
const st = {
  perfil: null,
  clientes: [],
  etapas: [],
  blocos: [],
  cliente: new URLSearchParams(location.search).get("cliente") || localStorage.getItem("cliente") || "todos",
  aba: localStorage.getItem("aba") || "fila",
  verMensagens: false,
};
const estrategista = () => st.perfil?.papel === "estrategista";
const cli = (id) => st.clientes.find((c) => c.id === id) || {};
const chip = (id) => `<span class="chip" style="background:${E(cli(id).cor || "#555")}">${E(cli(id).nome || "?")}</span>`;
const escopo = () => (st.cliente === "todos" ? st.clientes : st.clientes.filter((c) => c.id === st.cliente));
const idsEscopo = () => escopo().map((c) => c.id);
const etapasDe = (clienteId) => st.etapas.filter((e) => e.cliente_id === clienteId).sort((a, b) => a.ordem - b.ordem);
const etapa = (id) => st.etapas.find((e) => e.id === id);

function blocoAtual() {
  const agora = new Date().toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });
  return st.blocos.find((b) => agora >= b.inicio.slice(0, 5) && agora < b.fim.slice(0, 5)) || null;
}

// ---------------------------------------------------------------- login
async function iniciar() {
  const { data } = await sb.auth.getSession();
  if (!data.session) return telaLogin();
  const { data: perfil } = await sb.from("perfis").select("*").eq("id", data.session.user.id).maybeSingle();
  if (!perfil) {
    $app.innerHTML = `<div class="login card"><b>Usuário sem perfil.</b><p class="mut">Peça ao estrategista para cadastrar você na tabela perfis.</p><button class="btn" id="sair">Sair</button></div>`;
    document.getElementById("sair").onclick = async () => { await sb.auth.signOut(); location.reload(); };
    return;
  }
  st.perfil = perfil;
  await recarregarBase();
  // Cliente pela URL pode vir por nome (ex.: ?cliente=Lucas)
  if (st.cliente !== "todos" && !st.clientes.some((c) => c.id === st.cliente)) {
    const achado = st.clientes.find((c) => c.nome.toLowerCase().startsWith(st.cliente.toLowerCase()));
    st.cliente = achado ? achado.id : "todos";
  }
  render();
  setInterval(() => {
    if (st.aba === "fila" && !document.activeElement?.matches("textarea,input,select")) render();
  }, 60000);
}

async function recarregarBase() {
  const [c, e, b] = await Promise.all([
    sb.from("clientes").select("*").eq("ativo", true).order("nome"),
    sb.from("etapas").select("*").order("ordem"),
    sb.from("blocos").select("*").order("ordem"),
  ]);
  st.clientes = c.data || [];
  st.etapas = e.data || [];
  st.blocos = b.data || [];
}

function telaLogin() {
  $app.innerHTML = `
  <div class="login card">
    <h2>Plataforma Comercial</h2>
    <p><input id="email" type="email" placeholder="E-mail"></p>
    <p><input id="senha" type="password" placeholder="Senha"></p>
    <button class="btn pri" id="entrar">Entrar</button>
    <p class="mut" id="msg"></p>
  </div>`;
  document.getElementById("entrar").onclick = async () => {
    const { error } = await sb.auth.signInWithPassword({
      email: document.getElementById("email").value.trim(),
      password: document.getElementById("senha").value,
    });
    if (error) document.getElementById("msg").textContent = error.message;
    else iniciar();
  };
}

// ---------------------------------------------------------------- casca
const ABAS = [
  ["fila", "Próximo passo"],
  ["leads", "Funil"],
  ["diario", "Diário"],
  ["fechamento", "Fechar o dia"],
  ["painel", "Painel"],
  ["biblioteca", "Biblioteca"],
];

async function render() {
  const b = blocoAtual();
  const corTopo = st.cliente === "todos" ? "#111827" : cli(st.cliente).cor;
  $app.innerHTML = `
  <header style="background:${E(corTopo)}">
    <h1>Comercial</h1>
    <select id="selCliente">
      <option value="todos">Todos os clientes</option>
      ${st.clientes.map((c) => `<option value="${c.id}" ${c.id === st.cliente ? "selected" : ""}>${E(c.nome)}</option>`).join("")}
    </select>
    <nav>${ABAS.map(([k, n]) => `<button data-aba="${k}" class="${st.aba === k ? "ativo" : ""}">${n}</button>`).join("")}</nav>
    <div class="direita"><span>${b ? `Bloco: <b>${E(b.nome)}</b>` : "Fora do horário"}</span><span>${E(st.perfil.nome)}</span><button class="btn" id="sair">Sair</button></div>
  </header>
  <main id="conteudo"><p class="mut">Carregando...</p></main>`;
  document.getElementById("selCliente").onchange = (ev) => {
    st.cliente = ev.target.value;
    localStorage.setItem("cliente", st.cliente);
    render();
  };
  document.querySelectorAll("nav button").forEach((bt) => (bt.onclick = () => {
    st.aba = bt.dataset.aba;
    localStorage.setItem("aba", st.aba);
    render();
  }));
  document.getElementById("sair").onclick = async () => { await sb.auth.signOut(); location.reload(); };
  const views = { fila: viewFila, leads: viewLeads, diario: viewDiario, fechamento: viewFechamento, painel: viewPainel, biblioteca: viewBiblioteca };
  try {
    await views[st.aba]();
  } catch (e) {
    document.getElementById("conteudo").innerHTML = `<div class="card alerta">Erro: ${E(e.message || e)}</div>`;
  }
}

const $c = () => document.getElementById("conteudo");
const precisaCliente = (txt) => {
  $c().innerHTML = `<div class="card">Escolha um cliente no topo para ${txt}.</div>`;
};

// ---------------------------------------------------------------- ações comuns
async function registrarEvento(clienteId, leadId, tipo, detalhe = null) {
  const { error } = await sb.from("eventos").insert({ cliente_id: clienteId, lead_id: leadId, tipo, detalhe });
  if (error) return toast(error.message);
  toast(`Registrado: ${tipo}`);
}

async function acaoLead(acao, clienteId, leadId) {
  if (acao === "retomar") {
    const h = prompt("Retomar em quantas horas?", "24");
    if (!h) return;
    await sb.from("leads").update({ retomar_em: new Date(Date.now() + Number(h) * 3600e3).toISOString() }).eq("id", leadId);
    return registrarEvento(clienteId, leadId, "retomar", `em ${h} h`);
  }
  let detalhe = null;
  if (acao === "agendou") detalhe = prompt("Data e hora do agendamento (opcional):", "") || null;
  if (acao === "perdido") detalhe = prompt("Motivo da perda (opcional):", "") || null;
  if (acao === "pagou") detalhe = prompt("Valor ou observação (opcional):", "") || null;
  return registrarEvento(clienteId, leadId, acao, detalhe);
}

const botoesEvento = (clienteId, leadId) =>
  ["ligou", "agendou", "compareceu", "faltou", "pagou", "retomar", "perdido"]
    .map((a) => `<button class="btn" data-acao="evento" data-tipo="${a}" data-cli="${clienteId}" data-lead="${leadId}">${a[0].toUpperCase() + a.slice(1)}</button>`).join("");

function linkConversa(lead, texto) {
  if (lead.canal === "whatsapp") {
    const tel = String(lead.contato).replace(/\D/g, "");
    return tel ? `https://web.whatsapp.com/send?phone=${tel}&text=${encodeURIComponent(texto || "")}` : null;
  }
  return /^\d+$/.test(lead.contato) ? `https://www.instagram.com/direct/t/${lead.contato}/` : `https://ig.me/m/${lead.contato}`;
}

// Delegação de cliques usada em várias telas
document.addEventListener("click", async (ev) => {
  const el = ev.target.closest("[data-acao]");
  if (!el) return;
  const d = el.dataset;
  if (d.acao === "evento") return acaoLead(d.tipo, d.cli, d.lead);
  if (d.acao === "copiar") return copiar(document.getElementById(d.alvo)?.value ?? d.texto);
  if (d.acao === "abrir") {
    const texto = document.getElementById(`r-${d.tarefa}`)?.value ?? "";
    const { data: lead } = await sb.from("leads").select("*").eq("id", d.lead).single();
    const url = linkConversa(lead, texto);
    if (lead.canal === "instagram") await copiar(texto);
    if (url) window.open(url, `${lead.canal}_${lead.cliente_id}`);
    else toast("Lead sem telefone: use a extensão para inserir o texto");
    return;
  }
  if (d.acao === "tarefa") {
    const texto = document.getElementById(`r-${d.tarefa}`)?.value;
    const { error } = await sb.from("tarefas").update({ status: d.status, rascunho: texto }).eq("id", d.tarefa);
    if (error) return toast(error.message);
    el.closest(".card")?.remove();
    toast(d.status === "feita" ? "Feita" : "Pulada");
  }
});

// ---------------------------------------------------------------- Próximo passo (fila)
async function viewFila() {
  const ids = idsEscopo();
  const [{ data: leads }, { data: tarefas }, { data: rondas }] = await Promise.all([
    sb.from("leads").select("*").in("cliente_id", ids).eq("status", "aberto"),
    sb.from("tarefas").select("*, leads(id, nome, contato, canal, temperatura, resumo)").in("cliente_id", ids).eq("status", "pendente")
      .order("prioridade").order("criado_em", { ascending: false }),
    sb.from("rondas").select("*").in("cliente_id", ids).gte("iniciada_em", inicioDoDia()).order("iniciada_em", { ascending: false }),
  ]);
  const agora = Date.now();
  const hoje = hojeISO();
  const tarefasHoje = (tarefas || []).filter((t) => !t.para_dia || t.para_dia <= hoje);
  const agendadas = (tarefas || []).filter((t) => t.para_dia && t.para_dia > hoje)
    .sort((a, b) => a.para_dia.localeCompare(b.para_dia) || a.prioridade - b.prioridade);
  const comTarefa = new Set((tarefas || []).map((t) => t.lead_id));

  // Alertas sem IA: só regras de horário
  const alertas = [];
  for (const l of leads || []) {
    const ldd = ms(l.ultima_msg_lead), vend = ms(l.ultima_msg_vendedor);
    const nome = E(l.nome || l.contato);
    if (ldd && ldd > vend) {
      const min = (agora - ldd) / 60000;
      alertas.push({ peso: min > 15 ? 0 : 1, cls: min > 15 ? "alerta" : "aviso", l, txt: `<b>${nome}</b> esperando resposta há ${durTxt((agora - ldd) / 1000)}` });
    } else if (l.retomar_em && ms(l.retomar_em) <= agora) {
      alertas.push({ peso: 2, cls: "aviso", l, txt: `<b>${nome}</b>: hora de retomar` });
    } else {
      const et = etapa(l.etapa_id);
      if (et?.followup_horas && vend > ldd && agora - vend > et.followup_horas * 3600e3 && !comTarefa.has(l.id)) {
        alertas.push({ peso: 3, cls: "aviso", l, txt: `<b>${nome}</b>: follow-up vencido (${et.nome})` });
      }
    }
  }
  alertas.sort((a, b) => a.peso - b.peso);
  const b = blocoAtual();
  const ultRonda = (rondas || [])[0];

  $c().innerHTML = `
  <div class="card linha">
    <div style="flex:1">
      <b>${b ? `${E(b.nome)}: ${E(b.foco || "")}` : "Fora dos blocos do dia"}</b>
      <div class="mut">${ultRonda ? `Última ronda ${hora(ultRonda.iniciada_em)}${ultRonda.visao_geral ? `: ${E(ultRonda.visao_geral)}` : ""}` : "Nenhuma ronda hoje ainda."}</div>
    </div>
    <button class="btn" id="novaTarefa">+ Nova tarefa</button>
    <button class="btn pri" id="ronda">${st.cliente === "todos" ? "Fazer ronda de todos" : "Fazer ronda"}</button>
  </div>
  <div id="formTarefa"></div>
  <h2>Alertas agora (${alertas.length})</h2>
  ${alertas.length ? alertas.slice(0, 30).map((a) => `
    <div class="card ${a.cls} linha">${chip(a.l.cliente_id)} <span>${a.txt}</span>
      <span class="mut">${a.l.canal === "instagram" ? "Direct" : "WhatsApp"} · navegador ${E(cli(a.l.cliente_id).nome)}</span></div>`).join("")
    : `<div class="card mut">Nada esperando resposta.</div>`}
  <h2>Tarefas do bloco (${tarefasHoje.length})</h2>
  ${tarefasHoje.map(cardTarefa).join("") || `<div class="card mut">Sem tarefas pendentes. Faça uma ronda para gerar as próximas.</div>`}
  ${agendadas.length ? `<h2>Agendadas (${agendadas.length})</h2>
  <p class="mut">Passam sozinhas para "Tarefas do bloco" no dia marcado.</p>
  ${agendadas.map(cardTarefa).join("")}` : ""}`;

  document.getElementById("novaTarefa").onclick = () => formNovaTarefa();

  document.getElementById("ronda").onclick = async (ev) => {
    const bt = ev.target;
    bt.disabled = true;
    const resumo = [];
    for (const c of escopo()) {
      bt.textContent = `Ronda: ${c.nome}...`;
      const { data, error } = await sb.functions.invoke("ronda", { body: { cliente_id: c.id, bloco: b?.nome ?? null } });
      resumo.push(`${c.nome}: ${error ? "erro" : `${data.leads} leads, ${data.tarefas} tarefas`}`);
    }
    toast(resumo.join(" · "));
    render();
  };
}

function cardTarefa(t) {
  const l = t.leads || {};
  const canal = l.canal === "instagram" ? "Direct" : "WhatsApp";
  return `
  <div class="card">
    <div class="linha">
      ${chip(t.cliente_id)}
      <b>P${t.prioridade} · ${E(t.titulo)}</b>
      <span>${E(l.nome || l.contato || "")}</span>
      <span class="mut">${canal}</span>
      ${l.temperatura ? `<span class="t-${l.temperatura}">${l.temperatura}</span>` : ""}
      ${t.para_dia ? `<span class="mut" style="margin-left:auto">Para ${dataBR(t.para_dia)}</span>` : ""}
    </div>
    ${t.motivo ? `<div class="mut" style="margin:6px 0">${E(t.motivo)}</div>` : ""}
    <textarea id="r-${t.id}">${E(t.rascunho)}</textarea>
    <div class="linha" style="margin-top:6px">
      <button class="btn pri" data-acao="abrir" data-tarefa="${t.id}" data-lead="${t.lead_id}">${l.canal === "instagram" ? "Copiar e abrir Direct" : "Abrir com texto"}</button>
      <button class="btn" data-acao="copiar" data-alvo="r-${t.id}">Copiar</button>
      <button class="btn ok" data-acao="tarefa" data-status="feita" data-tarefa="${t.id}">Feita</button>
      <button class="btn" data-acao="tarefa" data-status="pulada" data-tarefa="${t.id}">Pular</button>
      <span style="flex:1"></span>
      ${botoesEvento(t.cliente_id, t.lead_id)}
    </div>
  </div>`;
}

// ---------------------------------------------------------------- Nova tarefa (manual)
const dataBR = (iso) => (iso ? iso.split("-").reverse().join("/") : "");
const amanhaISO = () => {
  const d = new Date(`${hojeISO()}T12:00:00-03:00`);
  d.setDate(d.getDate() + 1);
  return d.toLocaleDateString("en-CA", { timeZone: TZ });
};
// Telefone no formato que a extensão grava: só dígitos, com 55 na frente
const normContato = (canal, txt) => {
  const v = String(txt || "").trim();
  if (canal !== "whatsapp") return v.replace(/^@/, "");
  const d = v.replace(/\D/g, "");
  return d.length === 10 || d.length === 11 ? `55${d}` : d;
};

async function garantirLead(clienteId, canal, contato, nome, temperatura) {
  const { data: achado, error: e1 } = await sb.from("leads").select("id, nome, temperatura")
    .eq("cliente_id", clienteId).eq("canal", canal).eq("contato", contato).maybeSingle();
  if (e1) throw e1;
  if (achado) {
    const upd = {};
    if (nome && !achado.nome) upd.nome = nome;
    if (temperatura) upd.temperatura = temperatura;
    if (Object.keys(upd).length) await sb.from("leads").update(upd).eq("id", achado.id);
    return achado.id;
  }
  const { data: novo, error: e2 } = await sb.from("leads")
    .insert({ cliente_id: clienteId, canal, contato, nome: nome || null, temperatura: temperatura || null })
    .select("id").single();
  if (e2) throw e2;
  return novo.id;
}

async function criarTarefa(clienteId, canal, item, paraDia) {
  const contato = normContato(canal, item.contato);
  if (!contato) throw new Error("Falta o contato");
  const temp = ["quente", "morno", "frio"].includes(item.temperatura) ? item.temperatura : null;
  const leadId = await garantirLead(clienteId, canal, contato, item.nome, temp);
  const prio = Math.min(5, Math.max(1, Number(item.prioridade) || 3));
  const { error } = await sb.from("tarefas").insert({
    cliente_id: clienteId, lead_id: leadId, tipo: "manual",
    titulo: item.titulo || "Follow-up", motivo: item.motivo || null, rascunho: item.rascunho || null,
    prioridade: prio, para_dia: paraDia || null,
  });
  if (error) throw error;
}

// Formato da lista: cada tarefa começa com uma linha
//   contato | nome | título | temperatura | prioridade | contexto
// as linhas seguintes são a mensagem; uma linha com --- separa as tarefas
function lerLista(txt) {
  return String(txt || "").split(/^\s*---\s*$/m).map((bloco) => {
    const linhas = bloco.replace(/^\s*\n/, "").replace(/\s+$/, "").split("\n");
    if (!linhas[0]?.trim()) return null;
    const [contato, nome, titulo, temperatura, prioridade, ...ctx] = linhas[0].split("|").map((x) => x.trim());
    return { contato, nome, titulo, temperatura: (temperatura || "").toLowerCase(), prioridade, motivo: ctx.join(" | "), rascunho: linhas.slice(1).join("\n").trim() };
  }).filter(Boolean);
}

function formNovaTarefa() {
  const box = document.getElementById("formTarefa");
  if (box.innerHTML) { box.innerHTML = ""; return; }
  const clientesOpc = escopo();
  box.innerHTML = `
  <div class="card" style="border:2px solid var(--pri)">
    <div class="linha" style="margin-bottom:8px">
      <button class="btn pri" data-modo="uma">Uma tarefa</button>
      <button class="btn" data-modo="lista">Colar lista</button>
    </div>
    <div class="grade">
      <label>Cliente<select class="campo" id="ntCliente">${clientesOpc.map((c) => `<option value="${c.id}">${E(c.nome)}</option>`).join("")}</select></label>
      <label>Canal<select class="campo" id="ntCanal"><option value="whatsapp">WhatsApp</option><option value="instagram">Instagram</option></select></label>
      <label>Para o dia<input type="date" id="ntDia" value="${amanhaISO()}"></label>
    </div>
    <div id="ntUma" style="margin-top:8px">
      <div class="grade">
        <label>WhatsApp ou @ do lead<input id="ntContato" placeholder="99 98426-6653"></label>
        <label>Nome<input id="ntNome" placeholder="Opcional"></label>
        <label>Título<input id="ntTitulo" value="Follow-up"></label>
        <label>Temperatura<select class="campo" id="ntTemp"><option value="">-</option><option>quente</option><option>morno</option><option>frio</option></select></label>
        <label>Prioridade (1 a 5)<input type="number" min="1" max="5" id="ntPrio" value="3"></label>
      </div>
      <label>Contexto<input id="ntMotivo" placeholder="O que o lead disse por último"></label>
      <label>Mensagem<textarea id="ntMsg" placeholder="Texto pronto para enviar"></textarea></label>
    </div>
    <div id="ntLista" style="margin-top:8px;display:none">
      <p class="mut">Uma tarefa por bloco. Primeira linha: contato | nome | título | temperatura | prioridade | contexto. Depois, a mensagem. Separe as tarefas com uma linha só com ---</p>
      <textarea id="ntTexto" style="min-height:220px" placeholder="99 98426-6653 | | Follow-up condução | morno | 3 | Queda após medicação&#10;Oi! Fiquei pensando...&#10;&#10;Você começou a notar...&#10;---&#10;99 99130-3752 | ..."></textarea>
    </div>
    <div class="linha" style="margin-top:8px;justify-content:flex-end">
      <span class="mut" id="ntStatus" style="flex:1"></span>
      <button class="btn" id="ntCancelar">Cancelar</button>
      <button class="btn pri" id="ntSalvar">Salvar tarefa</button>
    </div>
  </div>`;
  let modo = "uma";
  box.querySelectorAll("[data-modo]").forEach((bt) => (bt.onclick = () => {
    modo = bt.dataset.modo;
    box.querySelectorAll("[data-modo]").forEach((b) => b.classList.toggle("pri", b === bt));
    document.getElementById("ntUma").style.display = modo === "uma" ? "" : "none";
    document.getElementById("ntLista").style.display = modo === "lista" ? "" : "none";
    document.getElementById("ntSalvar").textContent = modo === "uma" ? "Salvar tarefa" : "Salvar lista";
  }));
  document.getElementById("ntCancelar").onclick = () => (box.innerHTML = "");
  document.getElementById("ntSalvar").onclick = async (ev) => {
    const bt = ev.target, $s = document.getElementById("ntStatus");
    const v = (id) => document.getElementById(id).value;
    const clienteId = v("ntCliente"), canal = v("ntCanal"), dia = v("ntDia");
    const itens = modo === "uma"
      ? [{ contato: v("ntContato"), nome: v("ntNome").trim(), titulo: v("ntTitulo").trim(), temperatura: v("ntTemp"), prioridade: v("ntPrio"), motivo: v("ntMotivo").trim(), rascunho: v("ntMsg").trim() }]
      : lerLista(v("ntTexto"));
    if (!itens.length || !itens[0].contato) { $s.textContent = "Preencha o contato do lead."; return; }
    bt.disabled = true;
    let ok = 0;
    const falhas = [];
    for (const it of itens) {
      $s.textContent = `Salvando ${ok + falhas.length + 1} de ${itens.length}...`;
      try { await criarTarefa(clienteId, canal, it, dia); ok++; }
      catch (e) { falhas.push(`${it.contato}: ${e.message || e}`); }
    }
    bt.disabled = false;
    if (falhas.length) {
      $s.textContent = `${ok} salvas, ${falhas.length} com erro. ${falhas.slice(0, 3).join(" · ")}`;
      return;
    }
    toast(`${ok} tarefa${ok > 1 ? "s" : ""} salva${ok > 1 ? "s" : ""}`);
    render();
  };
}

// ---------------------------------------------------------------- Funil (kanban)
async function viewLeads() {
  if (st.cliente === "todos") return precisaCliente("ver o funil");
  const { data: leads } = await sb.from("leads").select("*").eq("cliente_id", st.cliente).eq("status", "aberto")
    .order("ultima_msg_lead", { ascending: false, nullsFirst: false });
  const ets = etapasDe(st.cliente);
  const colunas = [...ets.map((e) => ({ id: e.id, nome: `${e.ordem}. ${e.nome}` })), { id: null, nome: "Sem etapa" }];
  $c().innerHTML = `<div class="kanban">${colunas.map((col) => {
    const doCol = (leads || []).filter((l) => (l.etapa_id || null) === col.id);
    return `<div class="coluna"><h3>${E(col.nome)} (${doCol.length})</h3>${doCol.map((l) => `
      <div class="card">
        <div class="linha"><b>${E(l.nome || l.contato)}</b><span class="mut">${l.canal === "instagram" ? "Direct" : "WhatsApp"}</span>
          ${l.temperatura ? `<span class="t-${l.temperatura}">${l.temperatura}</span>` : ""}</div>
        <div class="mut" style="margin:4px 0">${E((l.resumo || "").slice(0, 180))}</div>
        ${l.proximo_passo ? `<div style="margin-bottom:6px"><b>Próximo:</b> ${E(l.proximo_passo)}</div>` : ""}
        <select class="campo" data-mudar-etapa="${l.id}">
          ${ets.map((e) => `<option value="${e.id}" ${e.id === l.etapa_id ? "selected" : ""}>${E(e.nome)}</option>`).join("")}
          <option value="" ${!l.etapa_id ? "selected" : ""}>Sem etapa</option>
        </select>
        <input class="campo" style="margin-top:6px" placeholder="Origem / campanha" value="${E(l.origem)}" data-origem="${l.id}">
        <div class="linha" style="margin-top:6px">
          <button class="btn" data-acao="evento" data-tipo="pagou" data-cli="${l.cliente_id}" data-lead="${l.id}">Pagou</button>
          <button class="btn" data-acao="evento" data-tipo="perdido" data-cli="${l.cliente_id}" data-lead="${l.id}">Perdido</button>
        </div>
      </div>`).join("")}</div>`;
  }).join("")}</div>`;

  document.querySelectorAll("[data-mudar-etapa]").forEach((s) => (s.onchange = async () => {
    const id = s.dataset.mudarEtapa;
    await sb.from("leads").update({ etapa_id: s.value || null }).eq("id", id);
    await registrarEvento(st.cliente, id, "etapa", `Movido para ${etapa(s.value)?.nome || "sem etapa"} pelo vendedor`);
  }));
  document.querySelectorAll("[data-origem]").forEach((i) => (i.onchange = async () => {
    await sb.from("leads").update({ origem: i.value || null }).eq("id", i.dataset.origem);
    toast("Origem salva");
  }));
}

// ---------------------------------------------------------------- Diário
async function viewDiario() {
  const ids = idsEscopo();
  const [{ data: eventos }, { data: leads }] = await Promise.all([
    sb.from("eventos").select("*, leads(nome, contato)").in("cliente_id", ids).gte("criado_em", inicioDoDia()).order("criado_em", { ascending: false }),
    sb.from("leads").select("id, nome, contato, cliente_id").in("cliente_id", ids).eq("status", "aberto").order("nome"),
  ]);
  const lista = (eventos || []).filter((e) => st.verMensagens || e.tipo !== "mensagem_enviada");
  const nMsg = (eventos || []).filter((e) => e.tipo === "mensagem_enviada").length;
  $c().innerHTML = `
  <div class="card">
    <b>Registrar o que o sistema não vê</b> <span class="mut">(ligação, conversa presencial, combinado por fora)</span>
    <div class="linha" style="margin-top:8px">
      ${st.cliente === "todos" ? `<select class="campo" id="nCli" style="max-width:200px">${st.clientes.map((c) => `<option value="${c.id}">${E(c.nome)}</option>`).join("")}</select>` : ""}
      <select class="campo" id="nLead" style="max-width:260px"><option value="">Sem lead específico</option>
        ${(leads || []).map((l) => `<option value="${l.id}" data-cli="${l.cliente_id}">${E(l.nome || l.contato)}${st.cliente === "todos" ? ` (${E(cli(l.cliente_id).nome)})` : ""}</option>`).join("")}</select>
    </div>
    <textarea id="nTxt" style="margin-top:6px" placeholder="Escreva ou dite a nota"></textarea>
    <div class="linha" style="margin-top:6px">
      <button class="btn" id="ditar">Ditar</button>
      <button class="btn pri" id="salvarNota">Salvar nota</button>
    </div>
  </div>
  <div class="linha"><h2 style="flex:1">Hoje (${lista.length} ações, ${nMsg} mensagens enviadas)</h2>
    <label class="mut"><input type="checkbox" id="verMsg" ${st.verMensagens ? "checked" : ""} style="width:auto"> mostrar mensagens</label></div>
  ${lista.map((e) => `<div class="card linha"><span class="mut">${hora(e.criado_em)}</span>${chip(e.cliente_id)}<b>${E(e.tipo)}</b>
    <span>${E(e.leads?.nome || e.leads?.contato || "")}</span><span class="mut">${E(e.detalhe)}</span></div>`).join("") || `<div class="card mut">Nada registrado hoje.</div>`}`;

  document.getElementById("verMsg").onchange = (ev) => { st.verMensagens = ev.target.checked; render(); };
  document.getElementById("salvarNota").onclick = async () => {
    const txt = document.getElementById("nTxt").value.trim();
    if (!txt) return;
    const selLead = document.getElementById("nLead");
    const leadId = selLead.value || null;
    const clienteId = leadId ? selLead.selectedOptions[0].dataset.cli : (document.getElementById("nCli")?.value || st.cliente);
    await registrarEvento(clienteId, leadId, "nota", txt);
    render();
  };
  document.getElementById("ditar").onclick = () => {
    const R = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!R) return toast("Ditado disponível só no Chrome");
    const rec = new R();
    rec.lang = "pt-BR";
    rec.onresult = (ev) => {
      const ta = document.getElementById("nTxt");
      ta.value = (ta.value ? ta.value + " " : "") + ev.results[0][0].transcript;
    };
    rec.start();
    toast("Pode falar");
  };
}

// ---------------------------------------------------------------- Fechar o dia
async function viewFechamento() {
  if (st.cliente === "todos") return precisaCliente("fechar o dia");
  const dia = sessionStorage.getItem("diaFech") || hojeISO();
  const { data: f } = await sb.from("fechamentos").select("*").eq("cliente_id", st.cliente).eq("dia", dia).maybeSingle();
  const regs = f?.registros_crm || [];
  const n = f?.numeros || {};
  $c().innerHTML = `
  <div class="card linha">
    <input type="date" id="dia" value="${dia}" style="max-width:180px">
    <button class="btn pri" id="fechar">${f ? "Gerar de novo" : "Fechar o dia"}</button>
    ${f ? `<span class="mut">Status: <b>${f.status}</b></span>` : ""}
    ${f && f.status !== "confirmado" ? `<button class="btn ok" id="confirmar">Confirmar fechamento</button>` : ""}
  </div>
  ${f ? `
  <div class="grade">${Object.entries(n).map(([k, v]) => `<div class="card"><div class="mut">${E(k.replace(/_/g, " "))}</div><div class="num">${E(v)}</div></div>`).join("")}</div>
  <h2>Relatório diário <button class="btn" data-acao="copiar" data-alvo="relTxt">Copiar</button></h2>
  <textarea id="relTxt" style="min-height:220px">${E(f.relatorio)}</textarea>
  <h2>Registros para o CRM (${regs.length}) <button class="btn" id="copiarTodos">Copiar todos</button></h2>
  ${regs.map((r, i) => `<div class="card"><div class="linha"><b>${E(r.lead)}</b><span class="mut">${E(r.contato)} · ${E(r.etapa)}</span>
    <span style="flex:1"></span><button class="btn" data-acao="copiar" data-alvo="reg-${i}">Copiar</button></div>
    <textarea id="reg-${i}">${E(r.registro)}${r.proximo_passo ? `\nPróximo passo: ${E(r.proximo_passo)}` : ""}</textarea></div>`).join("")}`
  : `<div class="card mut">Ainda não fechado. O fechamento usa o Diário do dia: mensagens, tarefas e eventos.</div>`}`;

  document.getElementById("dia").onchange = (ev) => { sessionStorage.setItem("diaFech", ev.target.value); render(); };
  document.getElementById("fechar").onclick = async (ev) => {
    ev.target.disabled = true;
    ev.target.textContent = "Gerando...";
    const { error } = await sb.functions.invoke("fechar-dia", { body: { cliente_id: st.cliente, dia } });
    if (error) toast("Erro ao fechar o dia");
    render();
  };
  document.getElementById("confirmar")?.addEventListener("click", async () => {
    await sb.from("fechamentos").update({ status: "confirmado", relatorio: document.getElementById("relTxt").value }).eq("id", f.id);
    toast("Fechamento confirmado");
    render();
  });
  document.getElementById("copiarTodos")?.addEventListener("click", () =>
    copiar(regs.map((_, i) => document.getElementById(`reg-${i}`).value).join("\n\n---\n\n")));
}

// ---------------------------------------------------------------- Painel
async function viewPainel() {
  const ids = idsEscopo();
  const d7 = new Date(Date.now() - 7 * 86400e3).toISOString();
  const d30 = new Date(Date.now() - 30 * 86400e3).toISOString();
  const [{ data: leads }, { data: eventos }, { data: tarefas }, { data: rondas }] = await Promise.all([
    sb.from("leads").select("*").in("cliente_id", ids).gte("criado_em", d30),
    sb.from("eventos").select("cliente_id, lead_id, tipo, criado_em").in("cliente_id", ids).gte("criado_em", d30),
    sb.from("tarefas").select("cliente_id, status, concluida_em, criado_em").in("cliente_id", ids).gte("criado_em", d7),
    sb.from("rondas").select("cliente_id, tokens").in("cliente_id", ids).gte("iniciada_em", d7),
  ]);
  const hoje = inicioDoDia();
  const agora = Date.now();
  const blocos = escopo().map((c) => {
    const L = (leads || []).filter((l) => l.cliente_id === c.id);
    const Ev = (eventos || []).filter((e) => e.cliente_id === c.id);
    const L7 = L.filter((l) => l.criado_em >= d7 && l.primeira_resposta_seg != null);
    const media = L7.length ? L7.reduce((s, l) => s + l.primeira_resposta_seg, 0) / L7.length : null;
    const esperando = L.filter((l) => l.status === "aberto" && ms(l.ultima_msg_lead) > ms(l.ultima_msg_vendedor)).length;
    const conta = (tipo, desde) => Ev.filter((e) => e.tipo === tipo && e.criado_em >= desde).length;
    const T = (tarefas || []).filter((t) => t.cliente_id === c.id);
    const tokens = (rondas || []).filter((r) => r.cliente_id === c.id).reduce((s, r) => s + (r.tokens || 0), 0);
    const origens = {};
    for (const l of L) {
      const o = l.origem || "sem origem";
      origens[o] ??= { total: 0, agendou: 0, ganho: 0 };
      origens[o].total++;
      if (Ev.some((e) => e.lead_id === l.id && e.tipo === "agendou")) origens[o].agendou++;
      if (l.status === "ganho") origens[o].ganho++;
    }
    const n = [
      ["Leads novos hoje", L.filter((l) => l.criado_em >= hoje).length],
      ["Esperando resposta agora", esperando],
      ["1ª resposta média (7 dias)", durTxt(media)],
      ["Tarefas feitas hoje", T.filter((t) => t.status === "feita" && (t.concluida_em || "") >= hoje).length],
      ["Agendamentos (7 dias)", conta("agendou", d7)],
      ["Comparecimentos (7 dias)", conta("compareceu", d7)],
      ["Pagamentos (7 dias)", conta("pagou", d7)],
      ["Tokens nas rondas (7 dias)", tokens.toLocaleString("pt-BR")],
    ];
    return `<h2>${chip(c.id)}</h2>
      <div class="grade">${n.map(([k, v]) => `<div class="card"><div class="mut">${k}</div><div class="num">${E(v)}</div></div>`).join("")}</div>
      <table><tr><th>Origem (30 dias)</th><th>Leads</th><th>Agendaram</th><th>Fecharam</th><th>Conversão</th></tr>
      ${Object.entries(origens).sort((a, b) => b[1].total - a[1].total).map(([o, v]) =>
        `<tr><td>${E(o)}</td><td>${v.total}</td><td>${v.agendou}</td><td>${v.ganho}</td><td>${v.total ? Math.round((v.ganho / v.total) * 100) : 0}%</td></tr>`).join("")}
      </table>`;
  });
  $c().innerHTML = blocos.join("") || `<div class="card mut">Sem dados.</div>`;
  void agora;
}

// ---------------------------------------------------------------- Biblioteca (estratégia)
async function viewBiblioteca() {
  if (st.cliente === "todos") return precisaCliente("editar a biblioteca");
  const c = cli(st.cliente);
  const ets = etapasDe(st.cliente);
  const { data: modelos } = await sb.from("modelos").select("*").eq("cliente_id", st.cliente).order("tipo").order("titulo");
  const ro = estrategista() ? "" : "disabled";
  const tipos = ["regra", "abordagem", "followup", "objecao", "confirmacao", "reativacao"];
  const editando = sessionStorage.getItem("modeloEdit");
  const m = (modelos || []).find((x) => x.id === editando) || {};

  $c().innerHTML = `
  ${estrategista() ? "" : `<div class="card aviso">Somente leitura: a biblioteca é editada pelo estrategista.</div>`}
  <h2>Cliente</h2>
  <div class="card grade">
    ${[["nome", "Nome"], ["nicho", "Nicho"], ["persona", "Persona do vendedor"], ["cor", "Cor"], ["whatsapp", "WhatsApp do cliente"], ["instagram", "Instagram (sem @)"]]
      .map(([k, n]) => `<label>${n}<input data-cf="${k}" value="${E(c[k])}" ${ro}></label>`).join("")}
    <label>Tom de voz e regras de escrita<textarea data-cf="tom" ${ro}>${E(c.tom)}</textarea></label>
    <label>Como registrar no CRM do cliente<textarea data-cf="crm_instrucoes" ${ro}>${E(c.crm_instrucoes)}</textarea></label>
    <label><input type="checkbox" data-cb="usa_whatsapp" ${c.usa_whatsapp ? "checked" : ""} ${ro} style="width:auto"> Usa WhatsApp</label>
    <label><input type="checkbox" data-cb="usa_instagram" ${c.usa_instagram ? "checked" : ""} ${ro} style="width:auto"> Usa Instagram</label>
    ${ro ? "" : `<div><button class="btn pri" id="salvarCli">Salvar cliente</button></div>`}
  </div>

  <h2>Etapas do funil</h2>
  <table><tr><th>Ordem</th><th>Nome</th><th>Objetivo</th><th>Sai quando</th><th>Follow-up (h)</th><th></th></tr>
  ${ets.map((e) => `<tr data-etapa="${e.id}">
    <td><input data-ef="ordem" type="number" value="${e.ordem}" style="width:60px" ${ro}></td>
    <td><input data-ef="nome" value="${E(e.nome)}" ${ro}></td>
    <td><input data-ef="objetivo" value="${E(e.objetivo)}" ${ro}></td>
    <td><input data-ef="criterio_saida" value="${E(e.criterio_saida)}" ${ro}></td>
    <td><input data-ef="followup_horas" type="number" value="${e.followup_horas ?? ""}" style="width:70px" ${ro}></td>
    <td>${ro ? "" : `<button class="btn" data-salvar-etapa="${e.id}">Salvar</button> <button class="btn" data-excluir-etapa="${e.id}">Excluir</button>`}</td></tr>`).join("")}
  </table>
  ${ro ? "" : `<button class="btn" id="novaEtapa" style="margin-top:6px">Nova etapa</button>`}

  <h2>${m.id ? `Editando: ${E(m.titulo)} (v${m.versao})` : "Novo modelo ou regra"}</h2>
  ${ro ? "" : `<div class="card grade">
    <label>Tipo<select class="campo" id="mTipo">${tipos.map((t) => `<option ${m.tipo === t ? "selected" : ""}>${t}</option>`).join("")}</select></label>
    <label>Etapa<select class="campo" id="mEtapa"><option value="">Qualquer</option>${ets.map((e) => `<option value="${e.id}" ${m.etapa_id === e.id ? "selected" : ""}>${E(e.nome)}</option>`).join("")}</select></label>
    <label>Canal<select class="campo" id="mCanal">${["ambos", "whatsapp", "instagram"].map((x) => `<option ${m.canal === x ? "selected" : ""}>${x}</option>`).join("")}</select></label>
    <label>Título<input id="mTitulo" value="${E(m.titulo)}"></label>
    <label style="grid-column:1/-1">Quando usar<input id="mGatilho" value="${E(m.gatilho)}"></label>
    <label style="grid-column:1/-1">Texto (mensagem-modelo ou regra)<textarea id="mTexto" style="min-height:110px">${E(m.texto)}</textarea></label>
    <div class="linha"><button class="btn pri" id="salvarModelo">${m.id ? "Salvar nova versão" : "Adicionar"}</button>
      ${m.id ? `<button class="btn" id="cancelarModelo">Cancelar</button>` : ""}</div>
  </div>`}

  <h2>Biblioteca (${(modelos || []).length})</h2>
  ${(modelos || []).map((x) => `<div class="card" style="${x.ativo ? "" : "opacity:.5"}">
    <div class="linha"><b>${E(x.titulo)}</b><span class="chip" style="background:#374151">${x.tipo}</span>
      <span class="mut">${E(etapa(x.etapa_id)?.nome || "qualquer etapa")} · ${x.canal} · v${x.versao}</span>
      <span style="flex:1"></span>
      ${ro ? "" : `<button class="btn" data-editar-modelo="${x.id}">Editar</button><button class="btn" data-ativo="${x.id}" data-v="${!x.ativo}">${x.ativo ? "Desativar" : "Ativar"}</button>`}</div>
    ${x.gatilho ? `<div class="mut">Quando: ${E(x.gatilho)}</div>` : ""}
    <pre style="margin-top:6px">${E(x.texto)}</pre></div>`).join("") || `<div class="card mut">Biblioteca vazia. Comece pelas regras gerais e pelas abordagens da etapa 1.</div>`}`;

  if (ro) return;
  document.getElementById("salvarCli").onclick = async () => {
    const upd = {};
    document.querySelectorAll("[data-cf]").forEach((i) => (upd[i.dataset.cf] = i.value || null));
    document.querySelectorAll("[data-cb]").forEach((i) => (upd[i.dataset.cb] = i.checked));
    upd.nome = upd.nome || c.nome;
    upd.cor = upd.cor || "#2563eb";
    const { error } = await sb.from("clientes").update(upd).eq("id", c.id);
    if (error) return toast(error.message);
    await recarregarBase();
    toast("Cliente salvo");
    render();
  };
  document.querySelectorAll("[data-salvar-etapa]").forEach((bt) => (bt.onclick = async () => {
    const tr = bt.closest("tr");
    const upd = {};
    tr.querySelectorAll("[data-ef]").forEach((i) => (upd[i.dataset.ef] = i.type === "number" ? (i.value === "" ? null : Number(i.value)) : i.value));
    const { error } = await sb.from("etapas").update(upd).eq("id", bt.dataset.salvarEtapa);
    if (error) return toast(error.message);
    await recarregarBase();
    toast("Etapa salva");
  }));
  document.querySelectorAll("[data-excluir-etapa]").forEach((bt) => (bt.onclick = async () => {
    if (!confirm("Excluir esta etapa? Os leads nela ficam sem etapa.")) return;
    await sb.from("etapas").delete().eq("id", bt.dataset.excluirEtapa);
    await recarregarBase();
    render();
  }));
  document.getElementById("novaEtapa").onclick = async () => {
    const ordem = (ets.at(-1)?.ordem || 0) + 1;
    await sb.from("etapas").insert({ cliente_id: c.id, ordem, nome: "Nova etapa" });
    await recarregarBase();
    render();
  };
  document.getElementById("salvarModelo").onclick = async () => {
    const dados = {
      cliente_id: c.id,
      tipo: document.getElementById("mTipo").value,
      etapa_id: document.getElementById("mEtapa").value || null,
      canal: document.getElementById("mCanal").value,
      titulo: document.getElementById("mTitulo").value.trim(),
      gatilho: document.getElementById("mGatilho").value.trim() || null,
      texto: document.getElementById("mTexto").value.trim(),
    };
    if (!dados.titulo || !dados.texto) return toast("Preencha título e texto");
    const { error } = m.id ? await sb.from("modelos").update(dados).eq("id", m.id) : await sb.from("modelos").insert(dados);
    if (error) return toast(error.message);
    sessionStorage.removeItem("modeloEdit");
    toast("Biblioteca atualizada");
    render();
  };
  document.getElementById("cancelarModelo")?.addEventListener("click", () => { sessionStorage.removeItem("modeloEdit"); render(); });
  document.querySelectorAll("[data-editar-modelo]").forEach((bt) => (bt.onclick = () => {
    sessionStorage.setItem("modeloEdit", bt.dataset.editarModelo);
    render();
  }));
  document.querySelectorAll("[data-ativo]").forEach((bt) => (bt.onclick = async () => {
    await sb.from("modelos").update({ ativo: bt.dataset.v === "true" }).eq("id", bt.dataset.ativo);
    render();
  }));
}

iniciar();
