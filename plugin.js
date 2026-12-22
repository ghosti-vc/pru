/*
 * Kinora — plugin de Kino
 * Fuente: https://kinora.com.co (API JSON abierta, sin cuenta)
 *
 * Mapa del API (verificado con curl):
 *   GET /api/home                          -> {hero:[item], ...}
 *   GET /api/search?q=&audio=all&page=1&mode=title -> {results:[], next_cursor}
 *   GET /api/browse?media=movie|tv&category=popular -> {items:[], next_cursor}
 *   GET /api/detail?id=&media=&audio=all   -> detalle con imdb_id
 *   GET /api/season?id=&season=&audio=all  -> {episodes:[{number,name,still,air_date}]}
 *   GET /api/stream?id=&media=&imdb=&lang=&season=&episode=&nocache=1
 *        (header Referer: https://kinora.com.co/watch)
 *        -> {ok, streams:[{proxy_url:"/api/hls?p=..."}], playback_ttl:60, alt_token}
 *   GET /api/tv/catalog?language=es        -> {categories:[{label, channels:[...]}]}
 *   GET /api/tv/play?channel=<id>          -> {ok, streams:[{proxy_url}]}
 *   Todo el HLS (manifest, variantes, segmentos) sale por el proxy del propio
 *   kinora.com.co (/api/hls?u=...&m=manifest|segment). Sin EXT-X-KEY, sin DRM.
 */

const BASE = "https://kinora.com.co";
const UA = "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";
const REF_WATCH = "https://kinora.com.co/watch";
const HLS = "application/vnd.apple.mpegurl";

// genre_ids de TMDB -> categorías de Kino (ajustar si validate marca alguno)
const GENEROS = {
  28: "accion", 12: "aventura", 16: "anime", 35: "comedia", 80: "crimen",
  99: "documental", 18: "drama", 10751: "familiar", 14: "fantasia",
  36: "historia", 27: "terror", 9648: "misterio", 10749: "romance",
  878: "ciencia-ficcion", 53: "suspenso", 10752: "belico", 37: "western",
  10759: "accion", 10765: "ciencia-ficcion", 10768: "guerra", 10763: "noticias",
  10764: "realidad", 10766: "novela", 10767: "charlas"
};

function hoy() {
  try { return new Date().toISOString().slice(0, 10); } catch (e) { return ""; }
}

function ctxDe(arg) {
  return (arg && arg.context) ? arg.context : (arg || {});
}

function idioma(arg) {
  let v = "";
  try { v = String(kino.config.get("audio") || ""); } catch (e) {}
  if (!v) { const s = ctxDe(arg).settings || {}; v = typeof s.audio === "string" ? s.audio : ""; }
  return v || "es-MX";
}

// El ref llega como texto; antes también podía llegar dentro de un objeto.
function refDe(arg) {
  return typeof arg === "string" ? arg : (arg && arg.ref) || "";
}

// El id de Kino solo admite letras, números y . _ ~ - ; el ref sí puede llevar "|".
function idDe(ref) {
  return String(ref).replace(/[^A-Za-z0-9._~-]/g, "-").slice(0, 128);
}

// GET con UA de navegador y Referer de la web (el stream lo exige)
async function getJSON(ruta, params) {
  const url = new URL(BASE + ruta);
  if (params) {
    const ks = Object.keys(params);
    for (let i = 0; i < ks.length; i++) {
      const v = params[ks[i]];
      if (v !== undefined && v !== null && v !== "") {
        url.searchParams.set(ks[i], String(v));
      }
    }
  }
  const res = await kino.fetch(url.toString(), {
    headers: { "User-Agent": UA, "Referer": REF_WATCH, "Accept": "application/json" }
  });
  let data = null;
  if (res && typeof res.json === "function") {
    data = await res.json();
  } else {
    let txt = "";
    if (typeof res === "string") txt = res;
    else if (res && typeof res.text === "function") txt = await res.text();
    else if (res && typeof res.body === "string") txt = res.body;
    try { data = JSON.parse(txt); } catch (e) { data = null; }
  }
  if (!data || typeof data !== "object") throw kino.error("unavailable");
  if (data.ok === false) {
    if (data.error === "not_found") throw kino.error("not_found");
    throw kino.error("unavailable");
  }
  return data;
}

