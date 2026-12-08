/* Painel da Triagem de Tickets (versão demo). Depende de regras.js, api-simulada.js, armazenamento.js, SheetJS e ExcelJS. */
"use strict";

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const hojeISO = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const espera = ms => new Promise(r => setTimeout(r, ms));
const ROTULO_COR = { verde: "Só fechar", amarelo: "Encaminhar", cinza: "Revisar" };
const ARGB = { verde: "FFC6EFCE", amarelo: "FFFFEB9C", vermelho: "FFFFC7CE", cinza: "FFE7E6E6", erro: "FFE8D5F0" };

let arqBuffer = null, arqNome = "", abaAtual = "", wb = null, cabecalho = [], fila = [], selId = null, consultando = false, pausado = false;
let historico = [], hSel = null;
// Demo: já vem com responsáveis e regiões fictícios cadastrados
const RESP_DEMO = { "Base Recife 01": "@Resp. Recife", "Base Olinda 02": "@Resp. Olinda", "Base Caruaru 03": "@Resp. Caruaru", "Base Paulista 04": "@Resp. Paulista" };
let config = {
  resp: Object.fromEntries(Object.entries(RESP_DEMO).map(([b, r]) => [chaveBase(b), r])), respTexto: RESP_DEMO,
  velocidade: "normal", segundos: 1.5, pausaCurta: true,
  cepRegioes: [{ p: "50010", r: "Recife Centro" }, { p: "53020", r: "Olinda" }, { p: "55014", r: "Caruaru Centro" }, { p: "54400", r: "Jaboatão" }],
  contagem: { dia: "", n: 0 }
};
// Ritmo das consultas: parecido com uma pessoa consultando
const RITMOS = { normal: 1.5 };
const PAUSA_A_CADA = 20, PAUSA_LONGA = 30;
function segundosPorRemessa() {
  if (config.velocidade === "rapido") return 0;
  if (config.velocidade === "personalizado") return Math.max(1.5, Math.min(300, parseFloat(config.segundos) || 1.5));
  return RITMOS.normal;
}
const filtro = { cor: "", tipo: "", sit: "", vip: "", trab: "", busca: "", assist: "" };

// ---------------- armazenamento ----------------
async function carregarStorage() {
  const s = await armazenamento.get(["config", "historico"]);
  delete config.limite; setTimeout(renderContador, 0);
  if (s.config) config = Object.assign(config, s.config);
  historico = Array.isArray(s.historico) ? s.historico : [];
  const limite = new Date(); limite.setDate(limite.getDate() - 30);
  const lim = limite.toISOString().slice(0, 10);
  historico = historico.filter(h => h.dia >= lim);
  await armazenamento.set({ historico });
}
let tSalvar;
function salvarHistorico() { clearTimeout(tSalvar); tSalvar = setTimeout(() => armazenamento.set({ historico }), 400); }
// Remove dados pessoais antes de guardar no histórico (LGPD): nome do entregador e telefones/CPF
function semPessoais(s) {
  return String(s || "")
    .replace(/entregador\s+.+?\s+est(á|a)\s+entreg/i, "Entregador está entreg")
    .replace(/\b\d[\d().\-\/\s]{7,}\d\b/g, "***");
}
function limpaEvento(e) { return Object.assign({}, e, { texto: semPessoais(e.texto) }); }
function registrar(t) {
  if (!t.res) return;
  const dia = hojeISO(), id = t.remessa + "|" + dia;
  const reg = {
    id, dia, hora: new Date().toTimeString().slice(0, 5), remessa: t.remessa, ticket: t.ticket, tipo: t.tipo, tipoRaw: t.tipoRaw,
    vip: t.vip, baseDestino: t.res.destino || t.baseDestino, descricao: semPessoais(t.descricao), cor: t.res.cor, situacao: t.res.situacao,
    motivo: t.res.motivo, ultimo: t.res.ultimo ? limpaEvento(t.res.ultimo) : t.res.ultimo, eventos: (t.res.eventos || []).slice(0, 15).map(limpaEvento), problemas: t.res.problemas || [],
    frase: t.frase, resposta: t.resposta, linhaEnc: t.linhaEnc, feito: !!t.feito
  };
  const i = historico.findIndex(h => h.id === id);
  if (i >= 0) historico[i] = reg; else historico.unshift(reg);
  salvarHistorico();
}

// ---------------- conexão com o rastreio (simulado) ----------------
// Na demo, as consultas vão para a API simulada (api-simulada.js)
async function api(op, ...args) {
  if (!APISimulada[op]) throw new Error("operação desconhecida");
  return APISimulada[op](...args);
}
const MSG_ERRO = {
  SEM_SESSAO: "O sistema de rastreio não está disponível.",
  SESSAO_EXPIRADA: "A sessão do sistema de rastreio expirou.",
  TEMPO_ESGOTADO: "O sistema de rastreio demorou para responder. Tente de novo em instantes.",
  RESPOSTA_INVALIDA: "Resposta inesperada para essa remessa",
  REDE: "Falha de rede ao consultar o rastreio."
};
const msgErro = e => MSG_ERRO[e.message] || ("Erro: " + e.message);

async function verificarConexao() {
  const p = $("con-pill");
  try {
    const s = await api("status");
    if (s.pronto) { p.className = "pill ok"; p.textContent = "Rastreio simulado conectado"; return true; }
    p.className = "pill cinza"; p.textContent = "Rastreio indisponível"; return false;
  } catch (e) {
    p.className = "pill ruim"; p.textContent = "Rastreio: " + e.message;
    return false;
  }
}

// ---------------- planilha ----------------
function tipoDe(s) {
  const n = norm(s);
  if (n.includes("intercep")) return "Interceptação";
  if (n.includes("agiliza")) return "Agilização";
  if (n.includes("posicionamento")) return "Posicionamento";
  if (n.includes("complemento")) return "Complemento de endereço";
  return String(s || "Outro").split("/")[0].trim() || "Outro";
}
function valor(v) { if (v == null) return ""; const s = String(v).trim(); return (s.startsWith("=") || s.startsWith("#N/A")) ? "" : s; }

$("btn-arq").addEventListener("click", () => { const i = $("arq"); i.value = ""; i.click(); });
// Demo: carrega a planilha de exemplo da pasta /exemplo
async function usarExemplo(arquivo, inputId) {
  try {
    const r = await fetch(arquivo); if (!r.ok) throw new Error();
    const f = new File([await r.blob()], arquivo.split("/").pop());
    const dt = new DataTransfer(); dt.items.add(f); $(inputId).files = dt.files;
    $(inputId).dispatchEvent(new Event("change"));
  } catch (e) { toast("Não consegui abrir o exemplo. Rode por um servidor (veja o README) ou carregue o arquivo da pasta exemplo/."); }
}
$("btn-exemplo").onclick = () => usarExemplo("exemplo/planilha-exemplo.xlsx", "arq");
$("cep-btn-exemplo").onclick = () => usarExemplo("exemplo/pedidos-exemplo.xlsx", "cep-arq");
$("arq").addEventListener("change", e => {
  const f = e.target.files[0]; if (!f) return;
  const r = new FileReader();
  r.onload = ev => {
    try {
      // zera o estado da planilha anterior antes de carregar a nova
      if (consultando) { toast("Espere a consulta terminar antes de trocar a planilha."); return; }
      selId = null; fila = []; abaAtual = ""; wb = null;
      arqBuffer = ev.target.result; arqNome = f.name;
      wb = XLSX.read(ev.target.result, { type: "array", cellDates: true });
      const abas = wb.SheetNames.filter(n => ((XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1 })[0]) || []).some(c => norm(c).startsWith("remessa")));
      if (!abas.length) { toast("Nenhuma aba dessa planilha tem a coluna Remessa."); return; }
      $("aba").innerHTML = abas.map(n => `<option>${esc(n)}</option>`).join(""); $("aba").disabled = false;
      carregarAba(abas[0]);
      toast(`${f.name}: ${abas.length} aba(s) com tickets.`); $("btn-arq").textContent = "Trocar planilha";
    } catch (err) { toast("Não consegui ler esse arquivo. Ele é um Excel (.xlsx)?"); }
  };
  r.readAsArrayBuffer(f);
  });
