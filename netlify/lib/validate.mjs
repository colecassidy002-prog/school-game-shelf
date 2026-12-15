// Checks every game listing and cover picture before it is saved.
export const CATEGORIES = ["inc", "other"];
export const MAX_COVER_BYTES = 1.5 * 1024 * 1024;

const text = (v, max) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "");

function httpsUrl(v) {
  if (typeof v !== "string" || v.length > 500) return null;
  try {
    const u = new URL(v.trim());
    return u.protocol === "https:" && u.hostname.includes(".") && !u.username && !u.password ? u.href : null;
  } catch { return null; }
}

// Returns { game } or { errors: [...] }. `partial` allows edits that only change some fields.
export function cleanGame(input, partial = false) {
  const errors = [];
  const out = {};
  const has = (k) => input && Object.prototype.hasOwnProperty.call(input, k);

  if (!partial || has("title")) {
    out.title = text(input?.title, 80);
    if (!out.title) errors.push("Title is required (up to 80 characters).");
  }
  if (!partial || has("url")) {
    out.url = httpsUrl(input?.url);
    if (!out.url) errors.push("Game link must be a full https:// web address.");
  }
  if (!partial || has("description")) out.description = text(input?.description, 600);
  if (!partial || has("by")) out.by = text(input?.by, 60);
  if (!partial || has("platform")) out.platform = text(input?.platform, 40) || "Web";
  if (!partial || has("releaseYear")) {
    const y = input?.releaseYear === "" || input?.releaseYear == null ? null : Number(input.releaseYear);
    if (y !== null && !(Number.isInteger(y) && y >= 1970 && y <= 2100)) errors.push("Release year must be between 1970 and 2100.");
    out.releaseYear = y;
  }
  if (!partial || has("category")) {
    out.category = CATEGORIES.includes(input?.category) ? input.category : null;
    if (!out.category) errors.push("Choose a category.");
  }
  for (const k of ["featured", "published", "newTab"]) {
    if (!partial || has(k)) out[k] = input?.[k] === true;
  }
  return errors.length ? { errors } : { game: out };
}

// Looks at the file's first bytes, not its name, to decide whether it is a real picture.
export function sniffImage(bytes) {
  const b = new Uint8Array(bytes.slice(0, 12));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP") return "image/webp";
  return null;
}
