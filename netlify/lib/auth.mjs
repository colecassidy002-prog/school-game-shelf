// Administrator sign-in.
// The password and signing secret live only in Netlify environment variables
// (ADMIN_PASSWORD and SESSION_SECRET), never in the website's files.
// A successful sign-in sets a signed, HttpOnly cookie that browser scripts cannot read.
import { createHmac, createHash, timingSafeEqual } from "node:crypto";
import { readCounter, writeCounter } from "./storage.mjs";

const COOKIE = "sgs_admin";
const SESSION_SECONDS = 12 * 60 * 60;          // stay signed in for 12 hours
const MAX_ATTEMPTS = 8;                         // wrong passwords allowed...
const WINDOW_MS = 15 * 60 * 1000;               // ...per 15 minutes, per IP address

function env(name) {
  const v = (globalThis.Netlify?.env?.get?.(name)) ?? process.env[name];
  return typeof v === "string" ? v : "";
}

export function configured() {
  return env("ADMIN_PASSWORD").length >= 12 && env("SESSION_SECRET").length >= 32;
}

const sign = (payload) => createHmac("sha256", env("SESSION_SECRET")).update(payload).digest("base64url");

function sameText(a, b) {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

export function makeSessionCookie() {
  const exp = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  const payload = `admin.${exp}`;
  const value = `${payload}.${sign(payload)}`;
  return `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_SECONDS}`;
}

export const clearSessionCookie = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

export function isAdmin(req) {
  if (!configured()) return false;
  const raw = (req.headers.get("cookie") || "").split(/;\s*/).find((c) => c.startsWith(COOKIE + "="));
  if (!raw) return false;
  const parts = raw.slice(COOKIE.length + 1).split(".");
  if (parts.length !== 3 || parts[0] !== "admin") return false;
  const [role, exp, sig] = parts;
  if (!/^\d+$/.test(exp) || Number(exp) < Date.now() / 1000) return false;
  return sameText(sig, sign(`${role}.${exp}`));
}

// Returns { ok } or { ok:false, retryAfter } when too many wrong passwords came from this IP.
export async function checkPassword(password, ip) {
  const key = "login-" + createHash("sha256").update(ip || "unknown").digest("hex").slice(0, 24);
  const now = Date.now();
  let c = await readCounter(key);
  if (!c || now - c.start > WINDOW_MS) c = { start: now, fails: 0 };
  if (c.fails >= MAX_ATTEMPTS) return { ok: false, retryAfter: Math.ceil((c.start + WINDOW_MS - now) / 1000) };
  const ok = configured() && typeof password === "string" && sameText(password, env("ADMIN_PASSWORD"));
  if (!ok) { c.fails += 1; await writeCounter(key, c); }
  else if (c.fails) { await writeCounter(key, { start: now, fails: 0 }); }
  return { ok };
}