$("aba").onchange = () => carregarAba($("aba").value);

function carregarAba(nome) {
  const ws = wb.Sheets[nome];
  abaAtual = nome;
  const inicio = ws["!ref"] ? XLSX.utils.decode_range(ws["!ref"]).s.r : 0;
  const tudo = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "", raw: true, blankrows: true });
  const larg = tudo.reduce((m, r) => Math.max(m, r.length), 0);
  cabecalho = Array.from({ length: larg }, (_, i) => { const h = (tudo[0] || [])[i]; return (h === "" || h == null) ? `Coluna ${i + 1}` : String(h).trim(); });
  const linhas = tudo.slice(1).map((r, k) => { r.__linha = inicio + 2 + k; return r; }).filter(r => r.some(v => v !== "" && v != null));
  const col = (...ks) => { const i = cabecalho.findIndex(h => ks.some(k => norm(h).trim() === k || norm(h).trim().startsWith(k))); return i < 0 ? -1 : i; };
  const L = (l, i) => (i < 0 ? "" : l[i]);
  const C = {
    remessa: col("remessa"), ticket: col("ticket"), tipo: col("tipo"),
    vip: col("vip"), baseDest: col("base destino", "base de destino"), baseResp: col("base responsavel"),
    desc: col("descricao"), assist: col("atendente", "responsavel"), lider: col("lider"),
    plataforma: col("plataforma")
  };
  if (C.remessa < 0) { toast("Essa aba não tem a coluna Remessa."); return; }
  fila = linhas.map((l, i) => {
    const remessa = valor(L(l, C.remessa)).replace(/\s+/g, ""); if (!remessa) return null;
    const tipoRaw = valor(L(l, C.tipo));
    return {
      id: i, linha: l, linhaExcel: l.__linha, remessa, ticket: valor(L(l, C.ticket)), tipoRaw, tipo: tipoDe(tipoRaw),
      vip: norm(L(l, C.vip)).includes("vip"), baseDestino: valor(L(l, C.baseDest)) || valor(L(l, C.baseResp)),
      basePlanilha: valor(L(l, C.baseDest)), plataforma: valor(L(l, C.plataforma)),
      descricao: valor(L(l, C.desc)), assist: valor(L(l, C.assist)), lider: valor(L(l, C.lider)),
      res: null, erro: "", frase: null, resposta: "", linhaEnc: "", feito: false
    };
  }).filter(Boolean);
  // reaproveita o que já foi consultado hoje
  const hoje = hojeISO();
  for (const t of fila) {
    const h = historico.find(x => x.id === t.remessa + "|" + hoje);
    if (h) { t.res = { cor: h.cor, situacao: h.situacao, motivo: h.motivo, ultimo: h.ultimo, destino: h.baseDestino, eventos: h.eventos, problemas: h.problemas }; t.frase = h.frase; t.resposta = h.resposta; t.linhaEnc = h.linhaEnc; t.feito = h.feito; }
  }
  const as = [...new Set(fila.map(t => t.assist).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  $("assist").innerHTML = `<option value="">Todos</option>` + as.map(a => `<option>${esc(a)}</option>`).join("");
  $("assist").disabled = !as.length;
  const tipos = [...new Set(fila.map(t => t.tipo))];
  $("f-tipo").innerHTML = `<option value="">Todos</option>` + tipos.map(a => `<option>${esc(a)}</option>`).join("");
  Object.assign(filtro, { cor: "", tipo: "", sit: "", vip: "", trab: "", busca: "", assist: "" });
  $("f-busca").value = ""; ["f-tipo", "f-sit", "f-vip", "f-trab"].forEach(i => $(i).value = "");
  selId = null; $("baixar").disabled = false;
  render();
}

// ---------------- filtros e lista ----------------
function visiveis(ignorarCor) {
  return fila.filter(t =>
    (!filtro.assist || t.assist === filtro.assist) &&
    (ignorarCor || !filtro.cor || (filtro.cor === "nao" ? !t.res && !t.erro : filtro.cor === "erro" ? !!t.erro : t.res && t.res.cor === filtro.cor)) &&
    (!filtro.tipo || t.tipo === filtro.tipo) &&
    (!filtro.sit || (t.res && t.res.situacao === filtro.sit)) &&
    (!filtro.vip || (filtro.vip === "1") === t.vip) &&
    (!filtro.trab || (filtro.trab === "feito") === t.feito) &&
    (!filtro.busca || t.remessa.includes(filtro.busca.trim())));
}
function renderChips() {
  const base = visiveis(true);
  const n = c => c === "" ? base.length : c === "nao" ? base.filter(t => !t.res && !t.erro).length : c === "erro" ? base.filter(t => t.erro).length : base.filter(t => t.res && t.res.cor === c).length;
  const itens = [["", "Todos", "todos"], ["verde", "Só fechar", "verde"], ["amarelo", "Encaminhar", "amarelo"], ["cinza", "Revisar", "cinza"], ["erro", "Erro na consulta", "erro"], ["nao", "Não consultados", null]];
  $("chips").innerHTML = itens.map(([v, r, b]) => `<button class="chip" data-cor="${v}" aria-pressed="${filtro.cor === v}">${b ? `<span class="bola ${b}"></span>` : ""}${r} <b>${n(v)}</b></button>`).join("");
}
$("chips").addEventListener("click", e => { const b = e.target.closest(".chip"); if (!b) return; filtro.cor = b.dataset.cor; render(); });
$("assist").onchange = e => { filtro.assist = e.target.value; render(); };
$("f-tipo").onchange = e => { filtro.tipo = e.target.value; render(); };
$("f-sit").onchange = e => { filtro.sit = e.target.value; render(); };
$("f-vip").onchange = e => { filtro.vip = e.target.value; render(); };
$("f-trab").onchange = e => { filtro.trab = e.target.value; render(); };
$("f-busca").oninput = e => { filtro.busca = e.target.value; render(); };
$("f-sit").innerHTML = `<option value="">Todas</option>` + Object.entries(SITUACOES).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("");

function render() {
  renderChips();
  const lista = visiveis();
  $("fila-vazio").hidden = fila.length > 0;
  $("fila-corpo").innerHTML = lista.map(t => {
    const r = t.res;
    return `<tr data-id="${t.id}" class="${r ? r.cor : t.erro ? "erro" : ""}" aria-current="${t.id === selId}">
      <td></td>
      <td><span class="mono">${esc(t.remessa)}</span>${t.vip ? '<span class="tag vip">VIP</span>' : ""}</td>
      <td>${esc(t.tipo)}</td>
      <td>${esc(r && r.destino || t.baseDestino)}</td>
      <td>${r ? `<span class="pill ${r.cor}">${esc(ROTULO_COR[r.cor])}</span><div class="muted">${esc(r.situacao ? SITUACOES[r.situacao] : "")}</div>` : t.erro ? `<span class="pill erro">Erro na consulta</span><div class="muted">${esc(t.erro)}</div>` : '<span class="muted">Não consultado</span>'}</td>
      <td>${r && r.ultimo ? `<div>${esc(r.ultimo.tipo)}</div><div class="muted mono">${esc(r.ultimo.quando)}</div>` : ""}</td>
      <td>${t.feito ? '<span class="pill ok">Feito</span>' : '<span class="muted">Pendente</span>'}</td></tr>`;
  }).join("");
  const pend = lista.filter(t => !t.res).length;
  renderPassos();
  $("consultar").disabled = consultando || !lista.length;
  $("consultar").textContent = pend ? `Consultar rastreio (${pend})` : "Reconsultar visíveis";
  renderDetalhe();
  renderEnc();
}
$("fila-corpo").addEventListener("click", e => { const tr = e.target.closest("tr"); if (!tr) return; selId = +tr.dataset.id; render(); });

// ---------------- consulta ----------------
const FATAIS = ["SESSAO_EXPIRADA", "SEM_SESSAO", "REDE"];
async function consultarUm(t) {
  try {
    const mapa = await api("rastreio", [t.remessa]);
    const evs = mapa[t.remessa] || Object.values(mapa)[0] || [];
    await processar(t, evs);
    t.erro = "";
  } catch (e) {
    if (FATAIS.includes(e.message)) throw e;
    t.erro = (MSG_ERRO[e.message] || e.message || "erro desconhecido");
    throw e;
  }
}
async function processar(t, eventos) {
  // 1 consulta por remessa (o rastreio). As outras só quando fazem falta.
  let problemas = [], det = null;
  if (precisaProblematicos(eventos)) {
    await espera(1500);
    try { problemas = await api("problematicos", t.remessa); } catch (e) { if (FATAIS.includes(e.message)) throw e; }
  }
  if (!t.basePlanilha) {
    await espera(1500);
    try { det = await api("detalhe", t.remessa); } catch (e) { if (FATAIS.includes(e.message)) throw e; }
  }
  const c = classificar(t, eventos, problemas, det);
  t.res = Object.assign(c, { eventos: (eventos || []).slice().sort((a, b) => String(b.quando).localeCompare(String(a.quando))), problemas });
  t.frase = escolherFrase(t, c);
  t.resposta = t.frase ? textoDaFrase(t.frase, t, c) : "";
  t.linhaEnc = c.cor === "amarelo" ? linhaEnc(t, c, responsavel(t, c)) : "";
  registrar(t);
}
function responsavel(t, c) {
  if (t.lider) return t.lider.startsWith("@") ? t.lider : "@" + t.lider;
  const base = c && c.destino || t.baseDestino;
  return config.resp[chaveBase(base)] || "";
}

// espera que respeita o botão Pausar e mostra a contagem
async function esperaRitmo(seg, txt) {
  while (pausado) { $("prog-ritmo").textContent = "Pausado"; await espera(300); }
  if (!seg || seg <= 0) { $("prog-ritmo").textContent = ""; return; }
  const fim = Date.now() + seg * 1000;
  while (Date.now() < fim || pausado) {
    if (pausado) { $("prog-ritmo").textContent = "Pausado"; await espera(300); continue; }
    $("prog-ritmo").textContent = `${txt} ${Math.ceil((fim - Date.now()) / 1000)} s`;
    await espera(250);
  }
  $("prog-ritmo").textContent = "";
}
function renderContador() {
  const n = contagemHoje().n;
  $("contador").textContent = `Pesquisadas hoje: ${n}`;
  if ($("c-hoje")) $("c-hoje").textContent = `Hoje a ferramenta já pesquisou ${n} remessa${n === 1 ? "" : "s"}.`;
}
function contagemHoje() {
  if (!config.contagem || config.contagem.dia !== hojeISO()) config.contagem = { dia: hojeISO(), n: 0 };
  return config.contagem;
}

$("consultar").onclick = async () => {
  if (!(await verificarConexao())) { toast("O rastreio não está pronto. Veja o aviso no topo."); return; }
  const lista = visiveis(); let alvo = lista.some(t => !t.res) ? lista.filter(t => !t.res) : lista;
  const cont = contagemHoje();
  consultando = true; pausado = false; $("pausar").hidden = false; $("pausar").textContent = "Pausar"; $("prog").hidden = false;
  const seg = segundosPorRemessa();
  let feitos = 0, erros = 0;
  const prog = () => { $("prog-cheio").style.width = (100 * feitos / alvo.length) + "%"; $("prog-txt").textContent = `${feitos} de ${alvo.length} consultadas${erros ? ` · ${erros} com erro` : ""} ${seg > 0 ? ` · 1 a cada ${String(seg).replace('.', ',')} s` : ' · direto, sem espera'}`; };
  prog(); render();
  try {
    for (let i = 0; i < alvo.length; i++) {
      while (pausado) { $("prog-ritmo").textContent = "Pausado"; await espera(300); }
      // Uma remessa por consulta, no ritmo de uma pessoa.
      try { await consultarUm(alvo[i]); } catch (e) { if (FATAIS.includes(e.message)) throw e; erros++; }
      feitos++; cont.n++; renderContador(); if (cont.n % 5 === 0) armazenamento.set({ config }).catch(() => {}); prog(); render();
      if (i + 1 < alvo.length) {
        if (config.pausaCurta && feitos % PAUSA_A_CADA === 0) await esperaRitmo(Math.max(PAUSA_LONGA, seg), "Pausa curta, próxima em");
        else await esperaRitmo(seg, "Próxima em");
      }
    }
    // tenta de novo, uma vez, as que deram erro (quase sempre o sistema só demorou)
    const refazer = alvo.filter(t => t.erro);
    if (refazer.length) {
      $("prog-ritmo").textContent = `Tentando de novo ${refazer.length} que deram erro…`;
      await espera(1500);
      for (const t of refazer) {
        while (pausado) { $("prog-ritmo").textContent = "Pausado"; await espera(300); }
        try { await consultarUm(t); erros--; } catch (e) { if (FATAIS.includes(e.message)) throw e; }
        render(); await esperaRitmo(seg, "Próxima em");
      }
    }
    toast(`Pronto: ${feitos} remessas consultadas${erros > 0 ? ` · ${erros} ainda com erro` : ""}.`);
  } catch (e) { toast(msgErro(e)); verificarConexao(); }
  try { await armazenamento.set({ config }); } catch (e) {}
  consultando = false; $("pausar").hidden = true; $("prog-ritmo").textContent = ""; render();
};
$("pausar").onclick = () => { pausado = !pausado; $("pausar").textContent = pausado ? "Continuar" : "Pausar"; };

// ---------------- detalhe ----------------
function htmlDetalhe(t, editavel) {
  const r = t.res || t;
  const cor = r.cor, evs = (t.res ? t.res.eventos : t.eventos) || [], probs = (t.res ? t.res.problemas : t.problemas) || [];
  const grupos = [...new Set(Object.values(FRASES).map(f => f.g))];
  const titulo = cor ? (cor === "amarelo" ? "Encaminhar para a base" : cor === "verde" ? "Fechar" : ROTULO_COR[cor]) + (r.situacao ? " · " + SITUACOES[r.situacao] : "") : "";
  return `
  <div class="det-cab"><div><span class="mono" style="font-weight:700">${esc(t.remessa)}</span>${t.vip ? '<span class="tag vip">VIP</span>' : ""}<span class="tag">${esc(t.tipo)}</span>${t.feito ? '<span class="pill ok" style="margin-left:6px">Feito</span>' : ""}</div>
    <div class="acoes"><button class="btn" data-acao="cp-rem">Copiar remessa</button>${editavel ? `<button class="btn" data-acao="reconsultar" ${consultando ? "disabled" : ""}>Reconsultar</button>` : ""}</div></div>
  <div class="det-corpo">
    ${!cor && t.erro ? `<div class="acao erro"><strong>Erro na consulta</strong><span>${esc(t.erro)}. Clique em Reconsultar ou confira manualmente.</span></div>` : ""}
    ${cor ? `<div class="acao ${cor}"><strong>${esc(titulo)}</strong><span>${esc(r.motivo || "")}</span></div>` : t.erro ? "" : `<div class="acao cinza"><strong>Ainda não consultado</strong></div>`}
    ${cor ? `<div class="campo"><label for="resp">Frase para o ticket</label><textarea id="resp" ${editavel ? "" : "readonly"}>${esc(t.resposta)}</textarea></div>
    <div class="acoes">
      <button class="btn primario" data-acao="cp-resp">Copiar frase</button>
      ${editavel ? `<button class="btn ok" data-acao="feito">${t.feito ? "Desfazer" : "Feito → próximo"}</button>` : ""}
      ${t.linhaEnc ? `<button class="btn" data-acao="cp-enc">Copiar linha de encaminhamento</button>` : ""}
    </div>` : (editavel ? `<div class="acoes"><button class="btn ok" data-acao="feito">${t.feito ? "Desfazer" : "Feito → próximo"}</button></div>` : "")}
    ${t.linhaEnc ? `<div class="campo"><label for="enc-linha">Linha para o grupo da base</label><textarea id="enc-linha" style="min-height:64px" ${editavel ? "" : "readonly"}>${esc(t.linhaEnc)}</textarea></div>` : ""}
    ${cor ? `<div class="campo"><label for="frase">Trocar a frase</label><select id="frase" ${editavel ? "" : "disabled"}><option value="">—</option>${grupos.map(g => `<optgroup label="${g}">${Object.entries(FRASES).filter(([, f]) => f.g === g).map(([k, f]) => `<option value="${k}" ${k === t.frase ? "selected" : ""}>${esc(f.nome)}</option>`).join("")}</optgroup>`).join("")}</select></div>` : ""}
    <dl class="fatos">${t.ticket ? `<dt>Ticket</dt><dd class="mono">${esc(t.ticket)}</dd>` : ""}<dt>Base destino</dt><dd>${esc(r.destino || t.baseDestino || "—")}</dd>${t.assist ? `<dt>Atendente</dt><dd>${esc(t.assist)}</dd>` : ""}${t.dia ? `<dt>Consultado</dt><dd>${esc(t.dia.split("-").reverse().join("/"))} ${esc(t.hora || "")}</dd>` : ""}</dl>
    ${t.descricao ? `<div><div class="rotulo">Pedido do cliente</div><div class="desc">${esc(t.descricao)}</div></div>` : ""}
    ${evs.length ? `<div><div class="rotulo">Rastreio (mais recente primeiro)</div><ul class="eventos">${evs.slice(0, 8).map(e => `<li><span class="q">${esc(e.quando)}</span><span><span class="t">${esc(e.tipo)} · ${esc(e.base)}</span><br><span class="muted">${esc(e.texto || "")}</span></span></li>`).join("")}</ul></div>` : ""}
    ${probs.length ? `<div><div class="rotulo">Problemáticos</div><ul class="eventos">${probs.slice(0, 5).map(p => `<li><span class="q">${esc(p.quando)}</span><span>${esc(p.codigo)} · ${esc(String(p.nome).replace(/\./g, " "))} · ${esc(p.base)}</span></li>`).join("")}</ul></div>` : ""}
  </div>`;
}
function renderDetalhe() {
  const t = fila.find(x => x.id === selId), box = $("detalhe");
  const ativo = document.activeElement;
  if (consultando && t && ativo && box.contains(ativo) && /TEXTAREA|SELECT/.test(ativo.tagName)) return;
  if (!t) { box.innerHTML = `<div class="vazio"><p>Clique num ticket para ver os detalhes.</p></div>`; return; }
  box.innerHTML = htmlDetalhe(t, true);
  const fr = $("frase"); if (fr) fr.onchange = e => { t.frase = e.target.value || null; t.resposta = t.frase ? textoDaFrase(t.frase, t, t.res) : ""; registrar(t); renderDetalhe(); };
  const rs = $("resp"); if (rs) rs.oninput = e => { t.resposta = e.target.value; registrar(t); };
  const rl = $("enc-linha"); if (rl) rl.oninput = e => { t.linhaEnc = e.target.value; registrar(t); renderEnc(); };
}
$("detalhe").addEventListener("click", async e => {
  const b = e.target.closest("[data-acao]"); if (!b) return;
  const t = fila.find(x => x.id === selId); if (!t) return;
  const a = b.dataset.acao;
  if (a === "cp-rem") copiar(t.remessa, "Remessa copiada.");
  if (a === "cp-resp") copiar($("resp") ? $("resp").value : t.resposta, "Frase copiada. Cole na resposta do ticket.");
  if (a === "cp-enc") copiar(t.linhaEnc, "Linha de encaminhamento copiada.");
  if (a === "feito") { t.feito = !t.feito; registrar(t); if (t.feito) proximo(); else render(); }
  if (a === "reconsultar") {
    if (consultando) { toast("Espere a consulta da fila terminar."); return; }
    b.disabled = true;
    try { await consultarUm(t); toast("Remessa reconsultada."); }
    catch (err) { toast(FATAIS.includes(err.message) ? msgErro(err) : "Não consegui consultar: " + t.erro); }
    render();
  }
});
function proximo() {
  const lista = visiveis(), i = lista.findIndex(x => x.id === selId);
  const n = lista.slice(i + 1).find(x => !x.feito) || lista.find(x => !x.feito);
  selId = n ? n.id : selId; render();
}

// ---------------- mensagem para a base ----------------
function renderEnc() {
  const so = $("enc-pend").checked, saud = $("enc-saud").value, modo = $("enc-grupo").value;
  const itens = fila.filter(t => t.res && t.res.cor === "amarelo" && (!so || !t.feito) && (!filtro.assist || t.assist === filtro.assist));
  const nomeGrupo = t => modo === "base" ? (t.res.destino || t.baseDestino || "Sem base") :
    (t.tipo === "Interceptação" ? "interceptação" : t.tipo === "Complemento de endereço" ? "complemento de endereço" : "agilização / posicionamento");
  const grupos = {};
  for (const t of itens) (grupos[nomeGrupo(t)] = grupos[nomeGrupo(t)] || []).push(t);
  const partes = Object.entries(grupos).map(([g, ts]) => `${saud} Seguem tickets de ${modo === "base" ? "agilização / posicionamento da base " + g : g}:\n\n` + ts.map(t => t.linhaEnc || linhaEnc(t, t.res, responsavel(t, t.res))).join("\n\n"));
  $("enc-texto").value = partes.join("\n\n\n");
  const semResp = itens.filter(t => !responsavel(t, t.res)).length;
  $("enc-info").textContent = itens.length ? `${itens.length} ticket(s) para encaminhar.${semResp ? ` ${semResp} sem @responsável: cadastre em Configurações.` : ""}` : "Nenhum ticket amarelo para encaminhar. Consulte a fila primeiro.";
}
["enc-pend", "enc-saud", "enc-grupo"].forEach(i => $(i).onchange = renderEnc);
$("enc-copiar").onclick = () => copiar($("enc-texto").value, "Mensagem copiada. Cole no grupo das bases.");

// ---------------- histórico ----------------
function renderHist() {
  const dias = [...new Set(historico.map(h => h.dia))].sort().reverse();
  const dSel = $("h-dia").value;
  $("h-dia").innerHTML = `<option value="">Todos</option>` + dias.map(d => `<option value="${d}" ${d === dSel ? "selected" : ""}>${d.split("-").reverse().join("/")}</option>`).join("");
  const cor = $("h-cor").value, sit = $("h-sit").value, busca = $("h-busca").value.trim();
  const lista = historico.filter(h => (!dSel || h.dia === dSel) && (!cor || h.cor === cor) && (!sit || h.situacao === sit) && (!busca || h.remessa.includes(busca)));
  $("hist-vazio").hidden = historico.length > 0;
  $("hist-corpo").innerHTML = lista.map(h => `<tr data-id="${esc(h.id)}" class="${h.cor}" aria-current="${h.id === hSel}"><td></td>
    <td class="mono">${esc(h.dia.split("-").reverse().join("/"))} ${esc(h.hora)}</td>
    <td><span class="mono">${esc(h.remessa)}</span>${h.vip ? '<span class="tag vip">VIP</span>' : ""}</td><td>${esc(h.tipo)}</td>
    <td><span class="pill ${h.cor}">${esc(ROTULO_COR[h.cor])}</span><div class="muted">${esc(h.situacao ? SITUACOES[h.situacao] : "")}</div></td>
    <td>${h.feito ? '<span class="pill ok">Feito</span>' : '<span class="muted">Pendente</span>'}</td></tr>`).join("");
  const h = historico.find(x => x.id === hSel);
  $("h-detalhe").innerHTML = h ? htmlDetalhe(h, false) : `<div class="vazio"><p>Clique num registro para ver a mensagem e a frase usadas.</p></div>`;
}
$("h-cor").innerHTML = `<option value="">Todas</option>` + Object.entries(ROTULO_COR).map(([k, v]) => `<option value="${k}">${v}</option>`).join("");
$("h-sit").innerHTML = `<option value="">Todas</option>` + Object.entries(SITUACOES).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("");
["h-dia", "h-cor", "h-sit"].forEach(i => $(i).onchange = renderHist);
$("h-busca").oninput = renderHist;
$("hist-corpo").addEventListener("click", e => { const tr = e.target.closest("tr"); if (!tr) return; hSel = tr.dataset.id; renderHist(); });
$("h-detalhe").addEventListener("click", e => {
  const b = e.target.closest("[data-acao]"); if (!b) return; const h = historico.find(x => x.id === hSel); if (!h) return;
  if (b.dataset.acao === "cp-rem") copiar(h.remessa, "Remessa copiada.");
  if (b.dataset.acao === "cp-resp") copiar(h.resposta, "Resposta copiada.");
  if (b.dataset.acao === "cp-enc") copiar(h.linhaEnc, "Linha de encaminhamento copiada.");
});
$("h-limpar").onclick = () => { $("h-confirmar").hidden = false; };
$("h-nao").onclick = () => { $("h-confirmar").hidden = true; };
$("h-sim").onclick = async () => { historico = []; await armazenamento.set({ historico }); $("h-confirmar").hidden = true; hSel = null; renderHist(); toast("Histórico apagado."); };

// ---------------- Excel ----------------
const EXTRAS = ["Ação", "Situação do rastreio", "Motivo", "Último evento", "Data do último evento", "Base do último evento", "Frase", "Resposta", "Mensagem para a base", "Trabalho"];
function extras(t) {
  const r = t.res;
  return r ? [ROTULO_COR[r.cor], r.situacao ? SITUACOES[r.situacao] : "", r.motivo || "", r.ultimo ? r.ultimo.tipo : "", r.ultimo ? r.ultimo.quando : "", r.ultimo ? r.ultimo.base : "",
    t.frase && FRASES[t.frase] ? FRASES[t.frase].nome : "", t.resposta || "", t.linhaEnc || "", t.feito ? "Feito" : "Pendente"]
    : [t.erro ? "Erro na consulta" : "Não consultado", "", t.erro || "", "", "", "", "", "", "", t.feito ? "Feito" : "Pendente"];
}
async function baixarXlsx(nomeArq, cab, linhas, cores) {
  const book = new ExcelJS.Workbook();
  const ws = book.addWorksheet("Tickets", { views: [{ state: "frozen", ySplit: 1 }] });
  ws.addRow(cab);
  ws.getRow(1).font = { bold: true }; ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD9DEE4" } };
  linhas.forEach((vals, i) => {
    const row = ws.addRow(vals);
    const argb = ARGB[cores[i]];
    if (argb) row.eachCell({ includeEmpty: true }, c => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb } }; });
    row.alignment = { vertical: "top", wrapText: false };
  });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cab.length } };
  ws.columns.forEach((c, i) => { c.width = Math.min(45, Math.max(10, String(cab[i] || "").length + 2)); });
  // resumo
  const rs = book.addWorksheet("Resumo");
  rs.addRow(["Ação", "Quantidade"]).font = { bold: true };
  for (const [k, v] of Object.entries(ROTULO_COR)) { const r = rs.addRow([v, cores.filter(c => c === k).length]); r.getCell(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: ARGB[k] } }; }
  const re = rs.addRow(["Erro na consulta", cores.filter(c => c === "erro").length]); re.getCell(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: ARGB.erro } };
  rs.addRow(["Não consultado", cores.filter(c => !c).length]);
  rs.getColumn(1).width = 24; rs.getColumn(2).width = 12;
  const buf = await book.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a"); a.href = url; a.download = nomeArq; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
