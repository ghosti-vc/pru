const UA = "okhttp/4.12.0";
const NAV_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Mobile Safari/537.36";
const APPID = "a1b2c3d4-e5f6-7890-abcd-ef1234567890";
const DEVICE = "f47ac10b-58cc-4372-a567-0e02b2c3d479";
const SITIO = "https://shiwaimov.com/";
const API = ["https://prop.shiwaimov.com", "https://api.shiwaimov.com", "https://check.shiwaimov.com"];
const SITIO_BASE = "https://shiwaimov.com";
const IMG = "https://image.tmdb.org/t/p/w500";
const M3U8 = "application/vnd.apple.mpegurl";
const MAX_SERVERS = 4;
const MAX_SEASONS = 25;
const MAX_EPISODES = 5000;
const MAX_CANDIDATES = 4;
const MAX_EMBED_DEPTH = 3;
const MAX_REQUESTS = 45;
const VIDA_CRED = 1800000;

let reqs = 0;
let deadline = 0;
let proxyOkAt = 0;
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
  noproxy: ["El servidor bloqueó la conexión. Escribe la dirección del proxy en la configuración.",
            "The server blocked the connection. Type the proxy address in the settings."],
  proxy: ["El proxy del celular no responde. Revísalo en Termux.",
          "The phone proxy is not answering. Check it in Termux."],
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
  return /blocked_resolve|you have been blocked|Attention Required|cf-error-details|cf-browser-verification|Error 10\d\d|Access denied|Just a moment\.\.\.|Enable JavaScript and cookies|checking your browser/i
    .test(String(body || "").slice(0, 2000));
}

function proxyFailed(body) {
  return /"(upstream_error|proxy_error|proxy_timeout)"/.test(String(body || "").slice(0, 300));
}

function canSpend() { return reqs < MAX_REQUESTS && (!deadline || Date.now() < deadline); }

function aCookie(c) {
  if (!c) return "";
  if (typeof c === "string") return c;
  const partes = [];
  for (const k in c) if (c[k]) partes.push(k + "=" + c[k]);
  return partes.join("; ");
}

function appidAjuste() {
  try { return String(kino.config.get("appid") || "").trim(); } catch (e) { return ""; }
}

function apiHeaders(c) {
  const now = new Date();
  let offset = "-05:00";
  try {
    const mins = -now.getTimezoneOffset();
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
    "deviceId": (c && c.device) || DEVICE,
    "versionCode": "80",
    "rnVersion": "2.13.0",
    "lang": en() ? "en" : "es",
    "timezone": "GMT" + offset,
    "Origin": SITIO_BASE,
    "Referer": SITIO
  };
  if (c && c.token) h.token = c.token;
  if (c && c.cookies) h.Cookie = c.cookies;
  return h;
}

