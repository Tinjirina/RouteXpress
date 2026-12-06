/* RouteXpress – login, cadastro, sessão e logout (conversa com server.js) */
async function api(url, corpo, metodo) {
  const r = await fetch(url, {
    method: metodo || (corpo === undefined ? "GET" : "POST"),
    headers: { "Content-Type": "application/json" },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.erro || "Algo deu errado. Tente novamente.");
  return d;
}
const iniciais = (n) => n.trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
const caixaErro = document.getElementById("erro");
const mostrarErro = (t) => { caixaErro.textContent = t; caixaErro.hidden = !t; };

function formulario(id, rota) {
  const f = document.getElementById(id);
  if (!f) return;
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    mostrarErro("");
    const dados = Object.fromEntries(new FormData(f));
    if (dados.confirmar !== undefined && dados.confirmar !== dados.senha) return mostrarErro("As senhas não coincidem.");
    const botao = f.querySelector("button[type=submit]");
    botao.disabled = true;
    try { await api(rota, dados); location.href = "dashboard.html"; }
    catch (err) { mostrarErro(err.message); botao.disabled = false; }
  });
}
formulario("form-login", "/api/login");
formulario("form-cadastro", "/api/cadastro");

// páginas internas: mostra o nome de quem entrou e ativa o "Sair"
if (document.querySelector(".shell")) {
  api("/api/eu").then((eu) => {
    const nome = document.querySelector(".me b"), avatar = document.querySelector(".me .av");
    if (nome) nome.textContent = eu.nome;
    if (avatar) avatar.textContent = iniciais(eu.nome);
  }).catch(() => (location.href = "login.html"));
  document.querySelector(".out")?.addEventListener("click", async (e) => {
    e.preventDefault();
    await api("/api/logout", {}).catch(() => {});
    location.href = "conheca.html";
  });
}