$("baixar").onclick = async () => {
  if (!arqBuffer) { toast("Carregue a planilha primeiro."); return; }
  try {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(arqBuffer.slice(0));
    const ws = book.getWorksheet(abaAtual);
    if (!ws) throw new Error("não achei a aba " + abaAtual);
    const ncol = Math.max(ws.columnCount, cabecalho.length);
    let pintadas = 0;
    for (const t of fila) {
      const cor = t.res ? t.res.cor : t.erro ? "erro" : "";
      const argb = ARGB[cor]; if (!argb || !t.linhaExcel) continue;
      const row = ws.getRow(t.linhaExcel);
      for (let c = 1; c <= ncol; c++) {
        const cel = row.getCell(c);
        // copia o estilo antes de pintar: na planilha da empresa várias células dividem o mesmo estilo
        cel.style = Object.assign({}, cel.style, { fill: { type: "pattern", pattern: "solid", fgColor: { argb } } });
      }
      pintadas++;
    }
    const buf = await book.xlsx.writeBuffer();
    const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    const el = document.createElement("a"); el.href = url; el.download = arqNome.replace(/\.(xlsx|xls|csv)$/i, "") + ".xlsx"; document.body.appendChild(el); el.click(); el.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast(`Planilha gerada: ${pintadas} linha(s) pintadas. Verde = fechar, amarelo = encaminhar.`);
  } catch (e) { toast("Não consegui pintar a planilha (ela precisa ser .xlsx): " + e.message); }
};
$("h-baixar").onclick = async () => {
  if (!historico.length) { toast("O histórico está vazio."); return; }
  const cab = ["Data", "Hora", "Ticket", "Remessa", "Tipo", "VIP", "Base destino", "Ação", "Situação", "Motivo", "Último evento", "Data último evento", "Frase", "Resposta", "Mensagem para a base", "Trabalho"];
  const linhas = historico.map(h => [h.dia, h.hora, h.ticket, h.remessa, h.tipo, h.vip ? "VIP" : "", h.baseDestino, ROTULO_COR[h.cor], h.situacao ? SITUACOES[h.situacao] : "", h.motivo,
    h.ultimo ? h.ultimo.tipo : "", h.ultimo ? h.ultimo.quando : "", h.frase && FRASES[h.frase] ? FRASES[h.frase].nome : "", h.resposta, h.linhaEnc, h.feito ? "Feito" : "Pendente"]);
  try { await baixarXlsx(`historico-tickets-${hojeISO()}.xlsx`, cab, linhas, historico.map(h => h.cor)); } catch (e) { toast("Não consegui gerar o Excel: " + e.message); }
};

