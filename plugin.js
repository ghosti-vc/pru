const BASE = "https://tv.aoneroom.com";
const HOSTP = "tv.aoneroom.com";
const SECRET = "76iRl07s0xSN9jqmEWAt79EBJZulIQIsV64FZr2O";
const CERT = "03d4b741632d136bc23e2de4c6adcdb7712f1980b619c183221801730bbd0410";
const PKG = "com.community.mbox.tv";

const K = [];
for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296);
const S = [7,12,17,22,7,12,17,22,7,12,17,22,7,12,17,22,5,9,14,20,5,9,14,20,5,9,14,20,5,9,14,20,
           4,11,16,23,4,11,16,23,4,11,16,23,4,11,16,23,6,10,15,21,6,10,15,21,6,10,15,21,6,10,15,21];

function md5(b) {
  const l = b.length, n = (((l + 8) >> 6) + 1) * 16;
  const w = new Int32Array(n);
  for (let i = 0; i < l; i++) w[i >> 2] |= b[i] << ((i % 4) * 8);
  w[l >> 2] |= 0x80 << ((l % 4) * 8);
  w[n - 2] = l * 8;
  let a = 1732584193, bb = -271733879, c = -1732584194, d = 271733878;
  for (let i = 0; i < n; i += 16) {
    const oa = a, ob = bb, oc = c, od = d;
    for (let j = 0; j < 64; j++) {
      let f, g;
      if (j < 16) { f = (bb & c) | (~bb & d); g = j; }
      else if (j < 32) { f = (d & bb) | (~d & c); g = (5 * j + 1) % 16; }
      else if (j < 48) { f = bb ^ c ^ d; g = (3 * j + 5) % 16; }
      else { f = c ^ (bb | ~d); g = (7 * j) % 16; }
      const t = d; d = c; c = bb;
      const x = (a + f + K[j] + w[i + g]) | 0;
      bb = (bb + ((x << S[j]) | (x >>> (32 - S[j])))) | 0;
      a = t;
    }
    a = (a + oa) | 0; bb = (bb + ob) | 0; c = (c + oc) | 0; d = (d + od) | 0;
  }
  const out = [];
  [a, bb, c, d].forEach((v) => { for (let i = 0; i < 4; i++) out.push((v >> (i * 8)) & 255); });
  return out;
}

const utf8 = (s) => {
  const o = [];
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c < 128) o.push(c);
    else if (c < 2048) { o.push(192 | (c >> 6), 128 | (c & 63)); }
    else { o.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63)); }
  }
  return o;
};
const hex = (b) => b.map((x) => (x < 16 ? "0" : "") + x.toString(16)).join("");
const md5hex = (s) => hex(md5(utf8(s)));

function b64bytes(b) {
  const AB = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let o = "";
  for (let i = 0; i < b.length; i += 3) {
    const x = b[i], y = b[i + 1], z = b[i + 2];
    o += AB[x >> 2] + AB[((x & 3) << 4) | ((y || 0) >> 4)];
    o += y === undefined ? "=" : AB[((y & 15) << 2) | ((z || 0) >> 6)];
    o += z === undefined ? "=" : AB[z & 63];
  }
  return o;
}

function b64dec(s) {
  const AB = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const o = [];
  let buf = 0, bits = 0;
  for (const ch of String(s).replace(/=+$/, "")) {
    const v = AB.indexOf(ch);
    if (v < 0) continue;
    buf = (buf << 6) | v; bits += 6;
    if (bits >= 8) { bits -= 8; o.push((buf >> bits) & 255); }
  }
  return o;
}

function hmac(key, msg) {
  const k = key.length > 64 ? md5(key) : key.slice();
  while (k.length < 64) k.push(0);
  const inner = [], outer = [];
  for (let i = 0; i < 64; i++) { inner.push(k[i] ^ 0x36); outer.push(k[i] ^ 0x5c); }
  return md5(outer.concat(md5(inner.concat(msg))));
}

const rnd = (n) => Array.from({ length: n }, () =>
  "0123456789abcdef"[Math.floor(Math.random() * 16)]).join("");

async function state() {
  let s = await kino.storage.get("mb");
  try { s = s && typeof s === "string" ? JSON.parse(s) : s; } catch (e) { s = null; }
  if (!s || !s.did) {
    s = { did: rnd(32), gaid: rnd(32) + "-" + rnd(4) + "-" + rnd(4) + "-" + rnd(4) + "-" + rnd(12), token: "", v: 3 };
    await kino.storage.set("mb", JSON.stringify(s));
  }
  return s;
}

