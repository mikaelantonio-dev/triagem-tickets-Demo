/*
 * API SIMULADA (versão demo).
 * Na versão original, estas consultas iam a um sistema de rastreio interno.
 * Aqui elas geram eventos FICTÍCIOS, com um pequeno atraso, para que a ferramenta
 * funcione inteira no navegador sem depender de nenhum sistema externo.
 */
const APISimulada = (() => {
  const espera = ms => new Promise(r => setTimeout(r, ms));
  const BASES = ["Base Recife 01", "Base Olinda 02", "Base Caruaru 03", "Base Paulista 04"];
  const CENTRO = "Centro de Distribuição PE";
  // Mesmo número de remessa sempre gera o mesmo cenário
  function hash(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; }
  function data(diasAtras, hora) {
    const d = new Date(); d.setDate(d.getDate() - diasAtras);
    return d.toISOString().slice(0, 10) + " " + hora;
  }
  const CENARIOS = [
    (b) => [ev(2, "08:40:00", "Chegada na base", b, "Pacote recebido na base")],
    (b) => [ev(1, "15:22:00", "Entregue", b, "Pedido entregue ao destinatário")],
    (b) => [ev(1, "11:05:00", "Problema na entrega", b, "Tentativa sem sucesso, motivo: [Destinatário ausente]")],
    (b) => [ev(1, "07:50:00", "Em transferência", CENTRO, "Pacote em transferência para a base de destino")],
    (b) => [ev(0, "08:15:00", "Saiu para entrega", b, "Pacote saiu para entrega")],
    (b) => [ev(3, "16:00:00", "Devolução", b, "Pacote em devolução ao remetente")],
    (b) => [ev(1, "13:10:00", "Entrada no armazém", b, "Pacote retido no armazém")],
    (b) => [ev(1, "10:31:00", "Problema na entrega", b, "Tentativa sem sucesso, motivo: [Endereço incorreto]")],
    (b) => [ev(1, "09:44:00", "Problema na entrega", b, "Tentativa sem sucesso, motivo: [Ocorrência não catalogada]")],
  ];
  function ev(dias, hora, tipo, base, texto) { return { quando: data(dias, hora), tipo, base, texto }; }

  return {
    async status() { await espera(150); return { pronto: true }; },
    async rastreio(remessas) {
      await espera(250 + Math.random() * 250);
      const out = {};
      for (const r of remessas) {
        const h = hash(r), base = BASES[h % BASES.length];
        const origem = ev(4, "09:12:00", "Expedição", CENTRO, "Pacote expedido do centro de distribuição");
        out[r] = [origem, ...CENARIOS[h % CENARIOS.length](base)];
      }
      return out;
    },
    async problematicos() { await espera(200); return []; },
    async detalhe(remessa) {
      await espera(250);
      const h = hash(remessa);
      const ceps = ["50010120", "53020450", "55014300", "54400210", "50010880", "53020110"];
      return { baseEntrega: BASES[h % BASES.length], cep: ceps[h % ceps.length] };
    }
  };
})();