// ---------------- configurações ----------------
function renderConf() {
  $("c-resp").value = Object.entries(config.respTexto || {}).map(([b, r]) => `${b};${r}`).join("\n");
  $("c-vel").value = config.velocidade === "personalizado" ? "personalizado" : "normal"; $("c-seg").value = String(config.segundos || 1.5).replace(".", ",");
  $("c-seg-campo").hidden = $("c-vel").value !== "personalizado";
  $("c-pausa-curta").checked = config.pausaCurta !== false;
  renderContador();
}
$("c-salvar").onclick = async () => {
  const respTexto = {}, resp = {};
  for (const l of $("c-resp").value.split(/\r?\n/)) {
    const [b, r] = l.split(/[;\t]/).map(s => (s || "").trim());
    if (b && r) { respTexto[b] = r.startsWith("@") ? r : "@" + r; resp[chaveBase(b)] = respTexto[b]; }
  }
  config.respTexto = respTexto; config.resp = resp;
  config.velocidade = $("c-vel").value;
  config.pausaCurta = $("c-pausa-curta").checked;
  config.segundos = Math.max(1.5, Math.min(300, parseFloat(String($("c-seg").value).replace(",", ".")) || 1.5));
  await armazenamento.set({ config });
  renderConf(); renderEnc(); toast("Configurações salvas.");
};
$("c-vel").onchange = () => { $("c-seg-campo").hidden = $("c-vel").value !== "personalizado"; };
$("c-da-planilha").onclick = () => {
  const novos = fila.filter(t => t.lider && t.baseDestino);
  if (!novos.length) { toast("A planilha carregada não tem a coluna LIDER preenchida."); return; }
  const linhas = new Map($("c-resp").value.split(/\r?\n/).filter(Boolean).map(l => [l.split(/[;\t]/)[0].trim(), l]));
  for (const t of novos) if (!linhas.has(t.baseDestino)) linhas.set(t.baseDestino, `${t.baseDestino};${t.lider.startsWith("@") ? t.lider : "@" + t.lider}`);
  $("c-resp").value = [...linhas.values()].join("\n");
  toast("Responsáveis puxados da planilha. Confira e clique em Salvar.");
};

