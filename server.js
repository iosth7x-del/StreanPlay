
const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: "2mb" }));

app.get("/health", (req, res) => {
  res.json({ ok: true, app: "StreamPlay" });
});

app.post("/api/xtream", async (req, res) => {
  try {
    const { server, username, password, action, category_id } = req.body || {};

    if (!server || !username || !password) {
      return res.status(400).json({ error: "Preencha servidor, usuário e senha." });
    }

    const base = new URL(server);
    if (!["http:", "https:"].includes(base.protocol)) {
      return res.status(400).json({ error: "Endereço do servidor inválido." });
    }

    const url = new URL("/player_api.php", base.origin);
    url.searchParams.set("username", username);
    url.searchParams.set("password", password);

    if (action) url.searchParams.set("action", action);
    if (category_id) url.searchParams.set("category_id", category_id);

    const response = await fetch(url, {
      signal: AbortSignal.timeout(25000)
    });

    const data = await response.text();

    res.status(response.status)
      .type(response.headers.get("content-type") || "application/json")
      .send(data);

  } catch (error) {
    res.status(502).json({
      error: "Não foi possível consultar o servidor IPTV.",
      details: error.message
    });
  }
});

app.use(express.static(path.join(__dirname, "public")));

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, () => {
  console.log("StreamPlay iniciado na porta " + PORT);
});
