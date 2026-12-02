// Painel do próximo passo dentro do WhatsApp Web e do Direct.
// Lê só o texto da conversa aberta, grava na plataforma e insere o rascunho na caixa de texto.
// Nunca aperta "enviar": quem envia é sempre o vendedor.
(() => {
  if (window.__comercialPainel) return;
  window.__comercialPainel = true;

  const SITE = location.host.includes("whatsapp") ? "whatsapp" : "instagram";
  const enviar = (m) => new Promise((res) => chrome.runtime.sendMessage(m, (r) => res(r || { ok: false, erro: "sem resposta" })));
  const E = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const st = { cfg: null, conversa: null, assinatura: "", lead: null, tarefa: null, tarefaMostrada: null, min: localStorage.getItem("comercialMin") === "1" };

  // ------------------------------------------------------------ painel (shadow DOM, não mexe no site)
  const host = document.createElement("div");
  document.documentElement.appendChild(host);
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `
  <style>
    .p { position: fixed; right: 14px; bottom: 90px; width: 310px; z-index: 2147483647; background: #fff; color: #1f2430;
         border: 1px solid #d1d5db; border-radius: 12px; box-shadow: 0 8px 24px rgba(0,0,0,.18); font: 13px/1.4 system-ui, sans-serif; overflow: hidden; }
    .topo { display: flex; align-items: center; gap: 8px; padding: 8px 10px; color: #fff; background: #111827; cursor: pointer; }
    .topo b { flex: 1; }
    .corpo { padding: 10px; max-height: 60vh; overflow: auto; }
    .mut { color: #6b7280; font-size: 12px; }
    textarea { width: 100%; box-sizing: border-box; min-height: 110px; padding: 6px; border: 1px solid #d1d5db; border-radius: 6px; font: inherit; resize: vertical; }
    .linha { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px; }
    button { border: 1px solid #d1d5db; background: #fff; padding: 5px 8px; border-radius: 6px; cursor: pointer; font: inherit; }
    button.pri { background: #111827; color: #fff; border-color: #111827; }
    button.ok { background: #16a34a; color: #fff; border-color: #16a34a; }
    .q { color: #dc2626; font-weight: 600; } .m { color: #d97706; font-weight: 600; } .f { color: #2563eb; font-weight: 600; }
    .status { margin-top: 8px; }
  </style>
  <div class="p">
    <div class="topo" id="topo"><b id="titulo">Comercial</b><span id="seta">▾</span></div>
    <div class="corpo" id="corpo"></div>
  </div>`;
  const $ = (id) => root.getElementById(id);
  $("topo").onclick = () => {
    st.min = !st.min;
    localStorage.setItem("comercialMin", st.min ? "1" : "0");
    desenhar();
  };

  function status(t) {
    const s = root.querySelector(".status");
    if (s) s.textContent = t;
  }

  function desenhar() {
    $("corpo").style.display = st.min ? "none" : "block";
    $("seta").textContent = st.min ? "▸" : "▾";
    const cor = st.cfg?.cliente_cor || "#111827";
    $("topo").style.background = cor;
    $("titulo").textContent = st.cfg?.cliente_nome ? `${st.cfg.cliente_nome} · próximo passo` : "Comercial";
    if (st.min) return;

    if (!st.cfg?.logado || !st.cfg?.cliente_id) {
      $("corpo").innerHTML = `<div>Clique no ícone da extensão, entre e escolha o cliente deste navegador.</div>`;
      return;
    }
    if (!st.conversa) {
      $("corpo").innerHTML = `<div class="mut">Abra uma conversa. A leitura é automática.</div><div class="status mut"></div>`;
      return;
    }
    const l = st.lead || {};
    const t = st.tarefa;
    const temp = { quente: "q", morno: "m", frio: "f" }[l.temperatura] || "";
    $("corpo").innerHTML = `
      <div><b>${E(l.nome || st.conversa.nome || st.conversa.contato)}</b> ${l.temperatura ? `<span class="${temp}">${E(l.temperatura)}</span>` : ""}</div>
      ${l.proximo_passo ? `<div style="margin-top:4px"><b>Próximo passo:</b> ${E(l.proximo_passo)}</div>` : `<div class="mut" style="margin-top:4px">Ainda sem análise. Ela sai na próxima ronda.</div>`}
      ${t ? `<div style="margin-top:8px"><b>P${t.prioridade} · ${E(t.titulo)}</b></div>
             ${t.motivo ? `<div class="mut">${E(t.motivo)}</div>` : ""}
             <textarea id="rasc" style="margin-top:6px">${E(t.rascunho)}</textarea>
             <div class="linha">
               <button class="pri" id="inserir">Inserir rascunho</button>
               <button class="ok" id="feita">Feita</button>
               <button id="pular">Pular</button>
             </div>` : `<div class="mut" style="margin-top:8px">Sem tarefa pendente para esta conversa.</div>`}
      <div class="linha">
        ${["ligou", "agendou", "compareceu", "pagou", "perdido"].map((e) => `<button data-ev="${e}">${e[0].toUpperCase() + e.slice(1)}</button>`).join("")}
      </div>
      <div class="status mut"></div>`;

    $("inserir")?.addEventListener("click", () => inserir($("rasc").value));
    $("feita")?.addEventListener("click", () => concluir("feita"));
    $("pular")?.addEventListener("click", () => concluir("pulada"));
    root.querySelectorAll("[data-ev]").forEach((b) => (b.onclick = () => evento(b.dataset.ev)));
  }

  // ------------------------------------------------------------ leitura da conversa aberta
  function dataWA(pre) {
    const m = (pre || "").match(/\[(\d{1,2}):(\d{2}),\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\]/);
    if (!m) return null;
    return new Date(+m[5], +m[4] - 1, +m[3], +m[1], +m[2]).toISOString();
  }

  function lerWhatsApp() {
    const main = document.querySelector("#main");
    if (!main) return null;
    const nome = main.querySelector("header span[title]")?.getAttribute("title")
      || (main.querySelector("header")?.innerText || "").split("\n")[0] || "";
    let telefone = null;
    const vistos = new Set();
    const mensagens = [];
    main.querySelectorAll("[data-id]").forEach((el) => {
      const id = el.getAttribute("data-id") || "";
      const m = id.match(/^(true|false)_([^_]+)_(.+)$/);
      if (!m || vistos.has(id)) return;
      vistos.add(id);
      if (!telefone && /@c\.us$/.test(m[2])) telefone = m[2].replace(/@c\.us$/, "").replace(/\D/g, "");
      const pre = el.querySelector("[data-pre-plain-text]");
      let texto = (pre?.querySelector(".selectable-text")?.innerText || pre?.innerText || "").trim();
      if (!texto) {
        if (el.querySelector('[data-icon*="audio"], [data-icon*="ptt"], audio')) texto = "[áudio]";
        else if (el.querySelector("img[src^='blob:']")) texto = "[imagem]";
      }
      if (!texto) return;
      mensagens.push({ id, autor: m[1] === "true" ? "vendedor" : "lead", texto, enviada_em: dataWA(pre?.getAttribute("data-pre-plain-text")) });
    });
    const contato = telefone || nome;
    return contato ? { canal: "whatsapp", contato, nome, mensagens } : null;
  }

  function lerInstagram() {
    const m = location.pathname.match(/\/direct\/t\/([^/]+)/);
    if (!m) return null;
    // A área da conversa é o bloco alto que contém a caixa de texto (assim a lista de conversas fica de fora).
    let pane = document.querySelector('div[contenteditable="true"][role="textbox"], textarea');
    while (pane && pane.getBoundingClientRect().height < innerHeight * 0.6) pane = pane.parentElement;
    if (!pane) return null;
    const caixa = pane.getBoundingClientRect();
    const meio = caixa.left + caixa.width / 2;
    const nome = (pane.querySelector("h1, h2")?.innerText || "").split("\n")[0].trim();
    const vistos = new Set();
    const mensagens = [];
    pane.querySelectorAll('div[dir="auto"], span[dir="auto"]').forEach((el) => {
      if (el.closest('[contenteditable="true"], textarea, [role="textbox"], header')) return;
      if (el.querySelector('div[dir="auto"], span[dir="auto"]')) return;
      const r = el.getBoundingClientRect();
      if (!r.width || r.top < caixa.top + 70) return;
      const texto = el.innerText.trim();
      if (!texto) return;
      const autor = r.left + r.width / 2 > meio ? "vendedor" : "lead";
      const chave = `${autor}|${texto}`;
      if (vistos.has(chave)) return;
      vistos.add(chave);
      mensagens.push({ autor, texto });
    });
    return { canal: "instagram", contato: m[1], nome: nome || null, mensagens };
  }

  const ler = () => (SITE === "whatsapp" ? lerWhatsApp() : lerInstagram());

  async function capturar() {
    if (!st.cfg?.logado || !st.cfg?.cliente_id) return;
    const c = ler();
    if (!c) {
      if (st.conversa) { st.conversa = null; st.lead = null; st.tarefa = null; desenhar(); }
      return;
    }
    const ultima = c.mensagens.at(-1);
    const assinatura = `${c.contato}|${c.mensagens.length}|${ultima?.texto ?? ""}`;
    if (assinatura === st.assinatura) return;
    const trocou = c.contato !== st.conversa?.contato;
    st.assinatura = assinatura;
    st.conversa = c;
    const r = await enviar({ tipo: "captura", ...c });
    if (!r.ok) { status(r.erro); return; }
    st.lead = r.dados.lead;
    const nova = r.dados.tarefa;
    // Só redesenha o rascunho se mudou a conversa ou a tarefa, para não apagar o que o vendedor está editando.
    if (trocou || (nova?.id || null) !== (st.tarefa?.id || null) || !root.getElementById("rasc")) {
      st.tarefa = nova;
      desenhar();
    }
    if (r.dados.novas) status(`${r.dados.novas} mensagem(ns) registrada(s)`);
  }

  // ------------------------------------------------------------ ações
  function inserir(texto) {
    const caixa = SITE === "whatsapp"
      ? document.querySelector('#main footer div[contenteditable="true"]')
      : document.querySelector('div[contenteditable="true"][role="textbox"], textarea');
    if (!caixa) return status("Abra uma conversa primeiro");
    caixa.focus();
    if (caixa.tagName === "TEXTAREA") {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
      setter.call(caixa, texto);
      caixa.dispatchEvent(new Event("input", { bubbles: true }));
    } else {
      document.execCommand("insertText", false, texto);
    }
    status("Rascunho inserido. Revise e envie.");
  }

  async function concluir(statusTarefa) {
    if (!st.tarefa) return;
    const r = await enviar({ tipo: "tarefa", id: st.tarefa.id, status: statusTarefa, rascunho: $("rasc")?.value });
    if (!r.ok) return status(r.erro);
    st.tarefa = null;
    desenhar();
    status(statusTarefa === "feita" ? "Tarefa feita" : "Tarefa pulada");
  }

  async function evento(tipo) {
    if (!st.lead) return status("Abra uma conversa primeiro");
    let detalhe = null;
    if (tipo === "agendou") detalhe = prompt("Data e hora do agendamento (opcional):", "") || null;
    if (tipo === "perdido") detalhe = prompt("Motivo da perda (opcional):", "") || null;
    if (tipo === "pagou") detalhe = prompt("Valor ou observação (opcional):", "") || null;
    const r = await enviar({ tipo: "evento", lead_id: st.lead.id, evento: tipo, detalhe });
    status(r.ok ? `Registrado: ${tipo}` : r.erro);
  }

  // ------------------------------------------------------------ início
  (async () => {
    const r = await enviar({ tipo: "config" });
    st.cfg = r.ok ? r.dados : null;
    desenhar();
    setInterval(capturar, 4000);
  })();
  chrome.storage.onChanged.addListener(async () => {
    const r = await enviar({ tipo: "config" });
    st.cfg = r.ok ? r.dados : null;
    st.assinatura = "";
    desenhar();
  });
})();
