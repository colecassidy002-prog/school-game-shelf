// Tests the back end with an in-memory stand-in for Netlify Blobs.
// Run: npm test
import assert from "node:assert/strict";
import { useStoreFactory } from "../netlify/lib/storage.mjs";
import { memoryStores } from "./memory-store.mjs";

process.env.ADMIN_PASSWORD = "correct-horse-battery";
process.env.SESSION_SECRET = "x".repeat(48);
useStoreFactory(memoryStores());
const { default: api } = await import("../netlify/functions/api.mjs");

const base = "https://shelf.test";
let cookie = "";
async function call(method, path, { body, headers = {}, ip = "1.1.1.1", admin = true } = {}) {
  const h = { ...headers };
  if (admin && cookie) h.cookie = cookie;
  if (admin && method !== "GET") h["x-shelf-admin"] = "1";
  if (body && !(body instanceof Uint8Array)) { h["content-type"] = "application/json"; body = JSON.stringify(body); }
  const res = await api(new Request(base + path, { method, headers: h, body }), { ip });
  const sc = res.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
  const type = res.headers.get("content-type") || "";
  return { status: res.status, data: type.includes("json") ? await res.json() : await res.arrayBuffer(), headers: res.headers };
}
let passed = 0;
const t = async (name, fn) => { await fn(); passed++; console.log("ok -", name); };

await t("public library starts empty", async () => {
  const r = await call("GET", "/api/games", { admin: false });
  assert.equal(r.status, 200); assert.deepEqual(r.data.games, []);
});
await t("visitors can't use admin requests", async () => {
  for (const [m, p] of [["GET", "/api/admin/games"], ["POST", "/api/admin/games"], ["GET", "/api/admin/stats"]]) {
    const r = await call(m, p, { admin: false, body: m === "POST" ? { title: "x" } : undefined });
    assert.equal(r.status, 401, p);
  }
});
await t("a forged cookie is rejected", async () => {
  const r = await call("GET", "/api/admin/games", { admin: false, headers: { cookie: "sgs_admin=admin.9999999999.fakesig" } });
  assert.equal(r.status, 401);
});
await t("wrong password is refused", async () => {
  const r = await call("POST", "/api/login", { body: { password: "nope" }, ip: "2.2.2.2" });
  assert.equal(r.status, 401); assert.equal(cookie, "");
});
await t("too many wrong passwords are rate limited", async () => {
  let last;
  for (let i = 0; i < 9; i++) last = await call("POST", "/api/login", { body: { password: "nope" + i }, ip: "3.3.3.3" });
  assert.equal(last.status, 429);
  const right = await call("POST", "/api/login", { body: { password: "correct-horse-battery" }, ip: "3.3.3.3" });
  assert.equal(right.status, 429, "even the right password waits during the lockout");
  cookie = "";
});
await t("admin can sign in, cookie is HttpOnly and Secure", async () => {
  const r = await call("POST", "/api/login", { body: { password: "correct-horse-battery" } });
  assert.equal(r.status, 200);
  const sc = r.headers.get("set-cookie");
  assert.match(sc, /HttpOnly/); assert.match(sc, /Secure/); assert.match(sc, /SameSite=Strict/);
  assert.equal((await call("GET", "/api/me")).data.admin, true);
});
await t("changes without the admin header are blocked", async () => {
  const r = await api(new Request(base + "/api/admin/games", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: "{}" }), {});
  assert.equal(r.status, 403);
});
let id;
await t("bad listings are rejected with reasons", async () => {
  const r = await call("POST", "/api/admin/games", { body: { title: "", url: "javascript:alert(1)", category: "zzz" } });
  assert.equal(r.status, 422); assert.equal(r.data.errors.length, 3);
});
await t("admin can add a game", async () => {
  const r = await call("POST", "/api/admin/games", { body: { title: "My Test Game", url: "https://example.com/play", description: "A test.", category: "inc", platform: "Web", published: true, featured: true, releaseYear: "2025" } });
  assert.equal(r.status, 201); id = r.data.game.id; assert.equal(r.data.game.releaseYear, 2025);
});
await t("duplicate links are refused", async () => {
  const r = await call("POST", "/api/admin/games", { body: { title: "Again", url: "https://example.com/play", category: "inc" } });
  assert.equal(r.status, 409);
});
await t("published game shows in the public library", async () => {
  const r = await call("GET", "/api/games", { admin: false });
  assert.equal(r.data.games.length, 1); assert.equal(r.data.games[0].title, "My Test Game"); assert.equal(r.data.games[0].featured, true);
});
await t("a fake picture is refused", async () => {
  const r = await call("PUT", `/api/admin/games/${id}/cover`, { body: new TextEncoder().encode("<svg onload=alert(1)>"), headers: { "content-type": "image/png" } });
  assert.equal(r.status, 415);
});
await t("an oversized picture is refused", async () => {
  const big = new Uint8Array(1.6 * 1024 * 1024); big.set([0xff, 0xd8, 0xff]);
  const r = await call("PUT", `/api/admin/games/${id}/cover`, { body: big, headers: { "content-type": "image/jpeg" } });
  assert.equal(r.status, 413);
});
await t("a real picture uploads and is served publicly", async () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
  const r = await call("PUT", `/api/admin/games/${id}/cover`, { body: png, headers: { "content-type": "image/png" } });
  assert.equal(r.status, 200); assert.ok(r.data.game.cover);
  const img = await call("GET", r.data.game.cover, { admin: false });
  assert.equal(img.status, 200); assert.equal(img.headers.get("content-type"), "image/png");
  assert.equal(new Uint8Array(img.data).length, png.length);
  const stats = await call("GET", "/api/admin/stats");
  assert.equal(stats.data.coverBytes, png.length); assert.equal(stats.data.games, 1);
});
await t("admin can edit and hide a game", async () => {
  const r = await call("PUT", `/api/admin/games/${id}`, { body: { title: "Renamed", published: false } });
  assert.equal(r.status, 200); assert.equal(r.data.game.title, "Renamed"); assert.equal(r.data.game.url, "https://example.com/play");
  assert.equal((await call("GET", "/api/games", { admin: false })).data.games.length, 0);
});
await t("hidden game's cover isn't public", async () => {
  const r = await call("GET", `/api/cover/${id}`, { admin: false });
  assert.equal(r.status, 404);
});
await t("admin can delete a game and its cover", async () => {
  assert.equal((await call("DELETE", `/api/admin/games/${id}`)).status, 200);
  assert.equal((await call("GET", "/api/admin/games")).data.games.length, 0);
  assert.equal((await call("GET", "/api/admin/stats")).data.coverCount, 0);
});
await t("signing out ends admin access", async () => {
  await call("POST", "/api/logout");
  assert.equal((await call("GET", "/api/admin/games")).status, 401);
});
await t("sign-in is off until both secrets are set", async () => {
  const keep = process.env.SESSION_SECRET; process.env.SESSION_SECRET = "short";
  const r = await call("POST", "/api/login", { body: { password: "correct-horse-battery" } });
  assert.equal(r.status, 503); process.env.SESSION_SECRET = keep;
});
console.log(`\n${passed} tests passed`);
