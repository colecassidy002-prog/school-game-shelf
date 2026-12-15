// Admin dashboard. It never holds the password or any secret: the server checks
// the password once and then trusts a signed cookie this script can't read.
"use strict";
const $ = (id) => document.getElementById(id);
let games = [], editing = null, newCover = null, dropCover = false;

async function api(path, opts = {}) {
  const res = await fetch(path, {
    credentials: "same-origin",
    ...opts,
    headers: { "x-shelf-admin": "1", ...(opts.body && !(opts.body instanceof Blob) ? { "content-type": "application/json" } : {}), ...(opts.headers || {}) },
  });
  let data = {};
  try { data = await res.json(); } catch {}
  if (!res.ok) throw Object.assign(new Error(data.error || "The server didn't answer. Check your connection."), { status: res.status });
  return data;
}

// Uploads with a progress bar (fetch can't report upload progress).
function uploadCover(id, blob, onProgress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("PUT", `/api/admin/games/${id}/cover`);
    x.setRequestHeader("x-shelf-admin", "1");
    x.setRequestHeader("content-type", blob.type);
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    x.onload = () => {
      let d = {}; try { d = JSON.parse(x.responseText); } catch {}
      x.status < 300 ? resolve(d) : reject(new Error(d.error || "The picture didn't upload."));
    };
    x.onerror = () => reject(new Error("The picture didn't upload. Check your connection."));
    x.send(blob);
  });
}

function show(which) {
  $("boot").hidden = true;
  $("signin").hidden = which !== "signin";
  $("dash").hidden = which !== "dash";
  $("logout").hidden = which !== "dash";
}

async function boot() {
  try {
    const me = await api("/api/me");
    if (!me.configured) { $("boot").textContent = "Admin sign-in isn't set up yet. Add ADMIN_PASSWORD and SESSION_SECRET in your Netlify site settings, then redeploy."; return; }
    if (me.admin) { show("dash"); await refresh(); } else { show("signin"); $("pw").focus(); }
  } catch (e) {
    $("boot").textContent = "Couldn't reach the server. This page only works on your Netlify site (or with netlify dev).";
  }
}

$("loginform").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("loginerr").textContent = ""; $("loginbtn").disabled = true;
  try {
    await api("/api/login", { method: "POST", body: JSON.stringify({ password: $("pw").value }) });
    $("pw").value = ""; show("dash"); await refresh();
  } catch (err) { $("loginerr").textContent = err.message; }
  $("loginbtn").disabled = false;
});

$("logout").onclick = async () => { try { await api("/api/logout", { method: "POST" }); } catch {} show("signin"); };

function size(n) { return n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(1) + " KB" : (n / 1048576).toFixed(2) + " MB"; }

async function refresh() {
  try {
    const [list, stats] = await Promise.all([api("/api/admin/games"), api("/api/admin/stats")]);
    games = list.games;
    $("s-games").textContent = stats.games; $("s-pub").textContent = stats.published;
    $("s-feat").textContent = stats.featured; $("s-store").textContent = size(stats.coverBytes);
    renderList();
  } catch (e) {
    if (e.status === 401) return show("signin");
    $("formerr").textContent = e.message;
  }
}

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

function renderList() {
  const q = $("filter").value.trim().toLowerCase(), ul = $("list");
  ul.textContent = "";
  $("empty").hidden = games.length > 0;
  for (const g of [...games].sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""))) {
    if (q && !g.title.toLowerCase().includes(q)) continue;
    const li = el("li"), th = el("div", "thumb"), mid = el("div"), btns = el("div", "btns");
    if (g.cover) { const i = new Image(); i.src = g.cover; i.alt = ""; th.append(i); }
    const pills = el("div");
    pills.append(el("span", "pill " + (g.published ? "pub" : "draft"), g.published ? "published" : "hidden"));
    if (g.featured) pills.append(el("span", "pill feat", "featured"));
    mid.append(el("strong", "", g.title), pills, el("div", "meta", `${g.category === "inc" ? "Incremental" : "Other"} · ${g.platform || "Web"} · added ${new Date(g.createdAt).toLocaleDateString()}`));
    const e = el("button", "", "Edit"); e.onclick = () => startEdit(g);
    const d = el("button", "danger", "Delete"); d.onclick = () => askDelete(g);
    btns.append(e, d);
    li.append(th, mid, btns); ul.append(li);
  }
}
$("filter").addEventListener("input", renderList);

function setPreview(src) {
  const p = $("f-preview"); p.textContent = "";
  if (src) { const i = new Image(); i.src = src; i.alt = "Cover preview"; p.append(i); }
  else p.append(el("span", "", "No picture"));
  $("f-nocover").hidden = !src;
}

function resetForm() {
  editing = null; newCover = null; dropCover = false;
  $("gameform").reset(); $("f-pub").checked = true;
  setPreview(""); $("formtitle").textContent = "add a game"; $("savebtn").textContent = "Add game";
  $("cancelbtn").hidden = true;
}