// ---------------- passos e tema ----------------
function renderPassos() {
  const temFila = fila.length > 0, consultados = fila.some(t => t.res), feitos = fila.some(t => t.feito);
  const est = [temFila, consultados, feitos, false];
  const agora = !temFila ? 0 : !consultados ? 1 : !feitos ? 2 : 3;
  ["p1", "p2", "p3", "p4"].forEach((id, i) => { $(id).className = est[i] && i !== agora ? "ok" : i === agora ? "agora" : ""; });
}
function aplicarTema(t) {
  document.documentElement.dataset.theme = t;
  $("tema").textContent = t === "dark" ? "Tema claro" : "Tema escuro";
  try { localStorage.setItem("rt-tema", t); } catch (e) {}
}
$("tema").onclick = () => aplicarTema(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
aplicarTema(document.documentElement.dataset.theme === "dark" ? "dark" : "light");

// ---------------- abas, cópia, aviso ----------------
document.querySelectorAll(".abas button").forEach(b => b.onclick = () => {
  document.querySelectorAll(".abas button").forEach(x => x.setAttribute("aria-selected", x === b));
  ["fila", "hist", "enc", "cep", "conf"].forEach(v => $("v-" + v).hidden = v !== b.dataset.aba);
  if (b.dataset.aba === "hist") renderHist();
  if (b.dataset.aba === "enc") renderEnc();
  if (b.dataset.aba === "cep") { renderCepCadastro(); renderCep(); }
  if (b.dataset.aba === "conf") renderConf();
});
async function copiar(txt, msg) {
  try { await navigator.clipboard.writeText(txt || ""); toast(msg); }
  catch (e) {
    const ta = document.createElement("textarea"); ta.value = txt || ""; document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); toast(msg); } catch (x) { toast("Não consegui copiar."); } ta.remove();
  }
}
let tToast; function toast(m) { const el = $("toast"); el.textContent = m; el.hidden = false; clearTimeout(tToast); tToast = setTimeout(() => el.hidden = true, 3200); }
$("con-check").onclick = verificarConexao;

