/*
 * Regras da triagem (VERSÃO DEMO).
 * As frases, situações e regras abaixo são FICTÍCIAS e genéricas, criadas só
 * para demonstrar o funcionamento da ferramenta. Para adaptar a outro processo,
 * edite este arquivo.
 */
const ASSINATURA = "Equipe de Atendimento";
const FIM = "Qualquer dúvida, estamos à disposição! 😊";
const OLA = "Olá! Tudo bem? ";

// Frases de resposta. Campos preenchidos sozinhos:
// {data} = dia do último evento, {prazo2}/{prazo3} = hoje + 2/3 dias,
// {problema} = problema registrado, {de}/{para} = local atual / base de destino, {saud} = Bom dia/Boa tarde/Boa noite
const FRASES = {
  // ---------- comuns ----------
  C_agil_prob: { g: "Comuns", nome: "Agilização – com problema na entrega", t: v => `${OLA}O pedido saiu para entrega, mas foi registrado como "${v.problema}". Já avisamos a base responsável e uma nova tentativa será feita com prioridade em até 48h. ${FIM}\n${ASSINATURA}` },
  C_agil: { g: "Comuns", nome: "Agilização", t: () => `${OLA}Já avisamos a base responsável e o pedido terá prioridade na próxima rota de entrega, em até 48h. ${FIM}\n${ASSINATURA}` },
  C_transito: { g: "Comuns", nome: "Em trânsito", t: v => `${OLA}O pedido está em transferência de ${v.de} para ${v.para}. Pedimos que aguarde até 72h para novas atualizações no rastreio. ${FIM}` },
  C_rota: { g: "Comuns", nome: "Em rota de entrega", t: v => `${OLA}O pedido saiu para entrega no dia ${v.data} 🚚. A finalização deve ocorrer em até 3 dias. ${FIM}` },
  C_entregue: { g: "Comuns", nome: "Entregue", t: () => `${OLA}Conforme o rastreio, o pedido foi entregue com sucesso. ${FIM}` },
  C_devolucao: { g: "Comuns", nome: "Em devolução", t: () => `${OLA}Conforme o rastreio, o pedido está em processo de devolução ao remetente. ${FIM}` },
  C_avaria: { g: "Comuns", nome: "Avaria", t: () => `${OLA}O pedido teve avaria registrada, o que impossibilitou a entrega. Orientamos acionar o remetente para o reembolso. ${FIM}` },
  C_extravio: { g: "Comuns", nome: "Extravio", t: () => `${OLA}Após análise, o pedido foi considerado extraviado. Orientamos acionar o remetente para o reembolso. Lamentamos o ocorrido. ${FIM}` },
  C_retido: { g: "Comuns", nome: "Retido para fiscalização", t: () => `${OLA}O pedido está retido para fiscalização. Assim que for liberado, seguirá para entrega. ${FIM}` },
  C_triagem: { g: "Comuns", nome: "Erro de triagem", t: () => `${OLA}Houve um erro de triagem com este pacote. A normalização deve ocorrer em até 10 dias e ele terá prioridade ao chegar na base. ${FIM}` },
  // ---------- VIP ----------
  V_agil_prob: { g: "VIP", nome: "VIP – agilização com problema", t: v => `${OLA}Seu pedido saiu para entrega, mas foi registrado como "${v.problema}". A base já está ciente e fará uma nova tentativa com prioridade até ${v.prazo2}. ${FIM}` },
  V_agil: { g: "VIP", nome: "VIP – agilização", t: v => `${OLA}A base responsável já está ciente da prioridade deste pedido. Pedimos que aguarde até ${v.prazo2}. ${FIM}` },
  V_transito: { g: "VIP", nome: "VIP – em transferência", t: v => `${OLA}Seu pedido está em transferência de ${v.de} para ${v.para}. A base de destino já sabe da prioridade. Pedimos que aguarde até ${v.prazo3}. ${FIM}` },
  V_entregue: { g: "VIP", nome: "VIP – entregue", t: () => `${OLA}Conforme o rastreio, a entrega foi finalizada com sucesso. ${FIM}` },
  // ---------- interceptação ----------
  I_base: { g: "Interceptação", nome: "Interceptação – pedido na base", t: () => `${OLA}Solicitação repassada à base, que vai iniciar a devolução. Aguarde até 72h para atualizações no rastreio.` },
  I_nao_chegou: { g: "Interceptação", nome: "Interceptação – ainda não chegou", t: () => `${OLA}O pedido ainda não chegou na base. Assim que chegar, a devolução será iniciada. Aguarde até 72h.` },
  I_rota: { g: "Interceptação", nome: "Interceptação – já em rota", t: () => `${OLA}O pedido já está em rota de entrega e não pode mais ser barrado. Oriente o destinatário a recusar o recebimento.` },
  I_entregue: { g: "Interceptação", nome: "Interceptação – já entregue", t: () => `${OLA}O pedido já foi entregue, então não é mais possível barrá-lo. ${FIM}` },
};