async function bodyOf(r) {
  try {
    const t = await r.text();
    if (t) return t;
  } catch (e) {}
  try { return JSON.stringify(await r.json()); } catch (e) { return ""; }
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

function jsonFromText(text) {
  const t = unescapeText(String(text || "")).trim();
  if (!t) return null;
  try {
    const d = JSON.parse(t);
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

/* ---------- credenciales y appid ---------- */

function buscarAppid(texto) {
  const t = String(texto || "");
  const a = /["']appid["']\s*[:=]\s*["']([^"']{8,64})["']/i.exec(t);
  if (a) return a[1];
  const b = /[?&]appid=([A-Za-z0-9._-]{8,64})/i.exec(t);
  if (b) return b[1];
  return "";
}

async function credenciales() {
  const crudo = await kino.storage.get("cred");
  if (!crudo) return null;
  try {
    const c = JSON.parse(crudo);
    if (c && Date.now() - Number(c.t) < VIDA_CRED && (c.cookies || c.token || c.appid)) return c;
  } catch (e) {}
  return null;
}

async function renovarCredenciales() {
  if (!hayNavegador()) return null;
  try {
    const r = await kino.browser.page(SITIO, {
      headers: { "User-Agent": NAV_UA, Accept: "text/html,application/xhtml+xml" },
      waitFor: true,
      timeoutMs: 22000,
      collect: {
        cookies: ["cf_clearance", "__cf_bm"],
        localStorage: ["token", "access_token", "auth_token", "appToken", "appid", "deviceId"]
      }
    });
    const html = String((r && r.html) || "");
    const cookies = aCookie(r && r.cookies);
    const ls = (r && r.localStorage) || {};
    let appid = String(ls.appid || "") || buscarAppid(html);
    const token = String(ls.token || ls.access_token || ls.auth_token || ls.appToken || "");

    if (!appid && html) {
      const re = /src=["']([^"']+\.js[^"']*)["']/gi;
      let m;
      let n = 0;
      while ((m = re.exec(html)) !== null && n < 2) {
        n++;
        let u = cleanUrl(m[1]);
        if (!/^https?:\/\//i.test(u)) u = SITIO_BASE + (u.charAt(0) === "/" ? "" : "/") + u;
        try {
          const jr = await kino.fetch(u, { headers: { "User-Agent": NAV_UA, Referer: SITIO }, timeoutMs: 9000 });
          const js = await bodyOf(jr);
          const hallado = buscarAppid(js);
          if (hallado) { appid = hallado; break; }
        } catch (e) {}
      }
    }

    if (!cookies && !token && !appid) {
      log("sin credenciales, pagina " + html.length + " bytes " + (blocked(html) ? "bloqueada" : ""));
      return null;
    }
    const c = {
      t: Date.now(),
      cookies: cookies,
      token: token,
      appid: appid,
      device: String(ls.deviceId || "")
    };
    await kino.storage.set("cred", JSON.stringify(c));
    log("credenciales cookie=" + (cookies ? "si" : "no") + " token=" + (token ? "si" : "no") + " appid=" + (appid ? appid.slice(0, 40) : "no"));
    return c;
  } catch (e) {
    log("renovar falla " + ((e && e.code) || e));
    return null;
  }
}

async function asegurarCred() {
  if (cred) return cred;
  cred = await credenciales();
  if (cred) return cred;
  cred = await renovarCredenciales();
  return cred;
}

/* ---------- rutas candidatas ---------- */

function appids(c) {
  const out = [];
  const pon = (v) => { const s = String(v || "").trim(); if (s && out.indexOf(s) === -1) out.push(s); };
  pon(appidAjuste());
  if (c) pon(c.appid);
  pon(APPID);
  return out;
}

function candidatos(path, c) {
  const out = [];
  const bases = API.concat([SITIO_BASE]);
  const ids = appids(c);
  for (const b of bases) {
    for (const a of ids) out.push(b + path + "?appid=" + enc(a));
  }
  for (const b of bases) out.push(b + path);
  return out;
}

async function viaGuardada() {
  try {
    const s = await kino.storage.get("via");
    return s ? JSON.parse(s) : null;
  } catch (e) { return null; }
}

async function recordarVia(url, path) {
  try {
    const i = url.indexOf(path);
    if (i < 0) return;
    const base = url.slice(0, i);
    const m = /[?&]appid=([^&]*)/.exec(url);
    await kino.storage.set("via", JSON.stringify({ base: base, appid: m ? decodeURIComponent(m[1]) : "" }));
  } catch (e) {}
}

/* ---------- red ---------- */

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
    headers: { "User-Agent": NAV_UA, Accept: "application/json, text/plain, */*", Referer: SITIO },
    waitFor: true,
    timeoutMs: 14000
  });
  const html = String((p && p.html) || "");
  const data = jsonFromPage(html);
  if (data) return data;
  if (blocked(html)) return "bloqueado";
  return p && p.status ? "pagina " + p.status : "pagina";
}

async function mxlJson(path) {
  await null;
  const c = await asegurarCred();
  const base = proxyBase();
  const lista = candidatos(path, c);
  let last = "";
  let renovado = false;

  const v = await viaGuardada();
  if (v && v.base) {
    const pref = v.base + path + (v.appid ? "?appid=" + enc(v.appid) : "");
    const i = lista.indexOf(pref);
    if (i > 0) lista.unshift(lista.splice(i, 1)[0]);
  }

  for (let i = 0; i < lista.length && canSpend(); i++) {
    reqs++;
    const corto = lista[i].replace(/^https?:\/\//, "").slice(0, 70);
    try {
      const r = await kino.fetch(lista[i], { headers: apiHeaders(c), timeoutMs: 6000 });
      const text = await bodyOf(r);
      if (blocked(text)) { last = "bloqueado"; log("waf " + corto); continue; }
      if (r.status === 403) {
        last = "http 403";
        log("403 " + corto);
        if (!renovado) { renovado = true; cred = await renovarCredenciales(); }
        continue;
      }
      if (!r.ok) { last = "http " + r.status; log(r.status + " " + corto); continue; }
      const data = jsonFromText(text);
      if (data) {
        log("ok " + corto);
        await recordarVia(lista[i], path);
        return data;
      }
      last = "json";
    } catch (e) {
      last = (e && e.code) || "red";
    }
  }

  if (base && canSpend() && (await pingProxy(base))) {
    for (let i = 0; i < lista.length && canSpend(); i++) {
      reqs++;
      try {
        const r = await kino.fetch(viaProxy(base, lista[i]), { headers: apiHeaders(c), timeoutMs: 8000 });
        const text = await bodyOf(r);
        if (proxyFailed(text)) { last = "proxy"; continue; }
        if (blocked(text)) { last = "bloqueado"; continue; }
        if (!r.ok) { last = "http " + r.status; continue; }
        const data = jsonFromText(text);
        if (data) return data;
        last = "json";
      } catch (e) {
        last = (e && e.code) || "proxy";
      }
    }
  }

  if (hayNavegador() && canSpend()) {
    try {
      const r = await porNavegador(API[0] + path + (c && c.appid ? "?appid=" + enc(c.appid) : ""));
      if (r && typeof r === "object") { log("navegador ok", path); return r; }
      last = String(r);
      log("navegador sin paso", path, last);
    } catch (e) {
      last = (e && e.code) || "navegador";
      log("navegador error", path, last);
    }
  }

  log("mxl sin respuesta", path, last, "peticiones", reqs);
  if (last === "bloqueado") throw kino.error("geo_blocked", "cf", { userMessage: pick(MSG.block) });
  if (!base && !hayNavegador()) throw kino.error("auth_required", "sin proxy", { userMessage: pick(MSG.noproxy) });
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
  deadline = Date.now() + 6000;
  proxyOkAt = 0;
  const base = proxyBase();
  const c = await credenciales();
  const v = await viaGuardada();
  const credTxt = c
    ? ("credenciales " + (c.token ? "token si " : "") + (c.cookies ? "cookie si " : "") + (c.appid ? "appid " + c.appid.slice(0, 20) : ""))
    : "sin credenciales";
  const viaTxt = v && v.base ? "via " + v.base.replace(/^https?:\/\//, "") : "sin via";
  const nav = hayNavegador() ? "navegador disponible" : "sin navegador";
  if (!base) return { estado: "Sin proxy: " + nav + ", " + credTxt + ", " + viaTxt };
  if (await pingProxy(base)) return { estado: "Proxy conectado en " + base + ", " + credTxt + ", " + viaTxt };
  return { estado: "El proxy no responde en " + base + ", " + credTxt + ", " + viaTxt };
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
      out