function clientInfo(s) {
  return JSON.stringify({
    package_name: PKG, version_name: "1.1.11.0915", version_code: 50040017,
    os: "android", os_version: "12", install_ch: "google-play", device_id: s.did,
    install_store: "gp", gaid: s.gaid, brand: "samsung", model: "SM-G970U1",
    system_language: "es", net: "NETWORK_WIFI", timezone: "America/Matamoros",
    sp_code: "334030", "X-Play-Mode": "stream", "X-Idle-Data": "1",
    "X-Family-Mode": "0", country_iso_code: "MX"
  });
}

async function call(method, path, params, body, s) {
  const q = Object.keys(params || {}).sort()
    .map((k) => k + "=" + params[k]).join("&");
  const resource = path + (q ? "?" + q : "");
  const ts = String(Date.now());
  const b = body ? utf8(body) : null;
  const canon = [
    method, "application/json", "application/json;charset=UTF-8",
    b ? String(b.length) : "", ts, b ? hex(md5(b)) : "", resource
  ].join("\n");
  const stamp = String(Math.floor(Number(ts) / 1000)) +
    ts.slice(-3) + "000" + Math.floor(Math.random() * 1000);
  const h = {
    "Accept": "application/json",
    "Content-Type": "application/json;charset=UTF-8",
    "User-Agent": PKG + "/50040017 (Linux; U; Android 12; es_US; SM-G970U1; Build/SP1A.210812.016; Cronet/159.0.7800.0)",
    "X-M-Version": "4.0.02",
    "X-Client-Build": stamp + "." + md5hex(CERT + "oneroom" + stamp),
    "X-Client-Token": ts + "," + md5hex(ts.split("").reverse().join("")),
    "x-tr-signature": ts + "|2|" + b64bytes(hmac(b64dec(SECRET), utf8(canon))),
    "X-Play-Mode": "stream",
    "X-Idle-Data": "1",
    "X-Family-Mode": "0",
    "X-Client-Status": "1",
    "x-vip": "1",
    "x-vip-level": "2",
    "multiple_base_url": HOSTP,
    "X-Client-Info": clientInfo(s),
  };
  if (s.token) h["Authorization"] = "Bearer " + s.token;
  const r = await kino.fetch(BASE + resource, {
    method: method, headers: h, body: body || undefined
  });
  if (r.status === 429) throw kino.error("rate_limited", "demasiadas peticiones");
  const raw = await r.text();
  let j = null;
  try { j = JSON.parse(raw); } catch (e) {}
  if (!j) throw kino.error("unavailable", String(raw).slice(0, 80));
  if (j.code === 401 || j.code === 403) throw kino.error("unavailable", j.message || "sin acceso");
  if (j.code !== 0) throw kino.error("unavailable", j.message || "error " + j.code);
  return j.data || {};
}

async function boot() {
  const s = await state();
  if (!s.token || s.v !== 3) {
    const d = await call("POST", "/wefeed-tv-bff/user/visitor-login", null, "{}", s);
    s.token = d.token; s.v = 3;
    await kino.storage.set("mb", JSON.stringify(s));
  }
  return s;
}

function item(v) {
  const id = String(v.subjectId || v.id || "");
  const t = Number(v.subjectType);
  return {
    id: id,
    ref: "m:" + id,
    title: String(v.title || "Sin título").trim(),
    kind: t === 2 ? "series" : "movie",
    overview: v.description ? String(v.description).slice(0, 400) : undefined,
    year: v.releaseDate ? String(v.releaseDate).slice(0, 4) : undefined,
    poster: (v.cover && (v.cover.url || v.cover)) || undefined,
    genres: String(v.genre || "").split(/[,，]/).map((x) => x.trim())
      .filter(Boolean).slice(0, 3),
    rating: Number(v.imdbRatingValue || v.score) > 0 ? Number(v.imdbRatingValue || v.score) : undefined,
    duration: v.duration ? Number(v.duration) : undefined
  };
}

function collect(d) {
  const out = [];
  for (const blk of d.items || []) {
    for (const s of blk.subjects || []) if (s && s.subjectId) out.push(item(s));
  }
  return out;
}

