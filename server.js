
"use strict";

const express = require("express");
const path = require("path");
const { Readable } = require("stream");
const { pipeline } = require("stream/promises");

const app = express();
const PORT = process.env.PORT || 3000;

app.disable("x-powered-by");
app.use(express.json({ limit: "2mb" }));

// Segurança: configure no Render os hosts autorizados.
const ALLOWED_HOSTS = (process.env.STREAM_ALLOWED_HOSTS || "")
  .split(",")
  .map(x => x.trim().toLowerCase())
  .filter(Boolean);

function validateServer(server) {
  const u = new URL(server);

  if (!["http:", "https:"].includes(u.protocol)) {
    throw new Error("Protocolo inválido.");
  }

  if (!ALLOWED_HOSTS.includes(u.hostname.toLowerCase())) {
    throw new Error("Servidor IPTV não autorizado. Configure STREAM_ALLOWED_HOSTS no Render.");
  }

  return u;
}

function validateUpstream(target, base) {
  const u = new URL(target);

  if (u.origin !== base.origin) {
    throw new Error("Endereço externo bloqueado.");
  }

  return u;
}

function credentials(req) {
  const { server, username, password } = req.query;

  if (!server || !username || !password) {
    throw new Error("Credenciais incompletas.");
  }

  return {
    base: validateServer(server),
    username: String(username),
    password: String(password)
  };
}

function upstreamHeaders(req) {
  const headers = {};

  if (req.headers.range) {
    headers.Range = req.headers.range;
  }

  headers["User-Agent"] = "StreamPlay/1.0";

  return headers;
}

app.get("/health", (req, res) => {
  res.json({ ok: true, app: "StreamPlay" });
});

// API Xtream
app.post("/api/xtream", async (req, res) => {
  try {
    const { server, username, password, action, category_id } =
      req.body || {};

    if (!server || !username || !password) {
      return res.status(400).json({
        error: "Preencha servidor, usuário e senha."
      });
    }

    const base = validateServer(server);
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
      error: error.message || "Falha na conexão Xtream."
    });
  }
});

// Monta o endereço original de um conteúdo Xtream.
function makeStreamUrl(base, user, pass, type, id, ext) {
  if (!["live", "movie", "series"].includes(type)) {
    throw new Error("Tipo inválido.");
  }

  if (!/^\d+$/.test(String(id))) {
    throw new Error("Identificador inválido.");
  }

  if (!/^[a-zA-Z0-9]{1,8}$/.test(String(ext))) {
    throw new Error("Extensão inválida.");
  }

  return new URL(
    `/${type}/${encodeURIComponent(user)}/${encodeURIComponent(pass)}/${id}.${ext}`,
    base.origin
  );
}

// Proxy para vídeo convencional e segmentos.
app.get("/api/stream", async (req, res) => {
  try {
    const { base, username, password } = credentials(req);
    const { type, id, ext } = req.query;

    const url = makeStreamUrl(
      base,
      username,
      password,
      type,
      id,
      ext || (type === "live" ? "ts" : "mp4")
    );

    await proxyResource(req, res, url, base);

  } catch (error) {
    if (!res.headersSent) {
      res.status(400).send(error.message);
    }
  }
});

// Inicia uma transmissão HLS Xtream.
app.get("/api/hls/start", async (req, res) => {
  try {
    const { base, username, password } = credentials(req);
    const { type, id } = req.query;

    const url = makeStreamUrl(
      base,
      username,
      password,
      type || "live",
      id,
      "m3u8"
    );

    await proxyResource(req, res, url, base, true);

  } catch (error) {
    if (!res.headersSent) {
      res.status(400).send(error.message);
    }
  }
});

// Proxy de playlists, segmentos, chaves e recursos HLS.
app.get("/api/hls/resource", async (req, res) => {
  try {
    const { base } = credentials(req);

    if (!req.query.url) {
      return res.status(400).send("URL ausente.");
    }

    const url = validateUpstream(req.query.url, base);

    await proxyResource(req, res, url, base, true);

  } catch (error) {
    if (!res.headersSent) {
      res.status(400).send(error.message);
    }
  }
});

async function proxyResource(req, res, url, base, rewriteHls = false) {
  const controller = new AbortController();

  const abort = () => controller.abort();

  req.on("close", () => {
    if (!res.writableEnded) abort();
  });

  try {
    const response = await fetch(url, {
      headers: upstreamHeaders(req),
      signal: controller.signal,
      redirect: "follow"
    });

    const finalUrl = validateUpstream(response.url || url.href, base);

    if (!response.ok) {
      return res.status(response.status).send("Falha ao obter conteúdo.");
    }

    const contentType =
      response.headers.get("content-type") || "application/octet-stream";

    const isPlaylist =
      rewriteHls &&
      (url.pathname.toLowerCase().endsWith(".m3u8") ||
       contentType.toLowerCase().includes("mpegurl"));

    if (isPlaylist) {
      const playlist = await response.text();

      const rewritten = playlist.split(/\r?\n/).map(line => {
        const trimmed = line.trim();

        if (!trimmed) return line;

        // Reescreve URIs de chaves, mapas e outros recursos HLS.
        if (trimmed.startsWith("#")) {
          return line.replace(
            /URI="([^"]+)"/gi,
            (match, value) => {
              const target = new URL(value, finalUrl);
              validateUpstream(target.href, base);
              return `URI="${makeHlsProxyUrl(req, target)}"`;
            }
          );
        }

        // Reescreve segmentos e playlists secundárias.
        const target = new URL(trimmed, finalUrl);
        validateUpstream(target.href, base);

        return makeHlsProxyUrl(req, target);
      }).join("\n");

      res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
      res.setHeader("Cache-Control", "no-store");
      return res.send(rewritten);
    }

    res.status(response.status);

    [
      "content-type",
      "content-length",
      "content-range",
      "accept-ranges"
    ].forEach(header => {
      const value = response.headers.get(header);
      if (value) res.setHeader(header, value);
    });

    res.setHeader("Cache-Control", "no-store");

    if (!response.body) return res.end();

    await pipeline(Readable.fromWeb(response.body), res);

  } catch (error) {
    if (!res.headersSent) {
      res.status(502).send("Erro ao transmitir: " + error.message);
    } else if (!res.destroyed) {
      res.destroy(error);
    }
  }
}

function makeHlsProxyUrl(req, target) {
  const params = new URLSearchParams({
    server: req.query.server,
    username: req.query.username,
    password: req.query.password,
    url: target.href
  });

  return "/api/hls/resource?" + params.toString();
}

// Arquivos públicos
app.use(express.static(path.join(__dirname, "public")));

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, () => {
  console.log("StreamPlay iniciado na porta " + PORT);
});
