// Servidor estático mínimo para ver o site: node site/serve.mjs  →  http://localhost:5180
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const root = fileURLToPath(new URL(".", import.meta.url));
const port = Number(process.env.PORT) || 5180;
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".png": "image/png", ".ico": "image/x-icon", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml", ".webmanifest": "application/manifest+json" };
// Texto vai comprimido, como no Render e no Cloudflare, para o Lighthouse local medir parecido com a produção.
const text = /^(text\/|application\/(xml|manifest))/;

createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "");
  // Pasta (como /blog/ ou /blog/<postagem>/) serve o index.html dela, igual ao Render.
  const file = join(root, !path || path.endsWith("/") || path.endsWith("\\") ? join(path, "index.html") : path);
  if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(file);
    const type = types[extname(file)] || "application/octet-stream";
    if (text.test(type) && /gzip/.test(req.headers["accept-encoding"] || "")) {
      res.writeHead(200, { "Content-Type": type, "Content-Encoding": "gzip" }).end(gzipSync(body));
      return;
    }
    res.writeHead(200, { "Content-Type": type }).end(body);
  } catch {
    res.writeHead(404).end("Não encontrado");
  }
}).listen(port, () => console.log(`Site do AskouT em http://localhost:${port}`));