function startEdit(g) {
  resetForm(); editing = g;
  $("f-title").value = g.title; $("f-url").value = g.url; $("f-desc").value = g.description || "";
  $("f-by").value = g.by || ""; $("f-year").value = g.releaseYear || ""; $("f-cat").value = g.category;
  $("f-plat").value = g.platform || ""; $("f-pub").checked = g.published; $("f-feat").checked = g.featured; $("f-tab").checked = g.newTab;
  setPreview(g.cover); $("formtitle").textContent = "edit " + g.title; $("savebtn").textContent = "Save changes";
  $("cancelbtn").hidden = false; $("formerr").textContent = ""; $("formok").textContent = "";
  $("f-title").focus(); $("gameform").scrollIntoView({ behavior: "smooth", block: "start" });
}
$("cancelbtn").onclick = resetForm;
$("f-nocover").onclick = () => { newCover = null; dropCover = true; $("f-cover").value = ""; setPreview(""); };

// Shrinks the picture in the browser so uploads stay small and pages load fast.
$("f-cover").addEventListener("change", () => {
  const f = $("f-cover").files[0]; $("formerr").textContent = "";
  if (!f) return;
  if (!/^image\/(png|jpeg|webp)$/.test(f.type)) { $("formerr").textContent = "Pick a JPG, PNG or WebP picture."; $("f-cover").value = ""; return; }
  if (f.size > 15 * 1024 * 1024) { $("formerr").textContent = "That picture is over 15 MB. Pick a smaller one."; $("f-cover").value = ""; return; }
  const url = URL.createObjectURL(f), img = new Image();
  img.onload = () => {
    const c = document.createElement("canvas"); c.width = 640; c.height = 480;
    const s = Math.max(640 / img.width, 480 / img.height), w = img.width * s, h = img.height * s;
    c.getContext("2d").drawImage(img, (640 - w) / 2, (480 - h) / 2, w, h);
    URL.revokeObjectURL(url);
    c.toBlob((b) => { newCover = b; dropCover = false; setPreview(URL.createObjectURL(b)); }, "image/jpeg", 0.85);
  };
  img.onerror = () => { $("formerr").textContent = "That file couldn't be opened as a picture."; $("f-cover").value = ""; };
  img.src = url;
});

$("gameform").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("formerr").textContent = ""; $("formok").textContent = "";
  const body = {
    title: $("f-title").value, url: $("f-url").value.trim(), description: $("f-desc").value, by: $("f-by").value,
    releaseYear: $("f-year").value, category: $("f-cat").value, platform: $("f-plat").value,
    published: $("f-pub").checked, featured: $("f-feat").checked, newTab: $("f-tab").checked,
  };
  if (!body.title.trim()) return ($("formerr").textContent = "Add a title.");
  if (!/^https:\/\/[^\s]+\.[^\s]+/.test(body.url)) return ($("formerr").textContent = "The game link must start with https://");
  $("savebtn").disabled = true;
  try {
    const saved = editing
      ? (await api(`/api/admin/games/${editing.id}`, { method: "PUT", body: JSON.stringify(body) })).game
      : (await api("/api/admin/games", { method: "POST", body: JSON.stringify(body) })).game;
    if (newCover) {
      $("prog").hidden = false; $("progbar").style.width = "0";
      try { await uploadCover(saved.id, newCover, (p) => ($("progbar").style.width = Math.round(p * 100) + "%")); }
      catch (err) { $("formerr").textContent = `"${saved.title}" was saved, but its picture didn't upload: ${err.message} Edit the game to try the picture again.`; }
      $("prog").hidden = true;
    } else if (dropCover && editing) {
      await api(`/api/admin/games/${saved.id}/cover`, { method: "DELETE" });
    }
    const msg = editing ? `Saved changes to "${saved.title}".` : `Added "${saved.title}".`;
    resetForm(); await refresh(); if (!$("formerr").textContent) $("formok").textContent = msg;
  } catch (err) {
    if (err.status === 401) { show("signin"); $("loginerr").textContent = "Your sign-in ran out. Sign in again; your changes weren't saved."; }
    else $("formerr").textContent = err.message;
  }
  $("savebtn").disabled = false;
});

let pendingDelete = null;
function askDelete(g) { pendingDelete = g; $("confirmtext").textContent = `Delete "${g.title}" and its cover picture? This can't be undone.`; $("confirm").showModal(); }
$("confirmno").onclick = () => $("confirm").close();
$("confirmyes").onclick = async () => {
  $("confirm").close();
  try { await api(`/api/admin/games/${pendingDelete.id}`, { method: "DELETE" }); if (editing?.id === pendingDelete.id) resetForm(); await refresh(); $("formok").textContent = `Deleted "${pendingDelete.title}".`; }
  catch (err) { $("formerr").textContent = err.message; }
};

boot();