// ================= Aba CEPs (setor de bases) =================
let cepBuffer = null, cepNome = "", cepAba = "", cepKeyCol = 0, cepFila = [], cepConsultando = false, cepPausado = false;
const cepFiltro = { busca: "", regiao: "" };

// formata CEP 8 dígitos como 00000-000
function cepFmt(c) { const s = String(c || "").replace(/\D/g, ""); return s.length === 8 ? s.slice(0, 5) + "-" + s.slice(5) : s; }
// região pelo começo do CEP (faixa mais específica ganha)
function regiaoDoCep(cep) {
  const c = String(cep || "").replace(/\D/g, ""); if (!c) return "";
  let best = null;
  for (const e of (config.cepRegioes || [])) {
    const p = String(e.p || "").replace(/\D/g, "");
    if (p && c.startsWith(p) && (!best || p.length > String(best.p).length)) best = e;
  }
  return best ? best.r : "";
}

// ---- cadastro CEP -> região ----
function renderCepCadastro() {
  const q = norm($("cep-cad-busca").value || "");
  const lista = (config.cepRegioes || []).map((e, i) => ({ e, i }))
    .filter(({ e }) => !q || norm(e.p).includes(q) || norm(e.r).includes(q))
    .sort((a, b) => String(a.e.p).localeCompare(String(b.e.p)));
  $("cep-cad-vazio").hidden = (config.cepRegioes || []).length > 0;
  $("cep-cad-corpo").innerHTML = lista.map(({ e, i }) =>
    `<tr data-i="${i}"><td class="mono">${esc(e.p)}</td><td>${esc(e.r)}</td><td style="white-space:nowrap"><button class="btn pequeno cad-edit" data-i="${i}">Editar</button> <button class="btn pequeno" data-del="${i}">Remover</button></td></tr>`).join("");
}
async function salvarCep() { try { await armazenamento.set({ config }); } catch (e) {} }
// uma faixa de CEP tem de 2 a 8 números (um pedido tem 15, então é barrado)
function faixaValida(p) { const d = String(p || "").replace(/\D/g, ""); return d.length >= 2 && d.length <= 8; }
function normFaixa(p) { let d = String(p || "").replace(/\D/g, ""); if (d.length === 8) d = d.slice(0, 5); return d; }
$("cep-cad-add").onclick = async () => {
  const bruto = String($("cep-cad-p").value || "").replace(/\D/g, ""), r = ($("cep-cad-r").value || "").trim();
  if (!bruto || !r) { toast("Preencha o começo do CEP e a região."); return; }
  if (!faixaValida(bruto)) { toast("O começo do CEP deve ter de 2 a 8 números. Isso parece um número de pedido, não um CEP."); return; }
  const p = normFaixa(bruto);
  config.cepRegioes = config.cepRegioes || [];
  const j = config.cepRegioes.findIndex(e => String(e.p) === p);
  if (j >= 0) config.cepRegioes[j].r = r; else config.cepRegioes.push({ p, r });
  $("cep-cad-p").value = ""; $("cep-cad-r").value = "";
  await salvarCep(); renderCepCadastro(); renderCep(); toast("Região cadastrada.");
};
$("cep-cad-r").addEventListener("keydown", e => { if (e.key === "Enter") $("cep-cad-add").click(); });
$("cep-cad-busca").oninput = renderCepCadastro;
// salvar cadastro em arquivo (.xlsx)
$("cep-cad-salvar").onclick = () => {
  const arr = (config.cepRegioes || []); if (!arr.length) { toast("O cadastro está vazio."); return; }
  const aoa = [["Começo do CEP", "Região"], ...arr.map(e => [String(e.p), e.r])];
  const ws = XLSX.utils.aoa_to_sheet(aoa); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "CEPs");
  const buf = XLSX.write(wb, { type: "array", bookType: "xlsx" });
  const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const el = document.createElement("a"); el.href = url; el.download = "cadastro-ceps.xlsx"; document.body.appendChild(el); el.click(); el.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  toast(`Cadastro salvo: ${arr.length} faixa(s).`);
};
// limpar todo o cadastro
$("cep-cad-limpar").onclick = () => { $("cep-cad-confirmar").hidden = false; };
$("cep-cad-limpar-nao").onclick = () => { $("cep-cad-confirmar").hidden = true; };
$("cep-cad-limpar-sim").onclick = async () => {
  config.cepRegioes = []; await salvarCep(); $("cep-cad-confirmar").hidden = true; renderCepCadastro(); renderCep(); toast("Cadastro de regiões apagado.");
};
// importar lista de CEP;Região (.csv ou .xlsx), 2 colunas
$("cep-cad-importar-btn").onclick = () => { const i = $("cep-cad-importar"); i.value = ""; i.click(); };
$("cep-cad-importar").addEventListener("change", e => {
  const f = e.target.files[0]; if (!f) return;
  const r = new FileReader();
  r.onload = async ev => {
    try {
      const wb = XLSX.read(ev.target.result, { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
      if (!aoa.length) { toast("A lista está vazia."); return; }
      // descobre as colunas pelo cabeçalho; ignora a coluna de "pedido"
      const cab = (aoa[0] || []).map(c => norm(c));
      let colFaixa = cab.findIndex(c => /come.*cep|^cep$|cep/.test(c) && !/pedido/.test(c));
      let colReg = cab.findIndex(c => /regi/.test(c));
      const temCab = colFaixa >= 0 || colReg >= 0;
      if (colFaixa < 0) colFaixa = 0;
      if (colReg < 0) colReg = (colFaixa === 0 ? 1 : 0);
      const mapa = new Map((config.cepRegioes || []).map(e => [String(e.p), e.r]));
      let novos = 0, pulados = 0;
      aoa.forEach((row, i) => {
        if (i === 0 && temCab) return; // pula o cabeçalho
        const bruto = String(row[colFaixa] == null ? "" : row[colFaixa]).replace(/\D/g, "");
        const reg = String(row[colReg] == null ? "" : row[colReg]).trim();
        if (!bruto || !reg) return;
        if (!faixaValida(bruto)) { pulados++; return; } // número de pedido etc.
        if (/^\d+$/.test(reg)) { pulados++; return; } // região não pode ser só número (é CEP)
        const p = normFaixa(bruto);
        if (!mapa.has(p)) novos++; mapa.set(p, reg);
      });
      config.cepRegioes = [...mapa.entries()].map(([p, r]) => ({ p, r }));
      await salvarCep(); renderCepCadastro(); renderCep();
      toast(`Lista importada: ${novos} nova(s)${pulados ? `, ${pulados} linha(s) ignorada(s)` : ""}. ${config.cepRegioes.length} no total.`);
    } catch (err) { toast("Não consegui ler a lista. Precisa ser .csv ou .xlsx com duas colunas: começo do CEP e região."); }
  };
  r.readAsArrayBuffer(f);
  e.target.value = "";
});
$("cep-cad-corpo").addEventListener("click", async e => {
  const del = e.target.closest("[data-del]");
  if (del) { config.cepRegioes.splice(+del.dataset.del, 1); await salvarCep(); renderCepCadastro(); renderCep(); toast("Faixa removida."); return; }
  const ed = e.target.closest(".cad-edit"); if (!ed) return;
  const i = +ed.dataset.i, item = config.cepRegioes[i]; if (!item) return;
  const tr = ed.closest("tr");
  tr.innerHTML = `<td><input type="text" class="ed-p" value="${esc(item.p)}" inputmode="numeric" style="width:90px"></td><td><input type="text" class="ed-r" value="${esc(item.r)}"></td><td style="white-space:nowrap"><button class="btn pequeno primario ed-ok">Salvar</button> <button class="btn pequeno ed-cancel">Cancelar</button></td>`;
  const inp = tr.querySelector(".ed-r"); inp.focus();
  const salvar = async () => {
    const np = String(tr.querySelector(".ed-p").value || "").replace(/\D/g, ""), nr = tr.querySelector(".ed-r").value.trim();
    if (!faixaValida(np)) { toast("O começo do CEP deve ter de 2 a 8 números."); return; }
    if (!nr) { toast("Escreva a região."); return; }
    config.cepRegioes[i] = { p: normFaixa(np), r: nr };
    await salvarCep(); renderCepCadastro(); renderCep(); toast("Faixa atualizada.");
  };
  tr.querySelector(".ed-ok").onclick = salvar;
  tr.querySelector(".ed-cancel").onclick = () => renderCepCadastro();
  inp.addEventListener("keydown", ev => { if (ev.key === "Enter") salvar(); if (ev.key === "Escape") renderCepCadastro(); });
});

// ---- carregar planilha do setor ----
$("cep-btn-arq").addEventListener("click", () => { const i = $("cep-arq"); i.value = ""; i.click(); });
$("cep-arq").addEventListener("change", e => {
  const f = e.target.files[0]; if (!f) return;
  const r = new FileReader();
  r.onload = ev => {
    try {
      if (cepConsultando) { toast("Espere a consulta terminar antes de trocar a planilha."); return; }
      cepBuffer = ev.target.result; cepNome = f.name; cepFila = [];
      const wb = XLSX.read(ev.target.result, { type: "array", cellDates: true });
      // escolhe a aba: a primeira com cabeçalho de pedido, senão a primeira
      let nome = wb.SheetNames.find(n => ((XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1 })[0]) || []).some(c => /pedido|remessa|rastreio/.test(norm(c)))) || wb.SheetNames[0];
      cepAba = nome;
      const ws = wb.Sheets[nome];
      const tudo = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "", blankrows: true });
      const cab = tudo[0] || [];
      cepKeyCol = cab.findIndex(c => /pedido|remessa|rastreio/.test(norm(c))); if (cepKeyCol < 0) cepKeyCol = 0;
      cepFila = tudo.slice(1).map(row => ({ pedido: valor(row[cepKeyCol]).replace(/\s+/g, ""), cep: "", regiao: "", erro: "" }))
        .filter(x => x.pedido);
      if (!cepFila.length) { toast("Não achei números de pedido nessa planilha."); return; }
      $("cep-btn-arq").textContent = "Trocar planilha";
      $("cep-consultar").disabled = false; $("cep-baixar").disabled = false;
      renderCep();
      toast(`${f.name}: ${cepFila.length} pedido(s). Coluna usada: "${esc(cab[cepKeyCol] || "A")}".`);
    } catch (err) { toast("Não consegui ler esse arquivo. Ele é um Excel (.xlsx)?"); }
  };
  r.readAsArrayBuffer(f);
  e.target.value = "";
});

