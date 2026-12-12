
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
    const {
      server,
      username,
      password,
      ...params
    } = req.body || {};

    if (!server || !username || !password) {
      return res.status(400).json({
        error: "Preencha servidor, usuário e senha."
      });
    }

    const base = new URL(server);

    if (!["http:", "https:"].includes(base.protocol)) {
      return res.status(400).json({
        error: "Endereço do servidor inválido."
      });
    }

    base.search = "";
    base.hash = "";

    let endpoint;

    if (/\/player_api\.php$/i.test(base.pathname)) {
      endpoint = base;
    } else {
      base.pathname = base.pathname.replace(/\/+$/, "") + "/";
      endpoint = new URL("player_api.php", base);
    }

    endpoint.searchParams.set("username", username);
    endpoint.searchParams.set("password", password);

    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== "") {
        endpoint.searchParams.set(key, String(value));
      }
    }

    const response = await fetch(endpoint, {
      method: "GET",
      headers: {
        "Accept": "application/json"
      },
      signal: AbortSignal.timeout(25000)
    });

    const data = await response.text();

    res.status(response.status)
      .type(response.headers.get("content-type") || "text/plain")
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