export async function home() {
  const s = await boot();
  const tabs = await call("GET", "/wefeed-tv-bff/tab/list", null, null, s);
  const lista = (tabs.tabs || []).slice(0, 10);
  const filas = await Promise.all(lista.map((t) => {
    const p = { page: "1", perPage: "30" };
    if (t.tabId !== "HOME") p.tabId = String(t.tabId);
    return call("GET", "/wefeed-tv-bff/home/operating", p, null, s).then((d) => ({ t, items: collect(d) }), () => null);
  }));
  const rows = [];
  for (const f of filas) {
    if (!f || !f.items.length) continue;
    const t = f.t;
    rows.push({
      id: "t" + t.tabId, title: String(t.name || t.tabId), ref: "t:" + t.tabId,
      items: f.items.slice(0, 30),
      genre: t.tabId === "MOVIE" ? "peliculas" : t.tabId === "TV" ? "series" : "anime"
    });
  }
  try { kino.log("inicio pestañas=" + lista.length + " filas=" + rows.length); } catch (e) {}
  if (!rows.length) throw kino.error("unavailable", "MovieBox no devolvió catálogo");
  return rows;
}

export async function browse(ref, cursor) {
  const s = await boot();
  if (!ref || !ref.startsWith("t:")) return { items: [] };
  const page = String(Number(cursor) || 1);
  const tab = ref.slice(2);
  const p = { page: page, perPage: "30" };
  if (tab !== "HOME") p.tabId = tab;
  const d = await call("GET", "/wefeed-tv-bff/home/operating", p, null, s);
  const items = collect(d);
  return { items: items, next: items.length ? String(Number(page) + 1) : undefined };
}

// Títulos en otros idiomas: TMDB conoce el nombre en español y el original/inglés del mismo título.
async function alternos(kw) {
  if (typeof kino.tmdb !== "function") return [];
  const nombres = [];
  const vistos = {};
  const poner = (n) => {
    n = String(n || "").trim();
    const k = n.toLowerCase();
    if (!n || vistos[k] || !/^[\u0000-\u024F\s]+$/.test(n)) return;
    vistos[k] = 1; nombres.push(n);
  };
  try {
    const j = await kino.tmdb("/search/multi", { query: kw, language: "en-US", page: 1, include_adult: "false" });
    const lista = ((j && j.results) || []).filter((x) => x && (x.media_type === "movie" || x.media_type === "tv")).slice(0, 3);
    for (const x of lista) {
      poner(x.title || x.name);
      poner(x.original_title || x.original_name);
    }
  } catch (e) {
    try { kino.log("alternos fallo " + String((e && (e.code || e.message)) || e)); } catch (e2) {}
  }
  return nombres;
}

export async function search(q) {
  const s = await boot();
  const kw = String((q && q.q) || (typeof q === "string" ? q : "") || "").trim();
  if (!kw) return [];
  const sinArt = kw.replace(/^(el|la|los|las|un|una)\s+/i, "").trim();
  const claves = [kw];
  if (sinArt && sinArt.toLowerCase() !== kw.toLowerCase()) claves.push(sinArt);
  const alt = (await alternos(kw)).filter((n) => !claves.some((c) => c.toLowerCase() === n.toLowerCase())).slice(0, 4);
  const pedidos = [];
  alt.forEach((k) => pedidos.push({ k, tipo: "0", page: 1 }));
  claves.forEach((k, i) => {
    ["0", "1", "2"].forEach((tipo) => pedidos.push({ k, tipo, page: 1 }));
    if (i === 0) { pedidos.push({ k, tipo: "0", page: 2 }); pedidos.push({ k, tipo: "0", page: 3 }); }
  });
  const pedir = (p) => call("GET", "/wefeed-tv-bff/search/result",
    { keyword: p.k, page: String(p.page), perPage: "30", subjectType: p.tipo }, null, s)
    .then((d) => (d.items || []).map(item).filter((x) => x.title && x.id), () => []);
  const tandas = await Promise.all(pedidos.map(pedir));
  const out = [];
  const visto = {};
  const suma = (list) => {
    for (const x of list) if (!visto[x.id]) { visto[x.id] = 1; out.push(x); }
  };
  tandas.forEach(suma);
  for (const k of claves) {
    try {
      const d = await call("GET", "/wefeed-tv-bff/search/everyone", { keyword: k }, null, s);
      suma((d.items || []).map(item).filter((x) => x.title && x.id));
    } catch (e) {}
  }
  try {
    kino.log("buscar " + claves.join(" | ") + " alt=" + alt.join(" | ") + " tandas=" + tandas.map((p) => p.length).join(",") + " total=" + out.length +
      (out[0] ? " primero=" + out[0].title : ""));
  } catch (e) {}
  return out;
}