// salvar/editar região direto na tabela: guarda pela faixa (começo do CEP, 5 dígitos por padrão)
$("cep-corpo").addEventListener("click", e => {
  const b = e.target.closest(".cep-edit"); if (!b) return;
  const tr = e.target.closest("tr"); const cep = String(tr.getAttribute("data-cep") || "").replace(/\D/g, ""); if (!cep) return;
  const faixa = cep.slice(0, 5), atual = regiaoDoCep(cep);
  const cel = tr.querySelector(".cep-reg-cel");
  cel.innerHTML = `<span class="cep-salvar-box"><input type="text" class="cep-reg-input" value="${esc(atual)}" placeholder="Nome da região"> <button class="btn pequeno primario cep-reg-ok">Salvar</button> <span class="muted" style="font-size:.75rem">faixa ${esc(faixa)}…</span></span>`;
  const inp = cel.querySelector(".cep-reg-input"); inp.focus(); inp.select();
  const salvar = async () => {
    const r = inp.value.trim(); if (!r) { renderCep(); return; }
    config.cepRegioes = config.cepRegioes || [];
    const j = config.cepRegioes.findIndex(x => String(x.p) === faixa);
    if (j >= 0) config.cepRegioes[j].r = r; else config.cepRegioes.push({ p: faixa, r });
    await salvarCep(); renderCepCadastro(); renderCep();
    toast(`Região salva para a faixa ${faixa}… (vale para os próximos CEPs dessa faixa).`);
  };
  cel.querySelector(".cep-reg-ok").onclick = salvar;
  inp.addEventListener("keydown", ev => { if (ev.key === "Enter") salvar(); if (ev.key === "Escape") renderCep(); });
});
$("cep-busca").oninput = e => { cepFiltro.busca = e.target.value; renderCep(); };
$("cep-filtro").onchange = e => { cepFiltro.regiao = e.target.value; renderCep(); };

