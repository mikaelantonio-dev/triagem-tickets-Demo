/*
 * Armazenamento da demo: usa o localStorage do navegador
 * (na versão extensão era chrome.storage.local, com a mesma interface).
 */
const armazenamento = {
  async get(chaves) {
    const out = {};
    for (const k of chaves) { try { const v = localStorage.getItem("tt-" + k); if (v) out[k] = JSON.parse(v); } catch (e) {} }
    return out;
  },
  async set(obj) {
    for (const [k, v] of Object.entries(obj)) { try { localStorage.setItem("tt-" + k, JSON.stringify(v)); } catch (e) {} }
  }
};