// Situação do rastreio -> rótulo
const SITUACOES = {
  na_base: "Parado na base de destino", em_transito: "Em transferência", em_rota: "Em rota de entrega",
  entregue: "Entregue", devolucao: "Em devolução", extravio: "Extravio", avariado: "Avaria", retido: "Retido para fiscalização",
  endereco: "Problema de endereço", ausencia: "Destinatário ausente", recusado: "Recusado pelo destinatário",
  galpao: "Retido no armazém", triagem: "Erro de triagem", desconhecido: "Não reconhecido", sem_rastreio: "Sem rastreio"
};
const CORES = { verde: "Só fechar", amarelo: "Encaminhar para a base", cinza: "Revisar manualmente" };

// Fecha com a frase
const SEM_ENC = new Set(["entregue", "devolucao", "avariado", "extravio", "triagem", "em_transito", "retido"]);
// Encaminha para a base
const COM_ENC = new Set(["na_base", "galpao", "em_rota", "endereco", "ausencia", "recusado"]);
// Pacote com fim definido: não há mais o que interceptar nem agilizar
const FINAL = new Set(["devolucao", "avariado", "extravio", "retido"]);

const FRASE_POR = {
  comum: { na_base: "C_agil", galpao: "C_agil", endereco: "C_agil_prob", ausencia: "C_agil_prob", recusado: "C_agil_prob", em_transito: "C_transito", em_rota: "C_rota", entregue: "C_entregue", devolucao: "C_devolucao", extravio: "C_extravio", avariado: "C_avaria", retido: "C_retido", triagem: "C_triagem" },
  vip: { na_base: "V_agil", galpao: "V_agil", endereco: "V_agil_prob", ausencia: "V_agil_prob", recusado: "V_agil_prob", em_transito: "V_transito", em_rota: "C_rota", entregue: "V_entregue", devolucao: "C_devolucao", extravio: "C_extravio", avariado: "C_avaria", retido: "C_retido", triagem: "C_triagem" },
  int: { na_base: "I_base", galpao: "I_base", em_transito: "I_nao_chegou", triagem: "I_nao_chegou", em_rota: "I_rota", entregue: "I_entregue", endereco: "I_base", ausencia: "I_base", recusado: "I_base" }
};
const NOME_PROBLEMA = { endereco: "Endereço incorreto", ausencia: "Destinatário ausente", recusado: "Recusado pelo destinatário" };

// ---------- utilitários ----------
function saudacao() { const h = new Date().getHours(); return h < 12 ? "Bom dia!" : h < 18 ? "Boa tarde!" : "Boa noite!"; }
const norm = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const chaveBase = s => String(s || "").toUpperCase().replace(/[\s\-_]/g, "");
function ddmm(iso) { const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] : "xx/xx"; }
function maisDias(n) { const d = new Date(); d.setDate(d.getDate() + n); return String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0"); }

// Texto do problema registrado -> situação
function situacaoDoProblema(nome) {
  const n = norm(nome);
  if (n.includes("extravi") || n.includes("perdid")) return "extravio";
  if (n.includes("avari") || n.includes("danific")) return "avariado";
  if (n.includes("fiscaliz")) return "retido";
  if (n.includes("triagem")) return "triagem";
  if (n.includes("endereco")) return "endereco";
  if (n.includes("ausen")) return "ausencia";
  if (n.includes("recus")) return "recusado";
  if (n.includes("devol")) return "devolucao";
  return null;
}
const causaDoTexto = e => { const m = String(e.texto || "").match(/motivo:\s*\[([^\]]+)\]/i); return m ? m[1] : ""; };

// Só busca a lista de problemas quando o último evento é um problema sem motivo escrito
function precisaProblematicos(eventos) {
  const ult = (eventos || []).slice().sort((a, b) => String(b.quando).localeCompare(String(a.quando)))[0];
  if (!ult) return false;
  return /problema/.test(norm(ult.tipo)) && !situacaoDoProblema(causaDoTexto(ult));
}

/*
 * t: ticket da planilha { remessa, tipo, vip, baseDestino, ... }
 * eventos: rastreio, problemas: lista de problemas registrados, det: detalhe do pedido
 */
