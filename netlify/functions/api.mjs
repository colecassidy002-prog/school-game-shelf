// The website's back end. Netlify runs this on its servers, so it works with your computer off.
//
// Public (anyone):
//   GET    /api/games                 published game listings
//   GET    /api/cover/:id             a game's cover picture
// Admin sign-in:
//   POST   /api/login                 { password }  -> sets the admin cookie
//   POST   /api/logout
//   GET    /api/me                    { admin: true|false, configured }
// Admin only (cookie + X-Shelf-Admin header):
//   GET    /api/admin/games           every listing, including unpublished ones
//   POST   /api/admin/games           create a listing
//   PUT    /api/admin/games/:id       edit a listing
//   DELETE /api/admin/games/:id       delete a listing and its cover
//   PUT    /api/admin/games/:id/cover upload a cover picture (raw image body)
//   DELETE /api/admin/games/:id/cover remove the cover picture
//   GET    /api/admin/stats           counts and storage used
import { randomUUID } from "node:crypto";
import { readLibrary, writeLibrary, putCover, getCover, deleteCover, coverUsage } from "../lib/storage.mjs";
import { isAdmin, checkPassword, makeSessionCookie, clearSessionCookie, configured } from "../lib/auth.mjs";
import { cleanGame, sniffImage, MAX_COVER_BYTES } from "../lib/validate.mjs";

const SECURITY = { "x-content-type-options": "nosniff", "referrer-policy": "same-origin" };
const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...SECURITY, ...extra } });
const fail = (status, message) => json({ error: message }, status);

const publicView = (g) => ({
  id: g.id, title: g.title, url: g.url, description: g.description, by: g.by, platform: g.platform,
  category: g.category, releaseYear: g.releaseYear, featured: g.featured, newTab: g.newTab,
  createdAt: g.createdAt, cover: g.hasCover ? `/api/cover/${g.id}?v=${encodeURIComponent(g.coverVersion || "")}` : "",
});

async function readJson(req, limit = 20_000) {
  const t = await req.text();
  if (t.length > limit) throw new Error("too big");
  return JSON.parse(t || "{}");
}

