const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const UPSTREAM = "http://spacedns.online";

app.disable("x-powered-by");
app.use(express.json({ limit: "32kb" }));
app.use(express.static(path.join(__dirname, "public"), { extensions: ["html"] }));

const allowedEndpoints = new Set([
  "player_api.php",
  "get.php"
]);

app.get("/health", (_req, res) => res.json({ ok: true, app: "StreamPlay" }));

// Restricted proxy: fixed upstream host and fixed Xtream API endpoints.
// Credentials are accepted only in POST bodies and are never logged.
app.post("/api/xtream", async (req, res) => {
  try {
    const { username, password, endpoint = "player_api.php", params = {} } = req.body || {};
    if (!username || !password) return res.status(400).json({ error: "Informe usuário e senha." });
    if (String(username).length > 160 || String(password).length > 160) {
      return res.status(400).json({ error: "Credenciais inválidas." });
    }
    if (!allowedEndpoints.has(endpoint)) return res.status(400).json({ error: "Endpoint não permitido." });

    const url = new URL(endpoint, UPSTREAM + "/");
    url.searchParams.set("username", String(username));
    url.searchParams.set("password", String(password));

    if (params && typeof params === "object") {
      for (const [key, value] of Object.entries(params)) {
        if (!/^[a-zA-Z0-9_]+$/.test(key)) continue;
        if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
      }
    }
    if (endpoint === "get.php") {
      url.searchParams.set("type", "m3u_plus");
      url.searchParams.set("output", "ts");
    }

    const upstream = await fetch(url, {
      method: "GET",
      headers: { "Accept": "application/json, */*" },
      signal: AbortSignal.timeout(20000)
    });
    const body = await upstream.text();
    res.status(upstream.status);
    res.set("Cache-Control", "no-store");
    res.type(upstream.headers.get("content-type") || "text/plain");
    res.send(body);
  } catch (err) {
    const timeout = err && (err.name === "TimeoutError" || err.name === "AbortError");
    res.status(timeout ? 504 : 502).json({
      error: timeout ? "O servidor IPTV demorou para responder." : "Não foi possível conectar ao servidor IPTV.",
      detail: "Verifique o endereço e tente novamente."
    });
  }
});

app.get("*", (req, res, next) => {
  if (req.path.startsWith("/api/")) return res.status(404).json({ error: "Rota não encontrada." });
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, () => console.log(`StreamPlay rodando na porta ${PORT}`));
