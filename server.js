/* RouteXpress – servidor (Node + Express + SQLite)
   Requer Node 22.13 ou mais novo.  Rodar:  npm install  →  npm start  →  abrir http://localhost:3000
   As contas ficam em data/routexpress.db. Senhas são guardadas com scrypt + salt (nunca em texto puro). */
const express = require("express");
const { DatabaseSync } = require("node:sqlite"); // SQLite embutido no Node (sem instalar nada nativo)
const crypto = require("crypto");
const { promisify } = require("util");
const path = require("path");
const fs = require("fs");

const scrypt = promisify(crypto.scrypt);
const PORT = process.env.PORT || 3000;
const PRODUCAO = process.env.NODE_ENV === "production";
const SETE_DIAS = 7 * 24 * 60 * 60 * 1000;
const JANELA = 15 * 60 * 1000;
const PAGINAS_PRIVADAS = ["dashboard", "entregas", "motoristas", "produtos", "roteirizacao", "configuracoes"];
const SENHA_FALSA = `${"00".repeat(16)}:${"00".repeat(64)}`; // gasta o mesmo tempo quando o e-mail não existe

// Em hospedagem, aponte DATA_DIR para o disco persistente (senão as contas somem a cada reinício)
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, "routexpress.db"));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS usuarios (
    id INTEGER PRIMARY KEY, nome TEXT NOT NULL, email TEXT NOT NULL UNIQUE, tipo TEXT NOT NULL,
    senha_hash TEXT NOT NULL, criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS sessoes (
    token_hash TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    expira_em INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS configuracoes (
    usuario_id INTEGER PRIMARY KEY REFERENCES usuarios(id) ON DELETE CASCADE, dados TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS chaves_api (
    id INTEGER PRIMARY KEY, usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    nome TEXT NOT NULL, prefixo TEXT NOT NULL, chave_hash TEXT NOT NULL UNIQUE,
    criada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, ultimo_uso TEXT);
`);

const sha = (t) => crypto.createHash("sha256").update(t).digest("hex");
async function hashSenha(senha) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString("hex")}:${(await scrypt(senha, salt, 64)).toString("hex")}`;
}
async function confereSenha(senha, guardado) {
  const [salt, h] = guardado.split(":");
  return crypto.timingSafeEqual(await scrypt(senha, Buffer.from(salt, "hex"), 64), Buffer.from(h, "hex"));
}
const cookies = (req) => Object.fromEntries((req.headers.cookie || "").split(";").map((c) => c.trim().split("=")).filter((p) => p[0]).map(([k, ...v]) => [k, v.join("=")]));
function abrirSessao(res, usuarioId) {
  const token = crypto.randomBytes(32).toString("hex");
  db.prepare("INSERT INTO sessoes VALUES (?,?,?)").run(sha(token), usuarioId, Date.now() + SETE_DIAS);
  res.cookie("rx_sessao", token, { httpOnly: true, sameSite: "lax", secure: PRODUCAO, maxAge: SETE_DIAS });
}
const erro = (res, status, msg) => res.status(status).json({ erro: msg });
const emailOk = (e) => typeof e === "string" && e.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());

// Conta de demonstração: em hospedagem gratuita o banco é apagado a cada reinício,
// então esta conta é recriada ao subir o servidor (defina DEMO_EMAIL e DEMO_SENHA com 8+ caracteres)
(async () => {
  const { DEMO_EMAIL, DEMO_SENHA } = process.env;
  if (!DEMO_EMAIL || !DEMO_SENHA || DEMO_SENHA.length < 8) return;
  const mail = DEMO_EMAIL.trim().toLowerCase();
  if (db.prepare("SELECT 1 FROM usuarios WHERE email = ?").get(mail)) return;
  db.prepare("INSERT INTO usuarios (nome, email, tipo, senha_hash) VALUES (?,?,?,?)").run("Admin RouteXpress", mail, "op", await hashSenha(DEMO_SENHA));
  console.log("Conta de demonstração criada:", mail);
})().catch(console.error);

const app = express();
if (PRODUCAO) app.set("trust proxy", 1); // atrás do proxy da hospedagem: usa o IP real do visitante
app.disable("x-powered-by");
app.use(express.json({ limit: "10kb" }));

// identifica quem está logado a partir do cookie de sessão
app.use((req, res, next) => {
  const token = cookies(req).rx_sessao;
  req.usuario = token
    ? db.prepare("SELECT u.id, u.nome, u.email, u.tipo FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id WHERE s.token_hash = ? AND s.expira_em > ?").get(sha(token), Date.now())
    : undefined;
  next();
});

// páginas internas só abrem com login
app.use((req, res, next) => {
  let p = req.path;
  try { p = decodeURIComponent(p); } catch { return erro(res, 400, "Requisição inválida."); }
  if (PAGINAS_PRIVADAS.includes(p.replace(/^\/|\.html$/gi, "").toLowerCase()) && !req.usuario) return res.redirect("/login.html");
  next();
});
app.get("/", (req, res) => res.redirect("/conheca.html")); // página inicial
app.use(express.static(path.join(__dirname, "public"), { extensions: ["html"] }));

app.post("/api/cadastro", async (req, res) => {
  const { nome, email, tipo, senha } = req.body || {};
  if (typeof nome !== "string" || nome.trim().length < 2 || nome.length > 100) return erro(res, 400, "Informe seu nome completo ou razão social.");
  if (!emailOk(email)) return erro(res, 400, "Informe um e-mail válido.");
  if (!["op", "driver", "client"].includes(tipo)) return erro(res, 400, "Escolha o seu perfil.");
  if (typeof senha !== "string" || senha.length < 8 || senha.length > 200) return erro(res, 400, "A senha precisa ter pelo menos 8 caracteres.");
  const mail = email.trim().toLowerCase();
  try {
    const { lastInsertRowid } = db.prepare("INSERT INTO usuarios (nome, email, tipo, senha_hash) VALUES (?,?,?,?)").run(nome.trim(), mail, tipo, await hashSenha(senha));
    abrirSessao(res, lastInsertRowid);
    res.status(201).json({ nome: nome.trim() });
  } catch (e) {
    if (/UNIQUE/i.test(e.message)) return erro(res, 409, "Este e-mail já está cadastrado.");
    console.error(e);
    erro(res, 500, "Não foi possível criar a conta agora.");
  }
});

const falhas = new Map(); // limite simples de tentativas por IP + e-mail
app.post("/api/login", async (req, res) => {
  const { email, senha } = req.body || {};
  if (typeof email !== "string" || typeof senha !== "string") return erro(res, 400, "Informe e-mail e senha.");
  const mail = email.trim().toLowerCase(), chave = `${req.ip}|${mail}`, f = falhas.get(chave);
  const recente = f && Date.now() - f.t < JANELA;
  if (recente && f.n >= 5) return erro(res, 429, "Muitas tentativas. Aguarde alguns minutos e tente de novo.");
  const u = db.prepare("SELECT * FROM usuarios WHERE email = ?").get(mail);
  const ok = await confereSenha(senha, u ? u.senha_hash : SENHA_FALSA);
  if (!u || !ok) {
    falhas.set(chave, { n: (recente ? f.n : 0) + 1, t: Date.now() });
    return erro(res, 401, "E-mail ou senha incorretos.");
  }
  falhas.delete(chave);
  db.prepare("DELETE FROM sessoes WHERE expira_em < ?").run(Date.now());
  abrirSessao(res, u.id);
  res.json({ nome: u.nome });
});

app.post("/api/logout", (req, res) => {
  const token = cookies(req).rx_sessao;
  if (token) db.prepare("DELETE FROM sessoes WHERE token_hash = ?").run(sha(token));
  res.clearCookie("rx_sessao");
  res.json({ ok: true });
});

app.get("/api/eu", (req, res) => (req.usuario ? res.json({ nome: req.usuario.nome, email: req.usuario.email, tipo: req.usuario.tipo }) : erro(res, 401, "Não autenticado.")));


/* ---------- Configurações da conta ---------- */
const exige = (req, res, next) => (req.usuario ? next() : erro(res, 401, "Não autenticado."));
const PADRAO = { fantasia: "", cnpj: "", suporte: "", fuso: "America/Sao_Paulo", rastreamento: true, comprovacao: true, whatsapp: false, n_navegador: false, n_atraso: true, n_entregue: true, n_atribuicao: false, n_resumo: false };
const BOOLEANOS = ["rastreamento", "comprovacao", "whatsapp", "n_navegador", "n_atraso", "n_entregue", "n_atribuicao", "n_resumo"];
const FUSOS = ["America/Sao_Paulo", "America/Manaus", "America/Noronha", "America/Rio_Branco"];
const lerConfig = (id) => { const l = db.prepare("SELECT dados FROM configuracoes WHERE usuario_id = ?").get(id); return { ...PADRAO, ...(l ? JSON.parse(l.dados) : {}) }; };

app.get("/api/config", exige, (req, res) => res.json(lerConfig(req.usuario.id)));
app.put("/api/config", exige, (req, res) => {
  const b = req.body || {}, c = lerConfig(req.usuario.id);
  for (const k of ["fantasia", "cnpj", "suporte"]) {
    if (!(k in b)) continue;
    if (typeof b[k] !== "string" || b[k].length > 100) return erro(res, 400, "Valor inválido em " + k + ".");
    c[k] = b[k].trim();
  }
  if (c.cnpj && !/^[\d./-]{1,18}$/.test(c.cnpj)) return erro(res, 400, "CNPJ inválido.");
  if (c.suporte && !emailOk(c.suporte)) return erro(res, 400, "Informe um e-mail de suporte válido.");
  if ("fuso" in b) { if (!FUSOS.includes(b.fuso)) return erro(res, 400, "Fuso horário inválido."); c.fuso = b.fuso; }
  for (const k of BOOLEANOS) if (k in b) { if (typeof b[k] !== "boolean") return erro(res, 400, "Valor inválido em " + k + "."); c[k] = b[k]; }
  db.prepare("INSERT INTO configuracoes VALUES (?, ?) ON CONFLICT(usuario_id) DO UPDATE SET dados = excluded.dados").run(req.usuario.id, JSON.stringify(c));
  res.json(c);
});

/* Segurança: trocar senha e encerrar outras sessões */
const tokenAtual = (req) => sha(cookies(req).rx_sessao || "");
const encerrarOutras = (req) => db.prepare("DELETE FROM sessoes WHERE usuario_id = ? AND token_hash <> ?").run(req.usuario.id, tokenAtual(req));
app.post("/api/conta/senha", exige, async (req, res) => {
  const { atual, nova } = req.body || {};
  if (typeof atual !== "string" || typeof nova !== "string") return erro(res, 400, "Preencha a senha atual e a nova.");
  if (nova.length < 8 || nova.length > 200) return erro(res, 400, "A nova senha precisa ter pelo menos 8 caracteres.");
  const u = db.prepare("SELECT senha_hash FROM usuarios WHERE id = ?").get(req.usuario.id);
  if (!(await confereSenha(atual, u.senha_hash))) return erro(res, 403, "A senha atual está incorreta.");
  db.prepare("UPDATE usuarios SET senha_hash = ? WHERE id = ?").run(await hashSenha(nova), req.usuario.id);
  encerrarOutras(req);
  res.json({ ok: true });
});
app.get("/api/conta/sessoes", exige, (req, res) =>
  res.json({ outras: db.prepare("SELECT COUNT(*) n FROM sessoes WHERE usuario_id = ? AND token_hash <> ? AND expira_em > ?").get(req.usuario.id, tokenAtual(req), Date.now()).n }));
app.delete("/api/conta/sessoes", exige, (req, res) => { encerrarOutras(req); res.json({ ok: true }); });

/* Integrações: chaves de API (guardadas só como hash; a chave completa aparece uma única vez) */
app.get("/api/chaves", exige, (req, res) =>
  res.json(db.prepare("SELECT id, nome, prefixo, criada_em, ultimo_uso FROM chaves_api WHERE usuario_id = ? ORDER BY id DESC").all(req.usuario.id)));
app.post("/api/chaves", exige, (req, res) => {
  const nome = typeof req.body?.nome === "string" ? req.body.nome.trim() : "";
  if (nome.length < 1 || nome.length > 60) return erro(res, 400, "Dê um nome à chave (até 60 caracteres).");
  if (db.prepare("SELECT COUNT(*) n FROM chaves_api WHERE usuario_id = ?").get(req.usuario.id).n >= 5) return erro(res, 400, "Limite de 5 chaves. Revogue uma para criar outra.");
  const chave = "rx_" + crypto.randomBytes(24).toString("hex");
  db.prepare("INSERT INTO chaves_api (usuario_id, nome, prefixo, chave_hash) VALUES (?,?,?,?)").run(req.usuario.id, nome, chave.slice(0, 10), sha(chave));
  res.status(201).json({ chave, nome });
});
app.delete("/api/chaves/:id", exige, (req, res) =>
  db.prepare("DELETE FROM chaves_api WHERE id = ? AND usuario_id = ?").run(Number(req.params.id), req.usuario.id).changes ? res.json({ ok: true }) : erro(res, 404, "Chave não encontrada."));

// API pública autenticada por chave:  curl -H "Authorization: Bearer rx_..." http://localhost:3000/api/v1/entregas
const ENTREGAS = [
  { codigo: "RX-10042", cliente: "Supermercado Silva", motorista: "Ricardo Oliveira", destino: "Rua das Palmeiras, 45", prioridade: "alta", status: "em_transito" },
  { codigo: "RX-10041", cliente: "Loja de Conveniência PA", motorista: "Ana Paula Souza", destino: "Av. Central, 1200", prioridade: "media", status: "entregue" },
  { codigo: "RX-10040", cliente: "Condomínio Solar", motorista: null, destino: "Rua 15 de Novembro, 99", prioridade: "baixa", status: "aguardando_coleta" },
  { codigo: "RX-10039", cliente: "Hospital Vida", motorista: "Carlos Alberto", destino: "Rua da Saúde, S/N", prioridade: "alta", status: "endereco_nao_encontrado" },
];
app.get("/api/v1/entregas", (req, res) => {
  const m = /^Bearer (rx_[0-9a-f]{48})$/.exec(req.headers.authorization || "");
  const k = m && db.prepare("SELECT id FROM chaves_api WHERE chave_hash = ?").get(sha(m[1]));
  if (!k) return erro(res, 401, "Chave de API ausente ou inválida.");
  db.prepare("UPDATE chaves_api SET ultimo_uso = CURRENT_TIMESTAMP WHERE id = ?").run(k.id);
  res.json({ dados: ENTREGAS });
});

app.use((err, req, res, next) => erro(res, 400, "Requisição inválida."));
app.listen(PORT, () => console.log(`RouteXpress rodando em http://localhost:${PORT}`));