// Ref propio del plugin: k|<media>|<id tmdb>|<imdb|->|<season|->|<episode|->
function refPartes(ref) {
  const p = String(ref || "").split("|");
  return {
    media: p[1] === "tv" ? "tv" : (p[1] === "live" ? "live" : "movie"),
    id: p[2] || "",
    imdb: p[3] && p[3] !== "-" ? p[3] : "",
    season: p[4] && p[4] !== "-" ? p[4] : "",
    episode: p[5] && p[5] !== "-" ? p[5] : ""
  };
}

function itemDe(it) {
  if (!it || typeof it !== "object") return null;
  if (it.adult === true) return null; // +18 fuera (sin apiVersion 6)
  const title = it.title || it.name || "";
  if (!title || it.id === undefined || it.id === null) return null;
  const media = (it.media === "tv" || it.kind === "tv") ? "tv" : "movie";
  const genres = [];
  const gids = it.genre_ids || [];
  for (let i = 0; i < gids.length; i++) {
    const g = GENEROS[gids[i]];
    if (g && genres.indexOf(g) < 0) genres.push(g);
  }
  const ref = "k|" + media + "|" + String(it.id) + "|-|-|-";
  return {
    id: idDe(ref),
    ref: ref,
    title: title,
    kind: media === "tv" ? "series" : "movie",
    poster: it.poster || "",
    backdrop: it.backdrop || "",
    overview: it.overview || "",
    year: it.year || "",
    rating: typeof it.rating === "number" ? it.rating : undefined,
    genres: genres,
    ids: { tmdb: String(it.id) }
  };
}

function itemsDe(lista, max) {
  const out = [];
  if (!Array.isArray(lista)) return out;
  const tope = max || 60;
  for (let i = 0; i < lista.length && out.length < tope; i++) {
    const it = itemDe(lista[i]);
    if (it) out.push(it);
  }
  return out;
}

// ------------------------- home -------------------------
export async function home(arg) {
  await kino.sleep(0);
  const rows = [];
  // Filas del propio home de Kinora
  try {
    const h = await getJSON("/api/home", {});
    if (Array.isArray(h.hero) && h.hero.length) {
      const its = itemsDe(h.hero);
      if (its.length) rows.push({ id: "row-" + rows.length, title: "Para ti", items: its });
    }
    if (h && typeof h === "object") {
      const ks = Object.keys(h);
      for (let i = 0; i < ks.length && rows.length < 18; i++) {
        if (ks[i] === "hero") continue;
        const v = h[ks[i]];
        if (Array.isArray(v) && v.length > 2 && v[0] &&
            typeof v[0] === "object" && ("poster" in v[0] || "backdrop" in v[0])) {
          const its = itemsDe(v);
          if (its.length >= 3) rows.push({ id: "row-" + rows.length, title: "Kinora: " + ks[i], items: its });
        }
      }
    }
  } catch (e) { /* el home no debe morir por una fila */ }
  // Populares
  try {
    const p = await getJSON("/api/browse", { media: "movie", category: "popular" });
    const its = itemsDe(p.items);
    if (its.length) rows.push({ id: "row-" + rows.length, title: "Películas populares", genre: "peliculas", items: its });
  } catch (e) {}
  try {
    const s = await getJSON("/api/browse", { media: "tv", category: "popular" });
    const its = itemsDe(s.items);
    if (its.length) rows.push({ id: "row-" + rows.length, title: "Series populares", genre: "series", items: its });
  } catch (e) {}
  return rows;
}

