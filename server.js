
"use strict";

const express = require("express");
const path = require("path");
const { pipeline } = require("stream/promises");

const app = express();
const PORT = process.env.PORT || 3000;

app.disable("x-powered-by");
app.use(express.json({ limit: "2mb" }));

const allowedProtocols = ["http:", "https:"];

function getBase(server) {
  const url = new URL(server);

  if (!allowedProtocols.includes(url.protocol)) {
    throw new Error("Protocolo inválido.");
  }

  return url.origin;
}

app.get("/health", (req, res) => {
  res.json({ ok: true, app: "StreamPlay" });
});

// Consulta Xtream
app.post("/api/xtream", async (req, res) => {
  try {
    const {
      server,
      username,
      password,
      action,
      category_id
    } = req.body || {};

    if (!server || !username || !password) {
      return res.status(400).json({
        error: "Preencha servidor, usuário e senha."
      });
    }

    const url = new URL("/player_api.php", getBase(server));

    url.searchParams.set("username", username);
    url.searchParams.set("password", password);

    if (action) url.searchParams.set("action", action);
    if (category_id) {
      url.searchParams.set("category_id", category_id);
    }

    const response = await fetch(url, {
      signal: AbortSignal.timeout(25000)
    });

    const data = await response.text();

    res.status(response.status)
      .type(response.headers.get("content-type") || "application/json")
      .send(data);

  } catch (error) {
    res.status(502).json({
      error: "Falha na conexão Xtream.",
      details: error.message
    });
  }
});

// Reprodução de conteúdo
app.get("/api/stream", async (req, res) => {
  let upstream;

  try {
    const {
      server,
      username,
      password,
      type,
      id,
      ext
    } = req.query;

    if (!server || !username || !password || !id) {
      return res.status(400).send("Dados incompletos.");
    }

    if (!["live", "movie", "series"].includes(type)) {
      return res.status(400).send("Tipo inválido.");
    }

    if (!/^\d+$/.test(String(id))) {
      return res.status(400).send("ID inválido.");
    }

    const extension = String(
      ext || (type === "live" ? "ts" : "mp4")
    );

    if (!/^[a-zA-Z0-9]{1,8}$/.test(extension)) {
      return res.status(400).send("Extensão inválida.");
    }

    const base = getBase(server);

    const url = new URL(
      `/${type}/${encodeURIComponent(username)}/${encodeURIComponent(password)}/${id}.${extension}`,
      base
    );

    const headers = {};

    if (req.headers.range) {
      headers.Range = req.headers.range;
    }

    if (req.headers["user-agent"]) {
      headers["User-Agent"] = req.headers["user-agent"];
    }

    upstream = await fetch(url, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(30000),
      redirect: "follow"
    });

    if (!upstream.ok) {
      return res.status(upstream.status)
        .send("Não foi possível obter o conteúdo.");
    }

    res.status(upstream.status);

    const forwardedHeaders = [
      "content-type",
      "content-length",
      "content-range",
      "accept-ranges"
    ];

    for (const header of forwardedHeaders) {
      const value = upstream.headers.get(header);
      if (value) res.setHeader(header, value);
    }

    res.setHeader("Cache-Control", "no-store");

    if (!upstream.body) {
      return res.end();
    }

    await pipeline(
      require("stream").Readable.fromWeb(upstream.body),
      res
    );

  } catch (error) {
    if (!res.headersSent) {
      res.status(502).send("Erro na transmissão.");
    } else {
      res.destroy(error);
    }
  }
});

// Arquivos do aplicativo
app.use(express.static(path.join(__dirname, "public")));

app.get("*", (req, res) => {
  res.sendFile(
    path.join(__dirname, "public", "index.html")
  );
});

app.listen(PORT, () => {
  console.log("StreamPlay iniciado na porta " + PORT);
});
