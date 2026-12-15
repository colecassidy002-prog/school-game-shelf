// Local test server: serves the public folder and runs the API with in-memory storage.
// Run: node tests/serve.mjs   (then open http://localhost:8888)
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { useStoreFactory } from "../netlify/lib/storage.mjs";
import { memoryStores } from "./memory-store.mjs";
process.env.ADMIN_PASSWORD ||= "local-test-password";
process.env.SESSION_SECRET ||= "local-test-secret-".repeat(3);
useStoreFactory(memoryStores());
const { default: api } = await import("../netlify/functions/api.mjs");
const root = new URL("../public/", import.meta.url).pathname;
const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".png": "image/png", ".jpg": "image/jpeg" };
http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname.startsWith("/api/")) {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks);
    const r = await api(new Request(url, { method: req.method, headers: req.headers, body }), { ip: req.socket.remoteAddress });
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer())); return;
  }
  let p = normalize(decodeURIComponent(url.pathname)); if (p.endsWith("/")) p += "index.html";
  if (p.includes("..")) { res.writeHead(400); return res.end(); }
  try { const f = await readFile(join(root, p)); res.writeHead(200, { "content-type": types[extname(p)] || "application/octet-stream" }); res.end(f); }
  catch { res.writeHead(404); res.end("not found"); }
}).listen(8888, () => console.log("http://localhost:8888"));
