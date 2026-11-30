const UA = "okhttp/4.12.0";
const NAV_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Mobile Safari/537.36";
const APPID = "a1b2c3d4-e5f6-7890-abcd-ef1234567890";
const DEVICE = "f47ac10b-58cc-4372-a567-0e02b2c3d479";
const SITIO = "https://shiwaimov.com/";
const API = ["https://prop.shiwaimov.com", "https://api.shiwaimov.com", "https://check.shiwaimov.com"];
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
let rutaMem = null;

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
  return /blocked_resolve|you have been blocked|Attention Required|cf-error-details|cf-browser-verification|Just a moment\.\.\.|Enable JavaScript and cookies|checking your browser/i
    .test(String(body || "").slice(0, 1500));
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

function apiHeaders(c) {
  const now = new Date();
  let offset = "-05:00";
  try {
    const mins = -now.getTimezoneOffset();
    const abs = Math.abs(mins);
    offset = (mins < 0 ? "-" : "+") + ("0" + Math.floor(abs / 60)).slice(-2) + ":" + ("0" + (abs % 60)).slice(-2);
  } catch (e) {}
  const appid = (c && c.appid) || APPID;
  const h = {
    "User-Agent": UA,
    "Accept": "application/json, text/plain, */*",
    "Accept-Language": "es-ES,es;q=0.9,en;q=0.8",
    "clientType": "android_mxl",
    "platformid": "android",
    "devicemodel": "android",
    "deviceId": (c && c.device) || DEVICE,
    "appid": appid,
    "versionCode": "80",
    "rnVersion": "2.13.0",
    "lang": en() ? "en" : "es",
    "timezone": "GMT" + offset,
    "Referer": SITIO,
    "Origin": "https://shiwaimov.com"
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

/* ---------- rutas candidatas ---------- */

function restoDe(path) {
  return String(path || "").replace(/^\/api\/v1/, "").replace(/^\/api/, "");
}

function armar(host, prefijo, resto, conAppid, c) {
  const appid = (c && c.appid) || APPID;
  return host + prefijo + resto + (conAppid ? ("?appid=" + appid) : "");
}

function combos() {
  return [
    { h: API[0], p: "/api/v1", a: true },
    { h: API[0], p: "/api/v1", a: false },
    { h: API[1], p: "/api/v1", a: false },
    { h: "https://shiwaimov.com", p: "/api/v1", a: false },
    { h: API[0], p: "/api", a: false },
    { h: "https://shiwaimov.com", p: "/api/v1", a: true },
    { h: API[2], p: "/api/v1", a: false }
  ];
}

function candidatas(path, c) {
  const resto = restoDe(path);
  const out = [];
  const vistos = {};
  if (rutaMem && rutaMem.h) {
    const u = armar(rutaMem.h, rutaMem.p, resto, rutaMem.a, c);
    vistos[u] = true;
    out.push({ host: rutaMem.h, prefijo: rutaMem.p, appid: rutaMem.a, url: u });
  }
  for (const k of combos()) {
    const u = armar(k.h, k.p, resto, k.a, c);
    if (vistos[u]) continue;
    vistos[u] = true;
    out.push({ host: k.h, prefijo: k.p, appid: k.a, url: u });
  }
  return out;
}

async function guardarRuta(r) {
  rutaMem = r;
  try { await kino.storage.set("ruta", JSON.stringify(r)); } catch (e) {}
}

async function sondear() {
  const resto = "/movie/1726/servers";
  const c = await asegurarCred();
  const base = proxyBase();
  const salida = [];

  const probar = async (t, porProxy) => {
    if (!canSpend()) { salida.push("tiempo"); return false; }
    reqs++;
    let code = "red";
    let texto = "";
    try {
      const destino = porProxy ? viaProxy(base, armar(t.h, t.p, resto, t.a, c)) : armar(t.h, t.p, resto, t.a, c);
      const r = await kino.fetch(destino, { headers: apiHeaders(c), timeoutMs: 5000 });
      code = String(r.status);
      texto = await bodyOf(r);
    } catch (e) {
      code = (e && e.code) || "red";
    }
    const marca = blocked(texto) ? " bloq" : (/^\s*\{/.test(texto) ? " json" : "");
    salida.push((porProxy ? "P:" : "") + t.h.replace(/^https:\/\//, "").slice(0, 12) + t.p + (t.a ? "+a" : "") + "=" + code + marca);
    if (/^\s*\{/.test(texto) && !blocked(texto)) {
      await guardarRuta({ h: t.h, p: t.p, a: t.a });
      salida.push("ELEGIDA");
      return true;
    }
    return false;
  };

  if (base && (await pingProxy(base))) {
    const tres = combos().slice(0, 3);
    for (const t of tres) {
      if (await probar(t, true)) return salida.join(" | ");
    }
  }
  for (const t of combos()) {
    if (await probar(t, false)) return salida.join(" | ");
  }
  return salida.join(" | ");
}

/* ---------- credenciales de la web ---------- */

async function credenciales() {
  const crudo = await kino.storage.get("cred");
  if (!crudo) return null;
  try {
    const c = JSON.parse(crudo);
    if (c && Date.now() - Number(c.t) < VIDA_CRED && (c.cookies || c.token)) return c;
  } catch (e) {}
  return null;
}

async function renovarCredenciales() {
  if (!hayNavegador()) return null;
  try {
    const r = await kino.browser.page(SITIO, {
      headers: { "User-Agent": NAV_UA, Accept: "text/html,application/xhtml+xml" },
      waitFor: true,
      timeoutMs: 20000,
      collect: {
        cookies: ["cf_clearance", "__cf_bm"],
        localStorage: ["token", "access_token", "auth_token", "appToken", "appid", "deviceId"]
      }
    });
    const cookies = aCookie(r && r.cookies);
    const ls = (r && r.localStorage) || {};
    const token = String(ls.token || ls.access_token || ls.auth_token || ls.appToken || "");
    if (!cookies && !token) {
      log("sin credenciales, pagina " + ((r && r.html) ? String(r.html).length + " bytes" : "vacia"));
      return null;
    }
    const c = {
      t: Date.now(),
      cookies: cookies,
      token: token,
      appid: String(ls.appid || ""),
      device: String(ls.deviceId || "")
    };
    await kino.storage.set("cred", JSON.stringify(c));
    log("credenciales cookie=" + (cookies ? "si" : "no") + " token=" + (token ? "si" : "no"));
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
  const base = proxyBase();
  if (base && canSpend() && (await pingProxy(base))) {
    reqs++;
    try {
      const r = await kino.fetch(viaProxy(base, url), { headers: h, timeoutMs: 9000 });
      const text = await bodyOf(r);
      if (r.ok && text && !proxyFailed(text) && !blocked(text)) return text;
    } catch (e) {}
  }
  if (!canSpend()) return "";
  reqs++;
  try {
    const r = await kino.fetch(url, { headers: h, timeoutMs: 9000 });
    const text = await bodyOf(r);
    if (r.ok && text && !blocked(text)) return text;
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
  if (!rutaMem) {
    try {
      const g = await kino.storage.get("ruta");
      if (g) rutaMem = JSON.parse(g);
    } catch (e) {}
  }
  const lista = candidatas(path, c);
  const base = proxyBase();
  let last = "";

  if (base && canSpend() && (await pingProxy(base))) {
    for (let i = 0; i < lista.length && i < 3 && canSpend(); i++) {
      reqs++;
      try {
        const r = await kino.fetch(viaProxy(base, lista[i].url), { headers: apiHeaders(c), timeoutMs: 8000 });
        const text = await bodyOf(r);
        if (proxyFailed(text)) { last = "proxy"; continue; }
        if (blocked(text)) { last = "bloqueado"; continue; }
        if (!r.ok) { last = "http " + r.status; continue; }
        const data = jsonFromText(text);
        if (data) {
          await guardarRuta({ h: lista[i].host, p: lista[i].prefijo, a: lista[i].appid });
          return data;
        }
        last = "json";
      } catch (e) {
        last = (e && e.code) || "proxy";
      }
    }
  }

  for (let i = 0; i < lista.length && i < 4 && canSpend(); i++) {
    reqs++;
    try {
      const r = await kino.fetch(lista[i].url, { headers: apiHeaders(c), timeoutMs: 6000 });
      const text = await bodyOf(r);
      if (blocked(text)) { last = "bloqueado"; continue; }
      if (!r.ok) { last = "http " + r.status; continue; }
      const data = jsonFromText(text);
      if (data) {
        await guardarRuta({ h: lista[i].host, p: lista[i].prefijo, a: lista[i].appid });
        return data;
      }
      last = "json";
    } catch (e) {
      last = (e && e.code) || "red";
    }
  }

  if (hayNavegador() && canSpend()) {
    try {
      const r = await porNavegador(lista[0].url);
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
  deadline = Date.now() + 24000;
  proxyOkAt = 0;
  cred = null;

  let sitio = "red";
  try {
    const r = await kino.fetch(SITIO, { headers: { "User-Agent": NAV_UA }, timeoutMs: 5000 });
    sitio = String(r.status);
  } catch (e) {}

  const c = await credenciales();
  const credTxt = c ? ("cred " + (c.token ? "token " : "") + (c.cookies ? "cookie" : "")) : "sin cred";
  const nav = hayNavegador() ? "nav si" : "nav no";
  const base = proxyBase();
  const proxyTxt = base ? ((await pingProxy(base)) ? "proxy ok" : "proxy mal") : "sin proxy";

  const res = await sondear();
  return { estado: "sitio " + sitio + " · " + credTxt + " · " + nav + " · " + proxyTxt + " · " + res };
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
  if (isM3u8(u)) return (await validateM3u8(u)) ? { url: u, mime: M3U8 } : null;
  if (isMp4(u)) return { url: u, mime: "video/mp4" };
  if (d >= MAX_EMBED_DEPTH || !canSpend()) return null;

  let origin = u;
  const m = /^https?:\/\/[^/]+/.exec(u);
  if (m) origin = m[0];

  const text = await getText(u, { "User-Agent": UA, "Referer": origin + "/", "Origin": origin, "Accept": "*/*" });
  if (!text) return null;
  if (blocked(text)) return null;

  const flat = unescapeText(text);
  if (flat.indexOf("#EXTM3U") !== -1) return { url: u, mime: M3U8 };

  let json = null;
  try { json = JSON.parse(flat); } catch (e) {}
  const hay = json ? JSON.stringify(json) : flat;

  const lists = m3u8In(hay);
  for (let i = 0; i < lists.length && canSpend(); i++) {
    if (await validateM3u8(lists[i], u)) return { url: lists[i], mime: M3U8 };
  }
  const files = mp4In(hay);
  if (files.length) return { url: files[0], mime: "video/mp4" };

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
  deadline = Date.now() + 19000;
  const parts = String(ref || "").split(":");
  const kind = parts[0];

  if (kind === "tv") {
    const data = await episodes(ref);
    const first = data && data.episodes && data.episodes[0];
    if (!first) throw kino.error("not_found", "serie sin episodios", { userMessage: pick(MSG.empty) });
    reqs = 0;
    deadline = Date.now() + 19000;
    return resolve(first.ref);
  }

  const id = parts[1];
  if (!id || (kind !== "mv" && kind !== "ep")) throw kino.error("not_found", "ref");

  const sn = kind === "ep" ? parts[2] : "";
  const ep = kind === "ep" ? parts[3] : "";
  const idxRaw = kind === "ep" ? parts[4] : parts[2];

  let path;
  if (kind === "mv") {
    path = "/api/v1/movie/" + enc(id) + "/servers";
  } else {
    path = "/api/v1/tv/" + enc(id) + "/season/" + enc(sn) +
      "/episode/" + enc(ep) + "/servers";
  }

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

  const origin = (/^https?:\/\/[^/]+/.exec(stream.url) || [])[0] || "https://prop.shiwaimov.com";
  const out = {
    url: stream.url,
    mime: stream.mime,
    headers: { "User-Agent": UA, "Referer": origin + "/" }
  };
  if (alternatives.length) out.alternatives = alternatives;
  return out;
}