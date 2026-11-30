const UA = "okhttp/4.12.0";
const NAV_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Mobile Safari/537.36";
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
const MAX_SERVERS = 4;
const MAX_SEASONS = 25;
const MAX_EPISODES = 5000;
const MAX_CANDIDATES = 4;
const MAX_EMBED_DEPTH = 3;
const MAX_REQUESTS = 45;
const VIDA_CRED = 1500000;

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

function llaveCruda() {
  let s = "";
  for (let i = 0; i < LLAVE_HEX.length; i += 2) {
    s += String.fromCharCode(parseInt(LLAVE_HEX.substr(i, 2), 16));
  }
  return s;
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
    "X-Llave": llaveCruda(),
    "X-Aparato": (c && c.device) || "",
    "X-App-Version": APP_VERSION,
    "Referer": SITIO,
    "Origin": "https://shiwaimov.com"
  };
  if (c && c.credencial) h["X-Cred"] = c.credencial;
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

async function registrar() {
  if (typeof kino.crypto.hmac !== "function") {
    throw kino.error("unavailable", "sin hmac", { userMessage: "Actualiza Kino para conectar con MXL." });
  }
  const id = await nuevoId();
  const mensaje = id + APARATO + CERT;
  const claves = [
    { n: "latin1", k: llaveCruda() },
    { n: "hex", k: LLAVE_HEX },
    { n: "b64", k: btoa(llaveCruda()) }
  ];

  for (const cl of claves) {
    let firma = "";
    try {
      firma = String(await kino.crypto.hmac("sha256", cl.k, mensaje)).slice(0, LARGO_FIRMA);
    } catch (e) {
      log("hmac falla " + ((e && e.code) || e));
      continue;
    }
    const c = { t: Date.now(), device: id, credencial: "" };
    const ruta = "/registrar?id=" + enc(id) + "&fs=" + firma + "&v=" + Date.now() +
      "&red=wifi&m=" + enc(APARATO) + "&pa=" + PAIS;
    let r = null;
    try {
      r = await kino.fetch(BASE + ruta, { headers: apiHeaders(c), timeoutMs: 9000 });
    } catch (e) {
      log("registrar red " + ((e && e.code) || e));
      continue;
    }
    const texto = await bodyOf(r);
    log("registrar " + cl.n + " -> " + r.status + " " + String(texto).slice(0, 140));
    if (!r.ok || blocked(texto)) continue;
    const d = jsonFromText(texto);
    const credencial = String((d && (d.credencial || d.token || d.cred)) || "");
    if (!credencial) continue;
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

/* ---------- llamadas ---------- */

function restos(path) {
  const limpio = String(path || "").replace(/^\/api\/v1\/access-sentry/, "").replace(/^\/api\/v1/, "");
  return [
    "/api/v1/access-sentry" + limpio,
    "/api/v1" + limpio,
    limpio
  ];
}

async function mxlJson(path) {
  await null;
  const c = await asegurarCred();
  const base = proxyBase();
  const lista = restos(path);
  let last = "";

  for (const ruta of lista) {
    if (!canSpend()) break;
    const url = BASE + ruta;
    if (base && (await pingProxy(base))) {
      reqs++;
      try {
        const r = await kino.fetch(viaProxy(base, url), { headers: apiHeaders(c), timeoutMs: 8000 });
        const text = await bodyOf(r);
        if (!proxyFailed(text) && !blocked(text) && r.ok) {
          const d = jsonFromText(text);
          if (d) return d;
        }
      } catch (e) {}
    }
    if (!canSpend()) break;
    reqs++;
    try {
      const r = await kino.fetch(url, { headers: apiHeaders(c), timeoutMs: 7000 });
      const text = await bodyOf(r);
      if (blocked(text)) { last = "bloqueado"; continue; }
      if (r.status === 403 || r.status === 401) {
        last = "http " + r.status;
        await kino.storage.set("cred", "");
        cred = await registrar();
        continue;
      }
      if (!r.ok) { last = "http " + r.status; continue; }
      const d = jsonFromText(text);
      if (d) return d;
      last = "json";
    } catch (e) {
      last = (e && e.code) || "red";
    }
  }

  log("mxl sin respuesta", path, last, "peticiones", reqs);
  if (last === "bloqueado") throw kino.error("geo_blocked", "cf", { userMessage: pick(MSG.block) });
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

  const c = await asegurarCred();
  const credTxt = (c && c.credencial) ? "cred ok" : "sin cred";
  const base = proxyBase();
  const proxyTxt = base ? ((await pingProxy(base)) ? "proxy ok" : "proxy mal") : "sin proxy";

  let home = "-";
  if (c && c.credencial) {
    try {
      const r = await kino.fetch(BASE + "/api/v1/access-sentry/home/", { headers: apiHeaders(c), timeoutMs: 6000 });
      const t = await bodyOf(r);
      home = String(r.status) + (blocked(t) ? " bloq" : (/^\s*\{/.test(t) ? " json" : ""));
    } catch (e) {
      home = (e && e.code) || "red";
    }
  }

  return { estado: "sitio " + sitio + " · " + credTxt + " · " + proxyTxt + " · home " + home };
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
    headers: { "User-Agent": UA, "Referer": origin + "/" }
  };
  if (alternatives.length) out.alternatives = alternatives;
  return out;
}