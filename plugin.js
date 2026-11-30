const UA = "okhttp/4.12.0";
const UA_NAV = "Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const BASE = "https://prop.shiwaimov.com";
const SITIO = "https://shiwaimov.com/";
const IMG = "https://image.tmdb.org/t/p/w500";
const M3U8 = "application/vnd.apple.mpegurl";
const LLAVE_HEX = "e7af1ed7de1ffddd7bd3fe37ebdffde9ef3fe1ae39edfeb8";
const CERT = "9381e4d77c1d42a3d02472331249bed8e76a8df6af7082214ea8fcfc30aa653d";
const APARATO = "t0k0f1x0.d1m1r1.g1.j1";
const APP_VERSION = "80";
const PAIS = "CO";
const LARGO_FIRMA = 10;
const VIDA_CRED = 1500000;
const MAX_SERVERS = 4;
const MAX_SEASONS = 25;
const MAX_EPISODES = 5000;
const MAX_CANDIDATES = 4;
const MAX_EMBED_DEPTH = 3;
const MAX_REQUESTS = 45;
const BROWSER_MS = 12000;
const CACHE_MS = 300000;
const BROWSER_COOLDOWN_MS = 600000;
const PROPS = ["init-encript.properties", "application-encript.properties"];

let reqs = 0;
let deadline = 0;
let proxyOkAt = 0;
let browserDownUntil = 0;
let cred = null;

function log() {
  try { kino.log(Array.prototype.slice.call(arguments).join(" ")); } catch (e) {}
}

function enc(v) { return encodeURIComponent(String(v)); }
function en() { return String(kino.lang || "es-CO").toLowerCase().indexOf("en") === 0; }
function pick(pair) { return en() ? pair[1] : pair[0]; }
function tmdbLang() { return en() ? "en-US" : "es-ES"; }

const MSG = {
  down: ["El servidor de MXL no responde ahora. Inténtalo más tarde.",
         "MXL is not answering right now. Try again later."],
  block: ["El servidor bloqueó la conexión. Inténtalo otra vez en un rato.",
          "The server blocked the connection. Try again in a while."],
  empty: ["Este título no tiene ningún servidor disponible.",
          "This title has no server available."],
  tmdb: ["No pude cargar el catálogo. Revisa tu conexión.",
         "Could not load the catalog. Check your connection."]
};

const GENRES = {
  28: "accion", 12: "aventura", 16: "animacion", 35: "comedia", 80: "crimen",
  99: "documental", 18: "drama", 10751: "infantil", 14: "fantasia",
  36: "historia", 27: "terror", 10402: "musica", 9648: "misterio",
  10749: "romance", 878: "ciencia-ficcion", 10770: "pelicula-de-tv",
  53: "suspenso", 10752: "guerra", 37: "western"
};

function genresOf(ids) {
  const out = [];
  if (!Array.isArray(ids)) return out;
  for (let i = 0; i < ids.length && out.length < 5; i++) {
    const g = GENRES[ids[i]];
    if (g && out.indexOf(g) === -1) out.push(g);
  }
  return out;
}

