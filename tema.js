// Aplica o tema salvo antes da página aparecer (evita piscar).
try { document.documentElement.dataset.theme = localStorage.getItem("rt-tema") === "dark" ? "dark" : "light"; }
catch (e) { document.documentElement.dataset.theme = "light"; }