// ------------------------- search -------------------------
export async function search(arg) {
  await kino.sleep(0);
  const q = arg && (arg.query || arg.q) ? String(arg.query || arg.q) : "";
  const p = { q: q, audio: "all", mode: "title" };
  if (arg && arg.cursor) p.cursor = arg.cursor;
  const d = await getJSON("/api/search", p);
  const items = itemsDe(d.results, 100);
  const out = { items: items };
  if (d.next_cursor) out.next = String(d.next_cursor);
  return out;
}

// ------------------------- episodes -------------------------
export async function episodes(arg) {
  await kino.sleep(0);
  const r = refPartes(refDe(arg));
  if (r.media !== "tv" || !r.id) throw kino.error("not_found");
  const d = await getJSON("/api/detail", { id: r.id, media: "tv", audio: "all" });
  const imdb = r.imdb || d.imdb_id || "";
  const nums = [];
  if (Array.isArray(d.seasons)) {
    for (let i = 0; i < d.seasons.length && nums.length < 30; i++) {
      const x = d.seasons[i] || {};
      const n = x.season_number !== undefined ? x.season_number : x.number;
      if (n !== undefined && n !== null && Number(n) > 0) nums.push(Number(n));
    }
  }
  if (!nums.length) nums.push(1);
  const hoyStr = hoy();
  const out = [];
  for (let k = 0; k < nums.length; k++) {
    let s;
    try { s = await getJSON("/api/season", { id: r.id, season: nums[k], audio: "all" }); } catch (e) { continue; }
    const eps = Array.isArray(s.episodes) ? s.episodes : [];
    for (let i = 0; i < eps.length; i++) {
      const e = eps[i];
      if (!e || e.number === undefined || e.number === null) continue;
      if (e.air_date && hoyStr && e.air_date > hoyStr) continue; // no estrenado
      const item = {
        season: nums[k],
        number: Number(e.number),
        ref: "k|tv|" + r.id + "|" + (imdb || "-") + "|" + nums[k] + "|" + e.number,
        title: e.name || ("Episodio " + e.number)
      };
      if (e.overview) item.overview = String(e.overview).slice(0, 500);
      if (e.still) item.still = e.still;
      out.push(item);
      if (out.length >= 3000) break;
    }
    if (out.length >= 3000) break;
  }
  if (!out.length) throw kino.error("not_found");
  return { episodes: out };
}

// ------------------------- resolve -------------------------
async function streamDe(params) {
  const d = await getJSON("/api/stream", params);
  if (!d.streams || !d.streams.length || !d.streams[0].proxy_url) {
    throw kino.error("unavailable");
  }
  const pu = d.streams[0].proxy_url;
  return pu.charAt(0) === "/" ? BASE + pu : pu;
}

export async function resolve(arg) {
  await kino.sleep(0);
  const r = refPartes(refDe(arg));
  const lang = idioma(arg);
  if (r.media === "live") {
    if (!r.id) { await kino.sleep(0); throw kino.error("not_found"); }
    const url = await streamDe({ channel: r.id });
    return { url: url, mime: HLS, headers: { "User-Agent": UA, "Referer": REF_WATCH } };
  }
  if (!r.id) { await kino.sleep(0); throw kino.error("not_found"); }
  let imdb = r.imdb;
  if (!imdb) {
    const d = await getJSON("/api/detail", { id: r.id, media: r.media, audio: "all" });
    imdb = d.imdb_id || "";
  }
  const params = { id: r.id, media: r.media, imdb: imdb, lang: lang, nocache: 1 };
  if (r.media === "tv" && r.season) {
    params.season = r.season;
    if (r.episode) params.episode = r.episode;
  }
  const url = await streamDe(params);
  console.info("[kinora] resolve ok:", r.media, r.id, r.season || "", r.episode || "");
  return { url: url, mime: HLS, headers: { "User-Agent": UA, "Referer": REF_WATCH } };
}
