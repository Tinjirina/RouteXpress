/* RouteXpress – página de Configurações: abas, salvar, notificações, chaves de API, senha e sessões.
   Depende do api() definido em auth.js. */
const q = (s) => document.querySelector(s);
const aviso = q("#aviso");
function toast(t, ok = true) {
  aviso.textContent = t;
  aviso.className = "aviso " + (ok ? "ok" : "err");
  aviso.hidden = false;
  clearTimeout(toast.id);
  toast.id = setTimeout(() => (aviso.hidden = true), 4500);
}
const falha = (e) => toast(e.message, false);

/* abas */
const abas = [...document.querySelectorAll(".tab")], paineis = [...document.querySelectorAll(".aba")];
function abrir(nome) {
  if (!paineis.some((p) => p.id === "aba-" + nome)) nome = "geral";
  abas.forEach((a) => a.classList.toggle("on", a.dataset.aba === nome));
  paineis.forEach((p) => (p.hidden = p.id !== "aba-" + nome));
  history.replaceState(null, "", "#" + nome);
}
abas.forEach((a) => a.addEventListener("click", () => abrir(a.dataset.aba)));
abrir(location.hash.slice(1));

/* carregar e salvar preferências (cada aba salva os campos que estão nela) */
api("/api/config").then((c) =>
  document.querySelectorAll("[data-k]").forEach((el) => {
    if (el.type === "checkbox") el.checked = !!c[el.dataset.k];
    else el.value = c[el.dataset.k] ?? "";
  })).catch(falha);
document.querySelectorAll("[data-salvar]").forEach((b) =>
  b.addEventListener("click", async () => {
    const dados = {};
    b.closest(".aba").querySelectorAll("[data-k]").forEach((el) => (dados[el.dataset.k] = el.type === "checkbox" ? el.checked : el.value));
    try { await api("/api/config", dados, "PUT"); toast("Alterações salvas."); } catch (e) { falha(e); }
  }));

/* notificações do navegador */
q('[data-k="n_navegador"]').addEventListener("change", async (e) => {
  if (!e.target.checked) return;
  if (!("Notification" in window)) { e.target.checked = false; return toast("Este navegador não suporta notificações.", false); }
  if (Notification.permission !== "granted" && (await Notification.requestPermission()) !== "granted") {
    e.target.checked = false;
    toast("O navegador negou a permissão para notificações.", false);
  }
});
q("#notif-teste").addEventListener("click", () => {
  if (!("Notification" in window) || Notification.permission !== "granted") return toast("Ative as notificações no navegador e permita quando ele perguntar.", false);
  new Notification("RouteXpress", { body: "Notificação de teste: tudo certo por aqui." });
});

/* chaves de API */
const quando = (s) => (s ? new Date(s.replace(" ", "T") + "Z").toLocaleString("pt-BR") : "nunca");
q("#curl-exemplo").textContent = `curl -H "Authorization: Bearer SUA_CHAVE" ${location.origin}/api/v1/entregas`;
async function listarChaves() {
  const lista = await api("/api/chaves"), corpo = q("#chaves-lista");
  corpo.replaceChildren();
  if (!lista.length) { corpo.innerHTML = '<tr><td colspan="5">Nenhuma chave criada ainda.</td></tr>'; return; }
  lista.forEach((c) => {
    const tr = document.createElement("tr");
    [c.nome, c.prefixo + "…", quando(c.criada_em), quando(c.ultimo_uso)].forEach((t) => {
      const td = document.createElement("td"); td.textContent = t; tr.appendChild(td);
    });
    const td = document.createElement("td"), b = document.createElement("button");
    b.className = "lnk"; b.textContent = "Revogar";
    b.onclick = async () => {
      if (!confirm("Revogar esta chave? Quem a usa perde o acesso.")) return;
      try { await api("/api/chaves/" + c.id, undefined, "DELETE"); toast("Chave revogada."); listarChaves(); } catch (e) { falha(e); }
    };
    td.appendChild(b); tr.appendChild(td); corpo.appendChild(tr);
  });
}
q("#chave-criar").addEventListener("click", async () => {
  try {
    const r = await api("/api/chaves", { nome: q("#chave-nome").value });
    q("#chave-valor").textContent = r.chave;
    q("#chave-nova").hidden = false;
    q("#curl-exemplo").textContent = `curl -H "Authorization: Bearer ${r.chave}" ${location.origin}/api/v1/entregas`;
    q("#chave-nome").value = "";
    listarChaves();
  } catch (e) { falha(e); }
});
q("#chave-copiar").addEventListener("click", () =>
  navigator.clipboard.writeText(q("#chave-valor").textContent).then(() => toast("Chave copiada."), () => toast("Não foi possível copiar. Selecione e copie manualmente.", false)));

/* segurança */
async function sessoes() { q("#sessoes-n").textContent = (await api("/api/conta/sessoes")).outras; }
q("#senha-salvar").addEventListener("click", async () => {
  if (q("#senha-nova").value !== q("#senha-conf").value) return toast("As senhas novas não coincidem.", false);
  try {
    await api("/api/conta/senha", { atual: q("#senha-atual").value, nova: q("#senha-nova").value });
    ["#senha-atual", "#senha-nova", "#senha-conf"].forEach((s) => (q(s).value = ""));
    toast("Senha alterada. As outras sessões foram encerradas.");
    sessoes();
  } catch (e) { falha(e); }
});
q("#sessoes-encerrar").addEventListener("click", async () => {
  try { await api("/api/conta/sessoes", undefined, "DELETE"); toast("Outras sessões encerradas."); sessoes(); } catch (e) { falha(e); }
});
listarChaves().catch(falha);
sessoes().catch(falha);