function cepVisiveis() {
  const b = cepFiltro.busca.trim();
  return cepFila.filter(t =>
    (!b || t.pedido.includes(b) || t.cep.includes(b.replace(/\D/g, ""))) &&
    (!cepFiltro.regiao || (cepFiltro.regiao === "vazio" ? !t.regiao : t.regiao === cepFiltro.regiao)));
}
function renderCep() {
  // atualiza regiões (caso o cadastro tenha mudado)
  for (const t of cepFila) t.regiao = t.cep ? regiaoDoCep(t.cep) : "";
  const regs = [...new Set(cepFila.map(t => t.regiao).filter(Boolean))].sort();
  $("cep-filtro").innerHTML = `<option value="">Todas</option><option value="vazio">Sem região</option>` + regs.map(r => `<option${cepFiltro.regiao === r ? " selected" : ""}>${esc(r)}</option>`).join("");
  const lista = cepVisiveis();
  $("cep-vazio").hidden = cepFila.length > 0;
  $("cep-corpo").innerHTML = lista.map(t =>
    `<tr data-cep="${esc(t.cep || "")}"><td>${esc(t.pedido)}</td><td>${t.erro ? `<span class="cep-vazio-tag">${esc(t.erro)}</span>` : t.cep ? `<span class="cep-badge">${esc(cepFmt(t.cep))}</span>` : ""}</td>` +
    `<td class="cep-reg-cel">${t.cep ? (t.regiao ? `<span class="cep-regiao">${esc(t.regiao)}</span> <button class="btn pequeno cep-edit" title="Mudar a região">editar</button>` : `<button class="btn pequeno primario cep-edit">+ salvar região</button>`) : ""}</td></tr>`).join("");
  $("cep-consultar").disabled = cepConsultando || !cepFila.length;
}

// ---- buscar CEP ----
async function cepEsperaRitmo(seg) {
  while (cepPausado) { $("cep-prog-ritmo").textContent = "Pausado"; await espera(300); }
  if (!seg || seg <= 0) { $("cep-prog-ritmo").textContent = ""; return; }
  const fim = Date.now() + seg * 1000;
  while (Date.now() < fim || cepPausado) {
    if (cepPausado) { $("cep-prog-ritmo").textContent = "Pausado"; await espera(300); continue; }
    $("cep-prog-ritmo").textContent = `Próximo em ${Math.ceil((fim - Date.now()) / 1000)} s`; await espera(250);
  }
  $("cep-prog-ritmo").textContent = "";
}
$("cep-pausar").onclick = () => { cepPausado = !cepPausado; $("cep-pausar").textContent = cepPausado ? "Continuar" : "Pausar"; };
$("cep-consultar").onclick = async () => {
  if (!(await verificarConexao())) { toast("O rastreio não está pronto. Veja o aviso no topo."); return; }
  const alvo = cepFila.filter(t => !t.cep && !t.erro).length ? cepFila.filter(t => !t.cep && !t.erro) : cepFila;
  cepConsultando = true; cepPausado = false; $("cep-pausar").hidden = false; $("cep-pausar").textContent = "Pausar"; $("cep-prog").hidden = false;
  const seg = segundosPorRemessa(); let feitos = 0, erros = 0;
  const prog = () => { $("cep-prog-cheio").style.width = (100 * feitos / alvo.length) + "%"; $("cep-prog-txt").textContent = `${feitos} de ${alvo.length}${erros ? ` · ${erros} com erro` : ""}`; };
  prog(); renderCep();
  try {
    for (let i = 0; i < alvo.length; i++) {
      while (cepPausado) { $("cep-prog-ritmo").textContent = "Pausado"; await espera(300); }
      const t = alvo[i];
      try {
        const det = await api("detalhe", t.pedido);
        t.cep = (det && det.cep) ? String(det.cep) : ""; t.regiao = regiaoDoCep(t.cep); t.erro = t.cep ? "" : "sem CEP no rastreio";
      } catch (e) { if (FATAIS.includes(e.message)) throw e; erros++; t.erro = (MSG_ERRO[e.message] || e.message); }
      feitos++; prog(); renderCep();
      if (i + 1 < alvo.length) {
        if (config.pausaCurta && feitos % PAUSA_A_CADA === 0) await cepEsperaRitmo(Math.max(PAUSA_LONGA, seg));
        else await cepEsperaRitmo(seg);
      }
    }
    toast(`Pronto: ${feitos} pedido(s). ${cepFila.filter(t => t.cep).length} com CEP.`);
  } catch (e) { toast(msgErro(e)); verificarConexao(); }
  cepConsultando = false; $("cep-pausar").hidden = true; $("cep-prog-ritmo").textContent = ""; renderCep();
};

// ---- baixar planilha com CEP + Região (inseridas após a 1ª coluna) ----
$("cep-baixar").onclick = async () => {
  if (!cepBuffer) { toast("Carregue a planilha do setor primeiro."); return; }
  try {
    const wb = XLSX.read(cepBuffer.slice(0), { type: "array", cellDates: true });
    const ws = wb.Sheets[cepAba];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "", blankrows: true });
    const res = new Map(cepFila.map(t => [t.pedido, t]));
    const out = aoa.map((row, i) => {
      const r = row.slice();
      if (i === 0) { r.splice(1, 0, "CEP", "Região"); return r; }
      const t = res.get(valor(row[cepKeyCol]).replace(/\s+/g, ""));
      r.splice(1, 0, t ? t.cep : "", t ? t.regiao : "");
      return r;
    });
    const nws = XLSX.utils.aoa_to_sheet(out);
    const nwb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(nwb, nws, String(cepAba).slice(0, 31) || "Planilha");
    const buf = XLSX.write(nwb, { type: "array", bookType: "xlsx" });
    const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    const el = document.createElement("a"); el.href = url; el.download = cepNome.replace(/\.(xlsx|xls|csv)$/i, "") + "-CEP.xlsx"; document.body.appendChild(el); el.click(); el.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast(`Planilha gerada com CEP e Região (${cepFila.filter(t => t.cep).length} com CEP).`);
  } catch (e) { toast("Não consegui gerar a planilha: " + e.message); }
};

(async () => {
  try { await carregarStorage(); } catch (e) { toast("Não consegui ler o histórico salvo. Ele começa vazio."); }
  render(); verificarConexao();
})();