export default async function handler(req, context) {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "");
  const m = req.method;
  try {
    // ---------- public ----------
    if (m === "GET" && path === "/api/games") {
      const games = (await readLibrary()).filter((g) => g.published).map(publicView);
      return json({ games }, 200, { "cache-control": "public, max-age=0, must-revalidate", "netlify-cdn-cache-control": "public, s-maxage=20, stale-while-revalidate=60" });
    }
    let hit = path.match(/^\/api\/cover\/([a-f0-9-]{36})$/);
    if (m === "GET" && hit) {
      const lib = await readLibrary();
      const g = lib.find((x) => x.id === hit[1]);
      if (!g || !g.hasCover || (!g.published && !isAdmin(req))) return fail(404, "Not found.");
      const res = await getCover(g.id);
      if (!res?.data) return fail(404, "Not found.");
      return new Response(res.data, { headers: { "content-type": res.metadata?.contentType || "image/jpeg", "cache-control": "public, max-age=86400", "content-security-policy": "default-src 'none'", ...SECURITY } });
    }

    // ---------- sign-in ----------
    if (m === "GET" && path === "/api/me") return json({ admin: isAdmin(req), configured: configured() });
    if (m === "POST" && path === "/api/login") {
      if (!configured()) return fail(503, "Admin sign-in isn't set up yet. Add ADMIN_PASSWORD and SESSION_SECRET in Netlify.");
      let body; try { body = await readJson(req, 2000); } catch { return fail(400, "Send your password."); }
      const r = await checkPassword(body.password, context?.ip || req.headers.get("x-nf-client-connection-ip"));
      if (r.retryAfter) return json({ error: "Too many wrong passwords. Try again in a few minutes." }, 429, { "retry-after": String(r.retryAfter) });
      if (!r.ok) return fail(401, "That password isn't right.");
      return json({ admin: true }, 200, { "set-cookie": makeSessionCookie() });
    }
    if (m === "POST" && path === "/api/logout") return json({ admin: false }, 200, { "set-cookie": clearSessionCookie() });

    // ---------- admin only ----------
    if (path.startsWith("/api/admin/")) {
      if (!isAdmin(req)) return fail(401, "Sign in as the admin first.");
      // Browsers can't add this header to requests from other websites, which blocks forged requests.
      if (m !== "GET" && req.headers.get("x-shelf-admin") !== "1") return fail(403, "Request blocked.");

      if (m === "GET" && path === "/api/admin/stats") {
        const lib = await readLibrary();
        const covers = await coverUsage();
        return json({ games: lib.length, published: lib.filter((g) => g.published).length, featured: lib.filter((g) => g.featured).length, coverCount: covers.count, coverBytes: covers.bytes });
      }
      if (m === "GET" && path === "/api/admin/games") return json({ games: (await readLibrary()).map((g) => ({ ...publicView(g), published: g.published, updatedAt: g.updatedAt })) });

      if (m === "POST" && path === "/api/admin/games") {
        let body; try { body = await readJson(req); } catch { return fail(400, "The game details couldn't be read."); }
        const { game, errors } = cleanGame(body);
        if (errors) return json({ error: errors.join(" "), errors }, 422);
        const lib = await readLibrary();
        if (lib.length >= 2000) return fail(409, "The library is full (2,000 games).");
        if (lib.some((g) => g.url === game.url)) return fail(409, "A game with that link is already in the library.");
        const now = new Date().toISOString();
        const rec = { id: randomUUID(), ...game, hasCover: false, coverVersion: "", createdAt: now, updatedAt: now };
        lib.push(rec);
        await writeLibrary(lib);
        return json({ game: { ...publicView(rec), published: rec.published } }, 201);
      }

      hit = path.match(/^\/api\/admin\/games\/([a-f0-9-]{36})(\/cover)?$/);
      if (hit) {
        const [, id, isCover] = hit;
        const lib = await readLibrary();
        const i = lib.findIndex((g) => g.id === id);
        if (i < 0) return fail(404, "That game isn't in the library.");

        if (isCover && m === "PUT") {
          const len = Number(req.headers.get("content-length") || 0);
          if (len > MAX_COVER_BYTES) return fail(413, "Cover pictures must be 1.5 MB or smaller.");
          const bytes = await req.arrayBuffer();
          if (!bytes.byteLength) return fail(400, "No picture was sent.");
          if (bytes.byteLength > MAX_COVER_BYTES) return fail(413, "Cover pictures must be 1.5 MB or smaller.");
          const type = sniffImage(bytes);
          if (!type) return fail(415, "Covers must be JPG, PNG or WebP pictures.");
          await putCover(id, bytes, type);              // save the file first...
          const fresh = await readLibrary();             // ...then point the listing at it
          const j = fresh.findIndex((g) => g.id === id);
          if (j < 0) { await deleteCover(id); return fail(404, "That game was deleted while uploading."); }
          fresh[j] = { ...fresh[j], hasCover: true, coverVersion: Date.now().toString(36), updatedAt: new Date().toISOString() };
          await writeLibrary(fresh);
          return json({ game: { ...publicView(fresh[j]), published: fresh[j].published } });
        }
        if (isCover && m === "DELETE") {
          lib[i] = { ...lib[i], hasCover: false, coverVersion: "", updatedAt: new Date().toISOString() };
          await writeLibrary(lib);
          await deleteCover(id);
          return json({ ok: true });
        }
        if (!isCover && m === "PUT") {
          let body; try { body = await readJson(req); } catch { return fail(400, "The game details couldn't be read."); }
          const { game, errors } = cleanGame(body, true);
          if (errors) return json({ error: errors.join(" "), errors }, 422);
          if (game.url && lib.some((g, k) => k !== i && g.url === game.url)) return fail(409, "Another game already uses that link.");
          lib[i] = { ...lib[i], ...game, updatedAt: new Date().toISOString() };
          await writeLibrary(lib);
          return json({ game: { ...publicView(lib[i]), published: lib[i].published } });
        }
        if (!isCover && m === "DELETE") {
          const [gone] = lib.splice(i, 1);
          await writeLibrary(lib);
          if (gone.hasCover) await deleteCover(id);
          return json({ ok: true });
        }
      }
      return fail(404, "Unknown admin request.");
    }
    return fail(404, "Not found.");
  } catch (err) {
    console.error("api error", m, path, err);
    return fail(500, "Something went wrong on the server. Try again.");
  }
}

export const config = { path: "/api/*" };