function classificar(t, eventos, problemas, det) {
  const evs = (eventos || []).slice().sort((a, b) => String(b.quando).localeCompare(String(a.quando)));
  const ult = evs[0] || null;
  const destino = (det && det.baseEntrega) || t.baseDestino || "";
  const r = (situacao, motivo) => ajustar(t, { situacao, motivo, ultimo: ult, destino });
  if (!ult) return { cor: "cinza", situacao: "sem_rastreio", motivo: "Nenhum evento de rastreio para essa remessa.", ultimo: null, destino };

  const txt = norm([ult.tipo, ult.texto].join(" "));
  const tem = (...k) => k.some(x => txt.includes(x));

  // 1) Estados finais
  if (tem("entregue", "assinatura")) return r("entregue", "Entrega registrada no rastreio");
  if (tem("devolu")) return r("devolucao", "Devolução registrada no rastreio");
  // 2) Problema registrado: motivo escrito no evento, senão a lista de problemas
  if (tem("problema")) {
    const causa = causaDoTexto(ult);
    let sit = situacaoDoProblema(causa);
    const p = (problemas || [])[0];
    if (!sit && p) sit = situacaoDoProblema(p.nome);
    if (sit) { const c = r(sit, `Problema: ${causa || p.nome} em ${ult.base} (${ult.quando})`); c.problema = NOME_PROBLEMA[sit] || causa || p.nome; return c; }
    return { cor: "cinza", situacao: "desconhecido", motivo: `Problema que a ferramenta não conhece: "${causa || ult.tipo}". Confira manualmente.`, ultimo: ult, destino };
  }
  // 3) Em rota / armazém
  if (tem("saiu para entrega")) return r("em_rota", `Saiu para entrega em ${ult.base} (${ult.quando})`);
  if (tem("armazem")) return r("galpao", `Retido no armazém em ${ult.base} (${ult.quando})`);
  // 4) Posição do pacote
  if (!destino) return { cor: "cinza", situacao: "desconhecido", motivo: `Sem base de destino para comparar. Último evento: ${ult.tipo} em ${ult.base}.`, ultimo: ult, destino };
  if (chaveBase(ult.base) === chaveBase(destino)) return r("na_base", `Parado na base de destino (${ult.base}) desde ${ult.quando}`);
  return r("em_transito", `Em transferência: último evento em ${ult.base}, destino ${destino}`);
}

// Ajustes por tipo de ticket
function ajustar(t, c) {
  const tipo = norm(t.tipo);
  const inter = tipo.includes("intercep"), compl = tipo.includes("complemento");
  const s = c.situacao;
  let cor = SEM_ENC.has(s) ? "verde" : COM_ENC.has(s) ? "amarelo" : "cinza";
  if (inter && !FINAL.has(s)) {
    // ainda dá para barrar: encaminha para a base (entregue fecha)
    cor = s === "entregue" ? "verde" : "amarelo";
    c.motivo += cor === "amarelo" ? ". Interceptação: a base precisa barrar." : ". Já entregue: não dá mais para barrar.";
  } else if (compl && !FINAL.has(s) && s !== "entregue") {
    cor = "amarelo";
    c.motivo += ". Complemento de endereço: a base precisa do endereço novo.";
  }
  c.cor = cor;
  return c;
}

function escolherFrase(t, c) {
  if (!c || !c.situacao) return null;
  const tipo = norm(t.tipo);
  if (tipo.includes("intercep") && !FINAL.has(c.situacao)) return FRASE_POR.int[c.situacao] || null;
  return (FRASE_POR[t.vip ? "vip" : "comum"])[c.situacao] || null;
}
function camposDaFrase(t, c) {
  const ult = c && c.ultimo;
  return {
    data: ddmm(ult && ult.quando), prazo2: maisDias(2), prazo3: maisDias(3),
    problema: (c && c.problema) || "problema na entrega",
    de: (ult && ult.base) || "base atual", para: (c && c.destino) || t.baseDestino || "base de destino",
    saud: saudacao()
  };
}
function textoDaFrase(chave, t, c) { const f = FRASES[chave]; return f ? f.t(camposDaFrase(t, c || {})) : ""; }
function linhaEnc(t, c, responsavel) {
  return `• ${t.remessa}   ${c.destino || t.baseDestino || ""}   ${t.tipo}   ${String(t.descricao || "").slice(0, 220)}${responsavel ? "   " + responsavel : ""}`;
}

if (typeof module !== "undefined") module.exports = { classificar, escolherFrase, textoDaFrase, linhaEnc, FRASES, SITUACOES };