function cleanUrl(u) {
  if (!u) return "";
  return String(u).trim()
    .replace(/&amp;/g, "&")
    .replace(/\\u0026/gi, "&")
    .replace(/\\\//g, "/")
    .replace(/^["'<]+|["'>]+$/g, "");
}

function unescapeText(t) {
  return String(t || "")
    .replace(/\\\//g, "/")
    .replace(/\\u0026/gi, "&")
    .replace(/&amp;/g, "&");
}

function isM3u8(u) { return /\.m3u8(?:[?#]|$)/i.test(u); }
function isMp4(u) { return /\.mp4(?:[?#]|$)/i.test(u); }

function blocked(body) {
  return /blocked_resolve|you have been blocked|Attention Required|cf-error-details|cf-browser-verification|cf-chl|Just a moment\.\.\.|Enable JavaScript and cookies|checking your browser/i
    .test(String(body || "").slice(0, 1500));
}

function proxyFailed(body) {
  return /"(upstream_error|proxy_error|proxy_timeout)"/.test(String(body || "").slice(0, 300));
}

function canSpend() { return reqs < MAX_REQUESTS && (!deadline || Date.now() < deadline); }

/* ---------- formas de la llave ---------- */

function bytesLlave() {
  const b = [];
  for (let i = 0; i < LLAVE_HEX.length; i += 2) b.push(parseInt(LLAVE_HEX.substr(i, 2), 16));
  return b;
}

function llaveCruda() {
  const b = bytesLlave();
  let s = "";
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return s;
}

function llaveUtf8() {
  const b = bytesLlave();
  let s = "";
  let i = 0;
  while (i < b.length) {
    const c = b[i];
    if (c < 0x80) { s += String.fromCharCode(c); i++; continue; }
    let n = 0;
    let cp = 0;
    if (c >= 0xc2 && c <= 0xdf) { n = 1; cp = c & 0x1f; }
    else if (c >= 0xe0 && c <= 0xef) { n = 2; cp = c & 0x0f; }
    else if (c >= 0xf0 && c <= 0xf4) { n = 3; cp = c & 0x07; }
    else { s += "\ufffd"; i++; continue; }
    let k = 1;
    let ok = true;
    while (k <= n) {
      const cc = b[i + k];
      if (cc === undefined || (cc & 0xc0) !== 0x80) { ok = false; break; }
      cp = (cp << 6) | (cc & 0x3f);
      k++;
    }
    if (!ok) { s += "\ufffd"; i++; continue; }
    s += String.fromCharCode(cp);
    i += n + 1;
  }
  return s;
}

function llaveDe(f) {
  if (f === 1) return llaveUtf8();
  if (f === 2) return LLAVE_HEX;
  return llaveCruda();
}

async function formaGuardada() {
  try { return Math.max(0, Math.min(2, Number(await kino.storage.get("forma")) || 0)); } catch (e) { return 0; }
}

async function guardarForma(f) {
  try { await kino.storage.set("forma", String(f)); } catch (e) {}
}

function ordenFormas(base) {
  const out = [];
  for (let i = 0; i < 3; i++) out.push((base + i) % 3);
  return out;
}

async function nuevoId() {
  const h = await kino.crypto.hash("sha256", String(Date.now()) + ":" + String(Math.random()) + ":" + String(reqs));
  return h.slice(0, 8);
}

function apiHeaders(c) {
  let offset = "-05:00";
  try {
    const mins = -new Date().getTimezoneOffset();
    const abs = Math.abs(mins);
    offset = (mins < 0 ? "-" : "+") + ("0" + Math.floor(abs / 60)).slice(-2) + ":" + ("0" + (abs % 60)).slice(-2);
  } catch (e) {}
  const h = {
    "User-Agent": UA,
    "Accept": "application/json, text/plain, */*",
    "Accept-Language": "es-ES,es;q=0.9,en;q=0.8",
    "clientType": "android_mxl",
    "platformid": "android",
    "devicemodel": "android",
    "versionCode": APP_VERSION,
    "rnVersion": "2.13.0",
    "lang": en() ? "en" : "es",
    "timezone": "GMT" + offset,
    "X-Llave": llaveDe((c && c.forma) || 0),
    "X-Aparato": (c && c.device) || "",
    "X-App-Version": APP_VERSION,
    "Referer": SITIO,
    "Origin": "https://shiwaimov.com"
  };
  if (c && c.credencial) h["X-Cred"] = c.credencial;
  return h;
}

async function bodyOf(r) {
  try {
    const t = await r.text();
    if (t) return t;
  } catch (e) {}
  try { return JSON.stringify(await r.json()); } catch (e) { return ""; }
}

function jsonFromText(text) {
  const t = unescapeText(String(text || "")).trim();
  if (!t) return null;
  try {
    const d = JSON.parse(t);
    return d && typeof d === "object" ? d : null;
  } catch (e) { return null; }
}

function jsonFromPage(html) {
  let t = unescapeText(String(html || ""));
  t = t.replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
       .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const i = t.indexOf("{");
  const j = t.lastIndexOf("}");
  if (i === -1 || j <= i) return null;
  try {
    const d = JSON.parse(t.slice(i, j + 1));
    return d && typeof d === "object" ? d : null;
  } catch (e) { return null; }
}

function normBase(raw) {
  let s = String(raw || "").trim();
  if (!s) return "";
  if (s.indexOf("http://") !== 0 && s.indexOf("https://") !== 0) s = "http://" + s;
  return s.replace(/\/+$/, "");
}

function viaProxy(base, url) {
  return base + "/proxy/" + String(url).replace(/^https?:\/\//, "");
}

function proxyBase() {
  try { return normBase(kino.config.get("proxy")); } catch (e) { return ""; }
}

function hayNavegador() {
  return typeof kino.browser === "object" && kino.browser && typeof kino.browser.page === "function";
}

async function pingProxy(base) {
  if (!base) return false;
  if (proxyOkAt && Date.now() - proxyOkAt < 45000) return true;
  reqs++;
  try {
    const r = await kino.fetch(base + "/health", { headers: { "User-Agent": UA }, timeoutMs: 2500 });
    if (!r.ok) return false;
    const text = await bodyOf(r);
    if (!/"status"\s*:\s*"ok"/.test(text)) return false;
    proxyOkAt = Date.now();
    return true;
  } catch (e) {
    return false;
  }
}

/* ---------- credencial ---------- */

async function credGuardada() {
  const crudo = await kino.storage.get("cred");
  if (!crudo) return null;
  try {
    const c = JSON.parse(crudo);
    if (c && c.credencial && Date.now() - Number(c.t) < VIDA_CRED) return c;
  } catch (e) {}
  return null;
}

async function pedir(url, c) {
  reqs++;
  try {
    const r = await kino.fetch(url, { headers: apiHeaders(c), timeoutMs: 9000 });
    const text = await bodyOf(r);
    if (r.status === 403 || blocked(text)) return { estado: "bloqueado" };
    if (r.status === 401) return { estado: "401" };
    if (!r.ok) return { estado: "http " + r.status, texto: text };
    const d = jsonFromText(text);
    if (d) return { estado: "ok", data: d };
    return { estado: "json", texto: text };
  } catch (e) {
    return { estado: (e && e.code) || "red" };
  }
}

async function registrar() {
  if (typeof kino.crypto.hmac !== "function") {
    throw kino.error("unavailable", "sin hmac", { userMessage: "Actualiza Kino para conectar con MXL." });
  }
  const id = await nuevoId();
  const mensaje = id + APARATO + CERT;
  const formas = ordenFormas(await formaGuardada());

  for (const f of formas) {
    if (!canSpend()) break;
    let firma = "";
    try {
      firma = String(await kino.crypto.hmac("sha256", llaveDe(f), mensaje)).slice(0, LARGO_FIRMA);
    } catch (e) {
      log("hmac falla " + ((e && e.code) || e));
      continue;
    }
    const c = { t: Date.now(), device: id, credencial: "", forma: f };
    const ruta = "/registrar?id=" + enc(id) + "&fs=" + firma + "&v=" + Date.now() +
      "&red=wifi&m=" + enc(APARATO) + "&pa=" + PAIS;
    const res = await pedir(BASE + ruta, c);
    log("registrar f" + f + " -> " + res.estado + " " + String(res.texto || "").slice(0, 100));
    if (res.estado === "bloqueado") continue;
    await guardarForma(f);
    if (res.estado !== "ok") return null;
    const credencial = String((res.data && (res.data.credencial || res.data.token || res.data.cred)) || "");
    if (!credencial) return null;
    c.credencial = credencial;
    try { await kino.storage.set("cred", JSON.stringify(c)); } catch (e) {}
    return c;
  }
  return null;
}

async function asegurarCred() {
  if (cred && cred.credencial) return cred;
  cred = await credGuardada();
  if (cred) return cred;
  cred = await registrar();
  return cred;
}

/* ---------- caché y navegador ---------- */

async function cacheGet(key) {
  try {
    const all = (await kino.storage.get("srv")) || {};
    const e = all[key];
    if (!e || Date.now() - e.at > CACHE_MS) return null;
    return e.data;
  } catch (e) { return null; }
}

async function cachePut(key, data) {
  try {
    const all = (await kino.storage.get("srv")) || {};
    all[key] = { at: Date.now(), data: data };
    const keys = Object.keys(all);
    if (keys.length > 20) {
      keys.sort(function (a, b) { return all[a].at - all[b].at; });
      for (let i = 0; i < keys.length - 20; i++) delete all[keys[i]];
    }
    await kino.storage.set("srv", all);
  } catch (e) {}
}

async function browserDown() {
  if (!browserDownUntil) {
    try { browserDownUntil = Number(await kino.storage.get("navdown")) || 0; } catch (e) {}
  }
  return Date.now() < browserDownUntil;
}

async function markBrowserDown() {
  browserDownUntil = Date.now() + BROWSER_COOLDOWN_MS;
  try { await kino.storage.set("navdown", browserDownUntil); } catch (e) {}
}

async function getText(url, headers) {
  const h = headers || {};
  if (canSpend()) {
    reqs++;
    try {
      const r = await kino.fetch(url, { headers: h, timeoutMs: 9000 });
      const text = await bodyOf(r);
      if (r.ok && text && !blocked(text)) return text;
    } catch (e) {}
  }
  const base = proxyBase();
  if (!base || !canSpend()) return "";
  reqs++;
  try {
    const r = await kino.fetch(viaProxy(base, url), { headers: h, timeoutMs: 9000 });
    const text = await bodyOf(r);
    if (r.ok && text && !proxyFailed(text) && !blocked(text)) return text;
  } catch (e) {}
  return "";
}

async function porNavegador(url) {
  reqs++;
  const p = await kino.browser.page(url, {
    headers: { "User-Agent": UA_NAV, Accept: "application/json, text/plain, */*", Referer: SITIO },
    waitFor: true,
    timeoutMs: BROWSER_MS
  });
  const html = String((p && p.html) || "");
  const data = jsonFromPage(html);
  if (data) return data;
  if (blocked(html)) return "bloqueado";
  return p && p.status ? "pagina " + p.status : "pagina";
}

/* ---------- llamadas ---------- */

function rutas(path) {
  const limpio = String(path || "").replace(/^\/api\/v1\/access-sentry/, "").replace(/^\/api\/v1/, "");
  return ["/api/v1/access-sentry" + limpio, "/api/v1" + limpio, limpio];
}

async function mxlJson(path) {
  await null;
  const hit = await cacheGet(path);
  if (hit) { log("cache", path); return hit; }

  const base = proxyBase();
  const lista = rutas(path);
  let last = "";
  let forma = 0;

  const c0 = (await asegurarCred()) || { device: await nuevoId(), forma: await formaGuardada() };

  for (const f of ordenFormas(c0.forma || 0)) {
    if (!canSpend()) break;
    const c = { device: c0.device, credencial: c0.credencial, forma: f };
    let paso = false;
    for (const ruta of lista) {
      if (!canSpend()) break;
      const res = await pedir(BASE + ruta, c);
      last = res.estado;
      if (res.estado === "bloqueado") break;
      paso = true;
      if (res.estado === "ok") { await guardarForma(f); await cachePut(path, res.data); return res.data; }
      if (res.estado === "401") { try { await kino.storage.set("cred", ""); } catch (e) {} cred = await registrar(); }
    }
    if (paso) { forma = f; await guardarForma(f); break; }
  }

  if (base && canSpend() && (await pingProxy(base))) {
    for (const ruta of lista) {
      if (!canSpend()) break;
      reqs++;
      try {
        const r = await kino.fetch(viaProxy(base, BASE + ruta), { headers: apiHeaders({ device: c0.device, credencial: c0.credencial, forma: forma }), timeoutMs: 9000 });
        const text = await bodyOf(r);
        if (proxyFailed(text)) { last = "proxy"; continue; }
        if (blocked(text)) { last = "bloqueado"; continue; }
        if (!r.ok) { last = "http " + r.status; continue; }
        const data = jsonFromText(text);
        if (data) { await cachePut(path, data); return data; }
        last = "json";
      } catch (e) { last = (e && e.code) || "proxy"; }
    }
  }

  if (hayNavegador() && canSpend() && !(await browserDown())) {
    try {
      const r = await porNavegador(BASE + lista[0]);
      if (r && typeof r === "object") { await cachePut(path, r); return r; }
      last = String(r);
      if (last === "bloqueado") await markBrowserDown();
      log("navegador sin paso", path, last);
    } catch (e) {
      last = (e && e.code) || "navegador";
      if (last === "blocked" || last === "rate_limited") await markBrowserDown();
      log("navegador error", path, last);
    }
  }

  log("mxl sin respuesta", path, last, "forma", forma, "peticiones", reqs);
  if (last === "bloqueado" || last === "blocked") throw kino.error("unavailable", "cf", { userMessage: pick(MSG.block) });
  throw kino.error("unavailable", "mxl " + last, { userMessage: pick(MSG.down) });
}

async function tmdb(path, params) {
  if (typeof kino.tmdb !== "function") throw kino.error("unavailable", "kino.tmdb");
  const p = { language: tmdbLang() };
  if (params) for (const k in params) p[k] = params[k];
  return kino.tmdb(path, p);
}

function toItem(r, kind) {
  const title = String(r.title || r.name || "Sin titulo").slice(0, 200);
  const year = String(r.release_date || r.first_air_date || "").slice(0, 4);
  const series = kind === "series";
  const item = {
    id: (series ? "tv" : "mv") + r.id,
    ref: (series ? "tv:" : "mv:") + r.id,
    title: title,
    kind: kind,
    poster: r.poster_path ? IMG + r.poster_path : undefined,
    overview: r.overview ? String(r.overview).slice(0, 500) : undefined,
    genres: genresOf(r.genre_ids),
    adult: r.adult === true,
    ids: { tmdb: r.id }
  };
  if (/^\d{4}$/.test(year)) item.year = year;
  if (typeof r.vote_average === "number" && r.vote_average > 0) {
    item.rating = Math.round(r.vote_average * 10) / 10;
  }
  return item;
}

export async function settingsStatus() {
  await null;
  reqs = 0;
  deadline = Date.now() + 24000;
  proxyOkAt = 0;
  cred = null;

  const c = await asegurarCred();
  const credTxt = (c && c.credencial) ? "cred ok" : "sin cred";
  const base = proxyBase();
  const proxyTxt = base ? ((await pingProxy(base)) ? "proxy ok" : "proxy mal") : "sin proxy";

  let props = "";
  for (const f of PROPS) {
    if (!canSpend()) break;
    const res = await pedir(BASE + "/" + f, c || { forma: await formaGuardada() });
    props += " " + f.slice(0, 4) + "=" + res.estado;
    if (res.estado === "ok" || res.estado === "json") props += "[" + String(res.texto || JSON.stringify(res.data || {})).replace(/\s+/g, " ").slice(0, 60) + "]";
  }

  return { estado: credTxt + " · " + proxyTxt + " ·" + props };
}

export async function search(arg) {
  await null;
  reqs = 0;
  deadline = Date.now() + 12000;
  const q = String((arg && (arg.query || arg.q)) || arg || "").trim();
  if (!q) return [];
  let data;
  try {
    data = await tmdb("/search/multi", { query: q, include_adult: false });
  } catch (e) {
    throw kino.error("unavailable", "tmdb search", { userMessage: pick(MSG.tmdb) });
  }
  const out = [];
  const results = (data && data.results) || [];
  for (let i = 0; i < results.length && out.length < 100; i++) {
    const r = results[i];
    if (r.media_type === "movie") out.push(toItem(r, "movie"));
    else if (r.media_type === "tv") out.push(toItem(r, "series"));
  }
  return out;
}

const ROWS = [
  { id: "trending", path: "/trending/all/week", genre: "peliculas", title: ["Tendencias", "Trending"] },
  { id: "movies", path: "/movie/popular", genre: "peliculas", title: ["Peliculas populares", "Popular movies"] },
  { id: "series", path: "/tv/popular", genre: "series", title: ["Series populares", "Popular series"] },
  { id: "top", path: "/movie/top_rated", genre: "peliculas", title: ["Mejor calificadas", "Top rated"] },
  { id: "airing", path: "/tv/on_the_air", genre: "series", title: ["Series al aire", "On the air"] }
];

export async function home() {
  await null;
  reqs = 0;
  deadline = Date.now() + 12000;
  const out = [];
  for (let i = 0; i < ROWS.length; i++) {
    const row = ROWS[i];
    try {
      const data = await tmdb(row.path, {});
      const items = [];
      const results = (data && data.results) || [];
      for (let j = 0; j < results.length && items.length < 60; j++) {
        const r = results[j];
        let kind = null;
        if (row.id === "trending") {
          if (r.media_type === "movie") kind = "movie";
          else if (r.media_type === "tv") kind = "series";
        } else if (row.id === "movies" || row.id === "top") kind = "movie";
        else kind = "series";
        if (kind) items.push(toItem(r, kind));
      }
      if (!items.length) continue;
      out.push({ id: row.id, title: pick(row.title), genre: row.genre, items: items });
    } catch (e) {
      log("fila", row.id, (e && e.message) || e);
    }
  }
  if (!out.length) throw kino.error("unavailable", "home vacia", { userMessage: pick(MSG.tmdb) });
  return out;
}

export async function episodes(ref) {
  await null;
  reqs = 0;
  deadline = Date.now() + 12000;
  const parts = String(ref || "").split(":");
  const id = Number(parts[1]);
  if (!id) throw kino.error("not_found", "ref de serie");
  const show = await tmdb("/tv/" + id, {});
  const all = (show && show.seasons) || [];
  const seasons = [];
  for (let i = 0; i < all.length && seasons.length < MAX_SEASONS; i++) {
    if (Number(all[i].season_number) > 0) seasons.push(Number(all[i].season_number));
  }
  const out = [];
  for (let s = 0; s < seasons.length; s++) {
    const sn = seasons[s];
    let data;
    try {
      data = await tmdb("/tv/" + id + "/season/" + sn, {});
    } catch (e) {
      log("temporada", sn, (e && e.message) || e);
      continue;
    }
    const eps = (data && data.episodes) || [];
    for (let e = 0; e < eps.length; e++) {
      const ep = eps[e];
      const n = Number(ep.episode_number);
      if (!n) continue;
      const node = {
        season: sn,
        number: n,
        ref: "ep:" + id + ":" + sn + ":" + n,
        title: String(ep.name || ("Episodio " + n)).slice(0, 200)
      };
      if (ep.overview) node.overview = String(ep.overview).slice(0, 500);
      if (ep.still_path) node.still = IMG + ep.still_path;
      if (/^\d{4}-\d{2}-\d{2}$/.test(ep.air_date || "")) node.airDate = ep.air_date;
      out.push(node);
      if (out.length >= MAX_EPISODES) break;
    }
    if (out.length >= MAX_EPISODES) break;
  }
  if (!out.length) throw kino.error("not_found", "sin episodios");
  return {
    series: {
      ref: "tv:" + id,
      title: String(show.name || "Serie").slice(0, 200),
      poster: show.poster_path ? IMG + show.poster_path : undefined
    },
    episodes: out
  };
}

async function validateM3u8(url, referer) {
  try {
    const h = { "User-Agent": UA, "Accept": "*/*", "Range": "bytes=0-2048" };
    if (referer) h.Referer = referer;
    const text = await getText(url, h);
    return text.indexOf("#EXTM3U") !== -1;
  } catch (e) {
    return false;
  }
}

function urlsIn(text, ext) {
  const out = [];
  const re = new RegExp("https?://[^\"'\\s<>\\\\]+?\\." + ext + "[^\"'\\s<>\\\\]*", "gi");
  let m;
  while ((m = re.exec(text)) !== null) {
    const u = cleanUrl(m[0]);
    if (u && out.indexOf(u) === -1) out.push(u);
    if (out.length >= MAX_CANDIDATES) break;
  }
  return out;
}

function m3u8In(text) { return urlsIn(text, "m3u8"); }
function mp4In(text) { return urlsIn(text, "mp4"); }

async function playable(url, depth) {
  const d = depth || 0;
  const u = cleanUrl(url);
  if (!u) return null;
  if (isM3u8(u)) return (await validateM3u8(u)) ? { url: u, mime: M3U8, referer: u } : null;
  if (isMp4(u)) return { url: u, mime: "video/mp4", referer: u };
  if (d >= MAX_EMBED_DEPTH || !canSpend()) return null;

  let origin = u;
  const m = /^https?:\/\/[^/]+/.exec(u);
  if (m) origin = m[0];

  const text = await getText(u, { "User-Agent": UA, "Referer": origin + "/", "Origin": origin, "Accept": "*/*" });
  if (!text) return null;
  if (blocked(text)) return null;

  const flat = unescapeText(text);
  if (flat.indexOf("#EXTM3U") !== -1) return { url: u, mime: M3U8, referer: u };

  let json = null;
  try { json = JSON.parse(flat); } catch (e) {}
  const hay = json ? JSON.stringify(json) : flat;

  const lists = m3u8In(hay);
  for (let i = 0; i < lists.length && canSpend(); i++) {
    if (await validateM3u8(lists[i], u)) return { url: lists[i], mime: M3U8, referer: u };
  }
  const files = mp4In(hay);
  if (files.length) return { url: files[0], mime: "video/mp4", referer: u };

  const iframe = /<iframe[^>]+src=["']([^"']+)["']/i.exec(text);
  if (iframe && iframe[1]) {
    let embed = cleanUrl(iframe[1]);
    if (!/^https?:\/\//i.test(embed)) {
      embed = origin + (embed.charAt(0) === "/" ? "" : "/") + embed;
    }
    return playable(embed, d + 1);
  }
  return null;
}

function lazyRef(kind, id, sn, ep, index) {
  return kind === "ep"
    ? "ep:" + id + ":" + sn + ":" + ep + ":" + index
    : "mv:" + id + ":" + index;
}

export async function resolve(ref) {
  await null;
  reqs = 0;
  deadline = Date.now() + (hayNavegador() ? 68000 : 17000);
  const parts = String(ref || "").split(":");
  const kind = parts[0];

  if (kind === "tv") {
    const data = await episodes(ref);
    const first = data && data.episodes && data.episodes[0];
    if (!first) throw kino.error("not_found", "serie sin episodios", { userMessage: pick(MSG.empty) });
    reqs = 0;
    deadline = Date.now() + (hayNavegador() ? 68000 : 17000);
    return resolve(first.ref);
  }

  const id = parts[1];
  if (!id || (kind !== "mv" && kind !== "ep")) throw kino.error("not_found", "ref");

  const sn = kind === "ep" ? parts[2] : "";
  const ep = kind === "ep" ? parts[3] : "";
  const idxRaw = kind === "ep" ? parts[4] : parts[2];

  const path = kind === "mv"
    ? "/movies/" + enc(id) + "/servers"
    : "/series/" + enc(id) + "/seasons/" + enc(sn) + "/episodes/" + enc(ep) + "/servers";

  const data = await mxlJson(path);
  const raw = (data && data.servers) || [];
  const list = [];
  for (let i = 0; i < raw.length && list.length < MAX_SERVERS; i++) {
    const s = raw[i] || {};
    const u = cleanUrl(s.url || s.link || s.a);
    if (!u || !/^https?:\/\//i.test(u)) continue;
    list.push({ url: u, name: String(s.name || s.label || s.b || "Servidor").slice(0, 40) });
  }
  if (!list.length) throw kino.error("not_found", "sin servidores", { userMessage: pick(MSG.empty) });

  const index = Number(idxRaw || 0) || 0;
  const order = [];
  if (list[index]) order.push(index);
  for (let i = 0; i < list.length; i++) if (i !== index) order.push(i);

  let stream = null;
  let used = -1;
  for (let i = 0; i < order.length && !stream && canSpend(); i++) {
    const found = await playable(list[order[i]].url, 0);
    if (found) { stream = found; used = order[i]; }
    else log("servidor sin enlace", list[order[i]].name);
  }
  if (!stream) throw kino.error("not_found", "sin enlace reproducible", { userMessage: pick(MSG.empty) });

  const alternatives = [];
  for (let i = 0; i < list.length && alternatives.length < 8; i++) {
    if (i === used) continue;
    alternatives.push({ label: list[i].name, ref: lazyRef(kind, id, sn, ep, i) });
  }

  const origin = (/^https?:\/\/[^/]+/.exec(stream.url) || [])[0] || BASE;
  const out = {
    url: stream.url,
    mime: stream.mime,
    headers: { "User-Agent": UA, "Referer": stream.referer || (origin + "/") }
  };
  if (alternatives.length) out.alternatives = alternatives;
  return out;
}