function pickStream(p) {
  const list = p.streams || p.resources || [];
  const mp4 = list.find((x) => {
    const u = String((x && x.url) || x || "");
    return String((x && x.format) || "").toUpperCase() === "MP4" || /\.mp4(\?|$)/i.test(u);
  });
  return mp4 || list[0];
}

export async function episodes(ref) {
  const s = await boot();
  const id = String(ref).replace(/^[ms]:/, "").split(":")[0];
  const sea = await call("GET", "/wefeed-tv-bff/subject/season-info", { subjectId: id }, null, s);
  const out = [];
  for (const sn of sea.seasons || []) {
    const se = Number(sn.se || 1);
    const max = Number(sn.maxEp || 0);
    for (let ep = 1; ep <= max; ep++) {
      out.push({ season: se, number: ep, ref: "m:" + id + ":" + se + ":" + ep, title: "Episodio " + ep });
    }
  }
  return { episodes: out };
}

export async function resolve(ref) {
  const s = await boot();
  const parts = String(ref).replace(/^[ms]:/, "").split(":");
  const id = parts[0];
  const det = await call("GET", "/wefeed-tv-bff/subject/get", { subjectId: id }, null, s);
  let se = parts[1] || "0";
  let ep = parts[2] || "0";
  if (Number(det.subjectType) === 2 && (!parts[1] || !parts[2])) {
    try {
      const sea = await call("GET", "/wefeed-tv-bff/subject/season-info", { subjectId: id }, null, s);
      const first = (sea.seasons || [])[0];
      if (first) se = String(first.se || 1);
      ep = "1";
    } catch (e) {}
  }
  const pedir = (ruta, extra) => call("GET", ruta,
    Object.assign({ subjectId: id, se: se, ep: ep, vipLevel: "2" }, extra || {}), null, s);
  const buscar = (o) => {
    const urls = [];
    (function walk(x, d, key) {
      if (!x || d > 7) return;
      if (typeof x === "string") {
        if (/^https?:\/\//i.test(x) && !/\.(jpe?g|png|webp|gif|vtt|srt)(\?|$)/i.test(x) && !/subtitle|cover|image/i.test(key)) urls.push({ url: x, key: key });
        return;
      }
      if (typeof x !== "object") return;
      if (Array.isArray(x)) { x.forEach((v) => walk(v, d + 1, key)); return; }
      Object.keys(x).forEach((k) => walk(x[k], d + 1, k));
    })(o, 0, "");
    return urls;
  };
  let p = await pedir("/wefeed-tv-bff/subject/play-info/v2");
  let r = pickStream(p);
  let url = r && (r.url || r);
  if (!url || typeof url !== "string") {
    const hallados = buscar(p);
    const mejor = hallados.find((x) => /\.mp4(\?|$)/i.test(x.url)) || hallados.find((x) => /\.(m3u8|mpd)(\?|$)/i.test(x.url)) || hallados[0];
    if (mejor) { url = mejor.url; r = { url: mejor.url }; }
  }
  if (!url) {
    // otra ruta del mismo servicio, por si la v2 no trae enlace para este título
    try {
      p = await pedir("/wefeed-tv-bff/subject/play-info");
      r = pickStream(p);
      url = r && (r.url || r);
      if (!url || typeof url !== "string") {
        const h2 = buscar(p);
        const m2 = h2.find((x) => /\.mp4(\?|$)/i.test(x.url)) || h2[0];
        if (m2) { url = m2.url; r = { url: m2.url }; }
      }
    } catch (e) {}
  }
  if (!url) {
    try { kino.log("sin enlace id=" + id + " tipo=" + det.subjectType + " se=" + se + " ep=" + ep + " resp=" + JSON.stringify(p).slice(0, 500)); } catch (e) {}
    throw kino.error("unavailable", "MovieBox no entregó el enlace");
  }
  const mime = /\.mpd(\?|$)/i.test(url) ? "application/dash+xml" : /\.m3u8(\?|$)/i.test(url) ? "application/vnd.apple.mpegurl" : "video/mp4";
  const headers = r && r.signCookie ? { Cookie: r.signCookie } : undefined;
  return { url: url, mime: mime, headers: headers };
}