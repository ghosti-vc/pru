// PelisJuanita para Kino. Solo películas y series.
// Token: sha256(cert:paquete::seed:minutoEpoch).minutoEpoch
// Servidores: base64(base64) -> AES-256-CBC (llave e IV fijos del sitio) -> JSON

const VERSION_PLUGIN = "1.3.5";

const BASE = "https://pelisjuanita.com/tv/app";
const ORIGEN = "https://pelisjuanita.com";
const CERT = "9381e4d77c1d42a3d02472331249bed8e76a8df6af7082214ea8fcfc30aa653d";
const PKG  = "com.pelisjuanita.app";
const VK   = "TuClaveSecretaSuperSeguraParaServidores2026!#".slice(0, 32);
const KK   = "1234567890123456";
const UA   = "Mozilla/5.0 (Linux; Android 14; Pixel 8 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Mobile Safari/537.36";
const HDR  = { "User-Agent": UA, Accept: "application/json" };
const SEED_TTL = 3600000;
const MAX_ALT  = 8;

const BUENOS = /vimeus|vimeos|callistanise|vidhide|voe\.sx|streamtape|hglink/i;
const MALOS  = /waaw|filemoon|seriesplayer|bysesukior|savefiles|morencius/i;

const VIVO = /^(TV|CANAL|CANALES|LIVE|CHANNEL|ENVIVO|EN VIVO|DIRECTO|STREAM)$/i;

const CATS = {};
for (const c of ["peliculas", "series", "anime", "accion", "animacion", "aventura", "belica",
  "biografia", "ciencia-ficcion", "clasicos", "comedia", "crimen", "deportes", "documental",
  "drama", "familia", "fantasia", "historia", "infantil", "musical", "misterio", "romance",
  "terror", "suspenso", "western", "noticias", "reality", "entretenimiento"]) CATS[c] = true;

const GEN = {
  accion: "accion", "acción": "accion", comedia: "comedia", drama: "drama",
  terror: "terror", miedo: "terror", animacion: "animacion", "animación": "animacion",
  anime: "anime", documental: "documental", documentales: "documental",
  romance: "romance", "ciencia ficcion": "ciencia-ficcion", "ciencia ficción": "ciencia-ficcion",
  thriller: "suspenso", suspenso: "suspenso", intriga: "suspenso",
  infantil: "infantil", familia: "familia", musica: "musical", "música": "musical",
  musical: "musical", deportes: "deportes", deportivo: "deportes",
  guerra: "belica", belica: "belica", "bélica": "belica", western: "western",
  misterio: "misterio", fantasia: "fantasia", "fantasía": "fantasia",
  crimen: "crimen", policial: "crimen", aventura: "aventura", historia: "historia",
  biografia: "biografia", "biografía": "biografia", reality: "reality",
  clasicos: "clasicos", "clásicos": "clasicos", noticias: "noticias",
  entretenimiento: "entretenimiento", shonen: "anime", isekai: "anime",
  mecha: "anime", escolar: "anime"
};


function enc(v) { return encodeURIComponent(String(v)); }
function en(ctx) { return String((ctx && ctx.lang) || kino.lang || "").startsWith("en"); }
function t(es, ingles, ctx) { return en(ctx) ? ingles : es; }
function idSeguro(s) { return String(s || "").replace(/[^A-Za-z0-9._~-]/g, "-").slice(0, 110) || "x"; }

/* ---------- token ---------- */

async function seed() {
  const guardado = await kino.storage.get("seed");
  const cuando = Number(await kino.storage.get("seed_at")) || 0;
  if (guardado && Date.now() - cuando < SEED_TTL) return guardado;
  let s = "pj_sec_seed_2026_init";
  try {
    const r = await kino.fetch(BASE + "/version.php", { headers: HDR, timeoutMs: 12000 });
    if (r.ok) {
      const j = r.json();
      if (j && j.sec_seed) s = String(j.sec_seed);
    }
  } catch (e) {}
  await kino.storage.set("seed", s);
  await kino.storage.set("seed_at", String(Date.now()));
  return s;
}

async function token() {
  const s = await seed();
  const min = Math.floor(Date.now() / 60000);
  const h = await kino.crypto.hash("sha256", CERT + ":" + PKG + "::" + s + ":" + min);
  return "app_version=8&pj_token=" + enc(h + "." + min);
}

async function api(ruta, extra, espera) {
  await kino.sleep(0);
  for (let i = 0; i < 2; i++) {
    const url = BASE + "/" + ruta + (extra ? "&" + extra : "") + "&" + (await token());
    const r = await kino.fetch(url, { headers: HDR, timeoutMs: espera || 12000 });
    if (r.status === 403) {
      await kino.storage.set("seed", "");
      await kino.storage.set("seed_at", "0");
      continue;
    }
    if (!r.ok) throw kino.error("unavailable", ruta + " " + r.status);
    return r.json();
  }
  throw kino.error("auth_required", "token");
}

/* ---------- utilidades ---------- */

function poster(p) {
  if (!p) return undefined;
  let s = String(p).trim();
  if (!s) return undefined;
  if (s.indexOf("//") === 0) s = "https:" + s;
  if (/^http:\/\//i.test(s)) s = "https://" + s.slice(7); // Kino solo abre imágenes por https
  if (/^https:\/\//i.test(s)) return s;
  return ORIGEN + (s.charAt(0) === "/" ? s : "/" + s);
}

const IMG_KEYS = ["img_frente", "poster", "poster_url", "portada", "caratula", "imagen", "image", "img", "cover", "thumbnail", "thumb", "poster_path", "img_fondo", "backdrop", "backdrop_path", "fondo"];
function urlImg(v) {
  v = String(v).trim();
  if (/^\/[A-Za-z0-9_-]{20,}\.(jpe?g|png|webp)$/.test(v)) return "https://image.tmdb.org/t/p/w500" + v; // ruta corta de TMDB
  return poster(v);
}
function posterOf(d) {
  for (const k of IMG_KEYS) { const v = d[k]; if (typeof v === "string" && v.trim()) return urlImg(v); }
  for (const k in d) {
    const v = d[k];
    if (typeof v === "string" && /\.(jpe?g|png|webp)(\?|$)/i.test(v) && !/fondo|backdrop|banner/i.test(k)) return urlImg(v);
  }
  return undefined;
}
// Una sola vez: anota los nombres de los campos del primer título para ver dónde viene la imagen.
let DIAG = false;
function diagCampos(d) {
  if (DIAG || !d || typeof d !== "object") return;
  DIAG = true;
  const ks = Object.keys(d).slice(0, 40);
  kino.log("campos del título: " + ks.join(","));
  const im = ks.filter((k) => typeof d[k] === "string" && /(jpe?g|png|webp|img|poster|imagen|portada)/i.test(k + d[k])).map((k) => k + "=" + String(d[k]).slice(0, 80));
  if (im.length) kino.log("campos de imagen: " + im.join(" | "));
}

function generos(txt) {
  if (!txt) return undefined;
  const out = [];
  for (const g of String(txt).split(/[,/|]/)) {
    const k = GEN[g.trim().toLowerCase()];
    if (k && CATS[k] && out.indexOf(k) < 0 && out.length < 5) out.push(k);
  }
  return out.length ? out : undefined;
}

function generoFila(cat) {
  const c = String(cat || "").toLowerCase();
  const exacto = GEN[c.trim()];
  if (exacto && CATS[exacto]) return exacto;
  for (const k in GEN) {
    if (k.length > 3 && c.indexOf(k) >= 0) {
      const g = GEN[k];
      if (CATS[g]) return g;
    }
  }
  if (c.indexOf("serie") >= 0) return "series";
  if (c.indexOf("anime") >= 0) return "anime";
  return "peliculas";
}

function esVivo(d) {
  const tipo = String((d && d.tipo) || "").trim();
  if (!VIVO.test(tipo)) return false;
  if (Number(d && d.temporadas) > 0) return false;
  return true;
}

const TIPOS_RAROS = {};
function item(d) {
  if (!d || esVivo(d)) return null;
  const tipo = String(d.tipo || "").toUpperCase().trim();
  const temporadas = Number(d.temporadas) > 0;
  let serie;
  if (/SERIE|DORAMA|NOVELA|ANIME|TEMPORADA/.test(tipo) || temporadas) serie = true;
  else if (!tipo || /PEL[IÍ]CULA|MOVIE|FILM/.test(tipo) || tipo === "TV") serie = false;
  else if (/CANAL|LIVE|VIVO|RADIO|STREAM/.test(tipo)) return null;
  else {
    serie = false;
    if (!TIPOS_RAROS[tipo]) { TIPOS_RAROS[tipo] = 1; kino.log("tipo nuevo: " + tipo.slice(0, 20) + " (lo trato como película)"); }
  }
  const slug = String(d.slug || d.id || "");
  if (!slug) return null;
  const anio = String(d.fecha_estreno || d["año"] || "").slice(0, 4);
  const it = {
    id: (serie ? "s-" : "m-") + idSeguro(slug),
    ref: (serie ? "s:" : "m:") + slug,
    title: d.titulo || d.nombre || "Sin título",
    kind: serie ? "series" : "movie",
    poster: posterOf(d),
    overview: d.sinopsis || undefined,
    genres: generos(d.genero),
    ids: (d.TMDbId || d.tmdb_id || d.tmdb) ? { tmdb: Number(d.TMDbId || d.tmdb_id || d.tmdb) || undefined } : undefined
  };
  const fondo = poster(d.img_fondo);
  if (fondo && fondo !== it.poster) it.backdrop = fondo;
  if (anio && Number(anio) > 1880) it.year = Number(anio);
  if (d.es_adulto === 1 || d.es_adulto === "1") it.adult = true;
  return it;
}

/* ---------- servidores ---------- */

function nombreServidor(s, i) {
  const a = String((s && s.server_name) || "").trim();
  if (a && a.toLowerCase() !== "unknown") return a;
  const b = String((s && s.ServerName) || "").trim();
  if (b && b.toLowerCase() !== "unknown") return b;
  const c = String((s && (s.nombre || s.name || s.label || s.titulo)) || "").trim();
  return c || "Servidor " + (i + 1);
}

function urlServidor(s) {
  if (typeof s === "string") return s.trim();
  if (!s) return "";
  const campos = ["url", "enlace", "link", "servidor", "embed", "file", "server_url", "iframe", "stream", "player"];
  for (const k of campos) {
    const v = s[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

function idiomaServidor(s) {
  const v = String((s && (s.idioma || s.language || s.lang)) || "").trim();
  return v;
}

async function descifrarTexto(txt) {
  const limpio = String(txt).replace(/\s+/g, "");
  const intentos = [];
  try {
    const una = atob(limpio);
    if (una) intentos.push(una);
  } catch (e) {}
  intentos.push(limpio);

  let ultimo = null;
  for (const data of intentos) {
    try {
      const plano = await kino.crypto.decrypt("aes-256-cbc", {
        key: VK, iv: KK, data,
        keyEncoding: "utf8", ivEncoding: "utf8",
        inputEncoding: "base64", outputEncoding: "utf8"
      });
      let arr = null;
      try {
        const j = JSON.parse(plano);
        if (Array.isArray(j)) arr = j;
        else if (j && Array.isArray(j.servidores)) arr = j.servidores;
        else if (j) arr = [j];
      } catch (e) {
        const urls = String(plano || "").match(/https?:\/\/[^\s"'<>\\]+/g) || [];
        arr = urls.length ? urls : null;
      }
      if (arr && arr.length) return arr;
    } catch (e) {
      ultimo = e;
    }
  }
  if (ultimo) kino.log("descifrado: " + (ultimo.name || "") + " " + (ultimo.message || String(ultimo)));
  throw kino.error("unavailable", "descifrado");
}

async function decifrar(txt) {
  await kino.sleep(0);
  if (!txt) return [];
  let crudos = [];
  if (Array.isArray(txt)) {
    if (!txt.length) return [];
    if (typeof txt[0] !== "string") crudos = txt;
    else {
      for (const s of txt) {
        try { crudos.push(...(await descifrarTexto(s))); } catch (e) {}
      }
    }
  } else if (typeof txt === "string") {
    crudos = await descifrarTexto(txt);
  } else if (typeof txt === "object") {
    crudos = [txt];
  }
  const out = [];
  for (let i = 0; i < crudos.length; i++) {
    const url = urlServidor(crudos[i]);
    if (!url) continue;
    const n = { nombre: nombreServidor(crudos[i], i), url };
    const id = idiomaServidor(crudos[i]);
    if (id) n.idioma = id;
    out.push(n);
  }
  return out;
}

function esDirecto(url) {
  return /\.(m3u8|mp4|mkv|webm|m4v|mov)(\?|$)/i.test(url);
}

function esHls(url) {
  return /\.m3u8(\?|$)/i.test(url) || /\/hls\//i.test(url) || /master\.m3u8/i.test(url) || /\/playlist/i.test(url) || /\/manifest/i.test(url);
}

function mimeDe(url, dado) {
  if (esHls(url)) return "application/x-mpegURL";
  if (/\.mp4(\?|$)/i.test(url)) return "video/mp4";
  if (/\.mkv(\?|$)/i.test(url)) return "video/x-matroska";
  if (/\.webm(\?|$)/i.test(url)) return "video/webm";
  if (dado) return dado;
  return "video/mp4";
}

function esBasura(url) {
  return /imasdk|ads-twitter|doubleclick|google-analytics|jwpltx|googletag|pubads|prebid|\/vast|banner|pixel|analytics/i.test(url);
}

function limpiarHeaders(h) {
  if (!h) return undefined;
  const out = {};
  for (const k of ["Referer", "Origin", "User-Agent", "Cookie", "Accept", "Accept-Language"]) {
    if (typeof h[k] === "string" && h[k]) out[k] = h[k];
  }
  return Object.keys(out).length ? out : undefined;
}

async function cargarRank() {
  try {
    const s = await kino.storage.get("rank");
    return s ? JSON.parse(s) : {};
  } catch (e) {
    return {};
  }
}

async function guardarRank(r) {
  try { await kino.storage.set("rank", JSON.stringify(r)); } catch (e) {}
}

function prioridad(nombre, url) {
  let p = 0;
  if (esHls(url)) p += 3;
  else if (esDirecto(url)) p += 1;
  if (BUENOS.test(nombre)) p += 2;
  if (MALOS.test(nombre)) p -= 3;
  return p;
}

function recolectar(r, out, hondura) {
  if (!r || (hondura || 0) > 4) return;
  if (typeof r === "string") {
    if (/^https?:\/\//i.test(r)) out.push({ url: r });
    return;
  }
  if (Array.isArray(r)) {
    for (const x of r) recolectar(x, out, (hondura || 0) + 1);
    return;
  }
  if (typeof r !== "object") return;
  if (typeof r.url === "string" && r.url) {
    out.push({ url: r.url, headers: r.headers, mime: r.mime });
  }
  for (const k of ["urls", "media", "items", "requests", "streams", "sources", "data"]) {
    if (r[k]) recolectar(r[k], out, (hondura || 0) + 1);
  }
}

// Para el log: quita lo que va después del "?" (ahí viajan tokens y la IP).
function sinQuery(s) { return String(s).replace(/\?[^"'\s,}]*/g, "?…"); }

async function capturar(url) {
  await kino.sleep(0);
  const r = await kino.browser.capture(url, {
    captureAll: kino.browser.captureAll === true,
    timeoutMs: 6000
  });
  try { kino.log("cruda " + sinQuery(JSON.stringify(r)).slice(0, 260)); } catch (e) {}

  const cands = [];
  recolectar(r, cands, 0);

  const vistos = {};
  const buenos = [];
  for (const c of cands) {
    if (!c.url || vistos[c.url]) continue;
    vistos[c.url] = true;
    if (esBasura(c.url)) continue;
    kino.log("cand " + sinQuery(c.url).slice(0, 150));
    buenos.push(c);
  }
  if (!buenos.length) return null;
  const pref = buenos.find((c) => esHls(c.url)) || buenos.find((c) => esDirecto(c.url));
  return pref || buenos[0];
}

/* ---------- catálogo ---------- */

// Si un título no trae portada pero sí número de TMDB, se pide la portada a TMDB (kino.tmdb).
const TM_POSTER = {};
async function llenarPortadas(items, max) {
  if (typeof kino.tmdb !== "function") return;
  const falta = items.filter((it) => !it.poster && it.ids && it.ids.tmdb).slice(0, max);
  if (!falta.length) return;
  let nuevas = 0;
  await Promise.race([
    Promise.all(falta.map(async (it) => {
      const key = it.kind + it.ids.tmdb;
      if (TM_POSTER[key] === undefined) {
        try {
          const d = await kino.tmdb("/" + (it.kind === "series" ? "tv" : "movie") + "/" + it.ids.tmdb, { language: "es-MX" });
          TM_POSTER[key] = d && d.poster_path ? "https://image.tmdb.org/t/p/w342" + d.poster_path : "";
          nuevas++;
        } catch (e) { TM_POSTER[key] = ""; }
      }
      if (TM_POSTER[key]) it.poster = TM_POSTER[key];
    })),
    kino.sleep(5000),
  ]);
  kino.log("portadas desde TMDB: " + falta.filter((it) => it.poster).length + " de " + falta.length);
}


function sinAcentos(s) {
  return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9ñ]+/g, " ").trim();
}

// Lee las filas del inicio. La primera página dice cuántas hay; las demás se piden a la vez.
async function leerHome(maxPag) {
  const filas = [];
  const porCat = {};
  const j1 = await api("home.php?q=&pagina=1", null, 9000);
  const total = Math.max(1, Number(j1 && j1.total_paginas) || 1);
  const paginas = [j1];
  const resto = [];
  for (let p = 2; p <= Math.min(total, maxPag); p++) {
    resto.push(api("home.php?q=&pagina=" + p, null, 9000).catch((e) => {
      kino.log("home: página " + p + " falló " + String((e && e.message) || e).slice(0, 50));
      return null;
    }));
  }
  for (const j of await Promise.all(resto)) paginas.push(j);
  for (const j of paginas) {
    for (const sec of (j && j.sections) || []) {
      const cat = String(sec.categoria || "Destacados").trim() || "Destacados";
      let fila = porCat[cat];
      if (!fila) {
        if (filas.length >= 20) continue;
        fila = { id: "fila-" + filas.length + "-" + idSeguro(cat).slice(0, 28), title: cat, genre: generoFila(cat), items: [], _refs: {} };
        porCat[cat] = fila;
        filas.push(fila);
      }
      for (const d of sec.data || []) {
        diagCampos(d);
        const it = item(d);
        if (!it) continue;
        if (fila._refs[it.ref]) continue;
        fila._refs[it.ref] = 1;
        fila.items.push(it);
        if (fila.items.length >= 60) break;
      }
    }
  }
  return filas;
}

export async function home() {
  await kino.sleep(0);
  const filas = (await leerHome(3)).filter((f) => f.items.length);
  const primeros = [];
  for (const f of filas) for (const it of f.items.slice(0, 6)) primeros.push(it);
  await llenarPortadas(primeros, 45);
  const primero = filas[0] && filas[0].items[0];
  kino.log("home: " + filas.length + " filas; ejemplo de portada: " + String((primero && primero.poster) || "ninguna").slice(0, 120));
  return filas.map((f) => ({ id: f.id, title: f.title, genre: f.genre, items: f.items }));
}

// Catálogo del inicio guardado 10 minutos: sirve de respaldo cuando la búsqueda del sitio no encuentra un título.
let CATALOGO = null;
async function catalogoLocal() {
  if (CATALOGO && Date.now() - CATALOGO.t < 600000) return CATALOGO.items;
  const items = [];
  const vistos = {};
  for (const f of await leerHome(6)) {
    for (const it of f.items) { if (!vistos[it.ref]) { vistos[it.ref] = 1; items.push(it); } }
  }
  CATALOGO = { t: Date.now(), items };
  return items;
}

// Búsqueda vacía: recorre todo el catálogo por páginas (primero la búsqueda del sitio sin texto; si no responde, las páginas del inicio).
async function todoElCatalogo(pag) {
  let items = [];
  let total = 1;
  try {
    const j = await api("buscar.php?q=&pagina=" + pag);
    total = Math.max(1, Number(j && j.total_paginas) || 1);
    for (const d of (j && (j.datos || j.resultados || j.data)) || []) {
      const it = item(d);
      if (it) items.push(it);
    }
  } catch (e) {
    kino.log("catálogo: buscar.php sin texto falló " + String((e && (e.code || e.message)) || e).slice(0, 50));
  }
  if (!items.length) {
    try {
      const j = await api("home.php?q=&pagina=" + pag, null, 9000);
      total = Math.max(1, Number(j && j.total_paginas) || 1);
      const vistos = {};
      for (const sec of (j && j.sections) || []) {
        for (const d of sec.data || []) {
          const it = item(d);
          if (it && !vistos[it.ref]) { vistos[it.ref] = 1; items.push(it); }
        }
      }
    } catch (e) {
      kino.log("catálogo: home.php falló " + String((e && (e.code || e.message)) || e).slice(0, 50));
    }
  }
  await llenarPortadas(items, 30);
  kino.log("catálogo completo pág " + pag + "/" + total + ": " + items.length);
  const out = { items };
  if (pag < total && items.length) out.next = String(pag + 1);
  return out;
}

export async function search(arg) {
  await kino.sleep(0);
  const o = arg && typeof arg === "object" ? arg : { query: arg };
  const q = String(o.query != null ? o.query : (o.q != null ? o.q : (o.text != null ? o.text : (o.term != null ? o.term : "")))).trim();
  const pag = Number(o.cursor) || 1;
  if (!q) return await todoElCatalogo(pag);

  // 1) Búsqueda del sitio; si no trae nada, se repite sin acentos ni signos.
  const variantes = [q];
  const limpio = sinAcentos(q);
  if (limpio && limpio !== q.toLowerCase()) variantes.push(limpio);
  let items = [];
  let total = 1;
  let crudos = 0;
  for (const v of variantes) {
    try {
      const j = await api("buscar.php?q=" + enc(v) + "&pagina=" + pag);
      const lista = (j && (j.datos || j.resultados || j.data)) || [];
      crudos += Array.isArray(lista) ? lista.length : 0;
      total = Math.max(total, Number(j && j.total_paginas) || 1);
      for (const d of Array.isArray(lista) ? lista : []) {
        const it = item(d);
        if (it) items.push(it);
        if (items.length >= 100) break;
      }
    } catch (e) {
      kino.log("buscar '" + v.slice(0, 30) + "' falló: " + String((e && (e.code || e.message)) || e).slice(0, 50));
    }
    if (items.length) break;
  }
  kino.log("buscar '" + q.slice(0, 30) + "': " + crudos + " del sitio, " + items.length + " válidos");

  // 2) Respaldo: buscar el título dentro del catálogo del inicio.
  if (!items.length && pag === 1) {
    try {
      const palabras = sinAcentos(q).split(" ").filter(Boolean);
      const cat = await catalogoLocal();
      items = cat.filter((it) => {
        const t2 = sinAcentos(it.title);
        return palabras.every((w) => t2.indexOf(w) >= 0);
      }).slice(0, 60);
      kino.log("buscar en el catálogo del inicio: " + items.length + " de " + cat.length);
    } catch (e) {
      kino.log("buscar en el catálogo falló: " + String((e && (e.code || e.message)) || e).slice(0, 50));
    }
  }

  await llenarPortadas(items, 30);
  const out = { items };
  if (pag < total && items.length) out.next = String(pag + 1);
  return out;
}

export async function episodes(ref) {
  await kino.sleep(0);
  const slug = String(ref || "").split(":")[1];
  if (!slug) return { episodes: [] };
  const det = await api("series.php?slug=" + enc(slug));
  const d = (det && det.datos) || det || {};
  const n = Number(d.temporadas) || 1;
  const out = [];
  for (let t = 1; t <= Math.min(n, 30); t++) {
    const j = await api("series.php?slug=" + enc(slug) + "&t=" + t);
    const eps = (j && (j.episodios || (j.datos && j.datos.episodios))) || [];
    let pos = 0;
    for (const e of eps) {
      pos++;
      const num = Math.min(Math.max(Number(e.numero || e.episodio || pos) || pos, 1), 99999);
      out.push({
        season: t,
        number: num,
        ref: "s:" + slug + ":" + t + ":" + num,
        title: e.titulo || undefined
      });
      if (out.length >= 5000) return { episodes: out };
    }
  }
  return { episodes: out };
}

/* ---------- reproducción ---------- */

async function detalle(ref) {
  const p = String(ref || "").split(":");
  if (p[0] === "m" && p[1]) return api("movies.php?slug=" + enc(p[1]));
  if (p[0] === "s" && p[1]) {
    if (p[3]) return api("series.php?slug=" + enc(p[1]) + "&t=" + enc(p[2]) + "&e=" + enc(p[3]));
    return api("series.php?slug=" + enc(p[1]));
  }
  throw kino.error("not_found", "ref");
}

export async function prepare(ref) {
  await kino.sleep(0);
  const base = String(ref || "").split("#")[0];
  try { await detalle(base); } catch (e) {}
  return true;
}

// Revisa que una lista HLS abra de verdad (conexión, 404/5xx o respuesta que no es lista). Lo dudoso se deja pasar;
// los videos mp4 no se descargan para revisarlos.
async function abre(stream, ms) {
  const u = String(stream.url || "");
  const hls = esHls(u) || /mpegurl/i.test(String(stream.mime || ""));
  if (!hls) return { ok: true, why: "sin revisar (no es HLS)" };
  try {
    const r = await kino.fetch(u, { headers: Object.assign({}, stream.headers || {}), timeoutMs: ms });
    if (r.status === 404 || r.status === 410 || r.status >= 500) return { ok: false, why: "http " + r.status };
    if (!r.ok) return { ok: true, why: "http " + r.status + " (se deja pasar)" };
    const tx = String(await r.text()).slice(0, 300);
    if (tx.indexOf("#EXTM3U") < 0) return { ok: false, why: "no es una lista HLS" };
    return { ok: true, why: "abre" };
  } catch (e) {
    const m = String((e && (e.code || e.message)) || e);
    if (/timeout|timed/i.test(m)) return { ok: true, why: "tardó (se deja pasar)" };
    return { ok: false, why: "no conecta: " + m.slice(0, 40) };
  }
}

export async function resolve(ref) {
  await kino.sleep(0);
  const partes = String(ref || "").split("#");
  const base = partes[0];
  const pedido = partes.length > 1 && partes[1] !== "" && Number.isFinite(Number(partes[1])) ? Number(partes[1]) : -1; // -1 = ninguno elegido (el servidor 0 también se puede elegir)
  kino.log("resolve v" + VERSION_PLUGIN + " pedido=" + pedido + " ref=" + base);

  const det = await detalle(base);
  const d = (det && (det.datos || det)) || {};
  const lista = await decifrar(d.servidores);
  kino.log("servidores " + lista.length);
  if (!lista.length) {
    throw kino.error("unavailable", "sin servidores", {
      userMessage: t("No hay ningún servidor disponible para este título.", "There is no server available for this title.")
    });
  }

  const etiqueta = (s) => s.idioma ? s.nombre + " (" + s.idioma + ")" : s.nombre;

  const todas = [];
  for (let i = 0; i < lista.length; i++) {
    todas.push({ label: etiqueta(lista[i]), ref: base + "#" + i });
  }

  const rank = await cargarRank();
  const puntaje = (i) => prioridad(lista[i].nombre, lista[i].url) + (Number(rank[lista[i].nombre]) || 0);
  const indices = [];
  for (let i = 0; i < lista.length; i++) indices.push(i);
  indices.sort((a, b) => puntaje(b) - puntaje(a));

  const orden = [];
  if (pedido >= 0 && lista[pedido]) orden.push(pedido);
  for (const i of indices) {
    if (i === pedido) continue;
    if (orden.length >= 6) break;
    orden.push(i);
  }

  const inicio = Date.now();
  const fin = inicio + 19000;
  let muerto = false;
  let cambio = false;
  let ganador = null;
  let fuera = false;
  let cola = Promise.resolve();
  const turno = () => { let libera; const prev = cola; cola = new Promise((r) => { libera = r; }); return prev.then(() => libera); };
  const penaliza = (s, n) => { rank[s.nombre] = Math.max((Number(rank[s.nombre]) || 0) - n, -20); cambio = true; };

  // Un servidor: captura el video y comprueba que abre. Devuelve el video o null.
  const intentar = async (i) => {
    const s = lista[i];
    if (!s || !s.url) return null;
    kino.log("intento " + i + " " + s.nombre);
    let stream = null;
    if (esDirecto(s.url) || esHls(s.url)) {
      stream = { url: s.url, mime: mimeDe(s.url) };
    } else {
      try {
        // El navegador oculto de Kino solo abre UNA página a la vez: los servidores hacen fila (el mejor primero)
        // y la revisión del enlace se hace fuera de la fila, para que el siguiente ya arranque mientras tanto.
        const libera = await turno();
        let cap = null;
        try {
          if (ganador || fuera || muerto) { return null; }
          for (let k = 0; k < 8; k++) {
            try { cap = await capturar(s.url); break; }
            catch (e2) {
              const c2 = String((e2 && (e2.code || e2.message)) || "");
              if (c2.indexOf("busy") >= 0 && !ganador && !fuera && Date.now() < fin - 3000) { await kino.sleep(500); continue; }
              throw e2;
            }
          }
        } finally { libera(); }
        if (cap) {
          stream = { url: cap.url, mime: mimeDe(cap.url, cap.mime) };
          const h = limpiarHeaders(cap.headers);
          if (h) stream.headers = h;
        }
      } catch (e) {
        const cod = String((e && (e.code || e.message)) || "");
        kino.log("fallo " + i + ": " + cod.slice(0, 80));
        if (cod.indexOf("not_allowed") >= 0) muerto = true;
        if (cod.indexOf("busy") < 0) penaliza(s, /timeout/i.test(cod) ? 3 : 1); // un servidor que se queda esperando baja más; "ocupado" no es culpa suya
        return null;
      }
    }
    if (!stream) { penaliza(s, 1); return null; }
    const v = await abre(stream, Math.max(1200, Math.min(2500, fin - Date.now() - 500)));
    kino.log("revisión " + i + " " + s.nombre + ": " + v.why);
    if (!v.ok) { penaliza(s, 3); return { i, s, stream, malo: true }; }
    return { i, s, stream };
  };

  // Devuelve el primero que termine bien; null si todos fallan.
  const primero = (promesas) => new Promise((res) => {
    let n = promesas.length;
    if (!n) { res(null); return; }
    promesas.forEach((pr) => pr.then((v) => { if (v && !v.malo) res(v); }, () => {}).then(() => { if (--n === 0) res(null); }));
  });

  // CARRERA: todos los servidores se ponen en fila (el elegido o el mejor primero) y gana el primero que entrega
  // video, sin esperar a los demás.
  const rechazados = [];
  const espera = async (ms) => { let r = ms; while (r > 0 && !ganador && !fuera) { const x = Math.min(r, 1000); await kino.sleep(x); r -= x; } };
  const carrera = new Promise((res) => {
    let vivos = 0;
    let lanzados = 0;
    const terminar = () => { if (vivos === 0 && lanzados === orden.length) res(null); };
    orden.forEach((i, k) => {
      vivos++;
      lanzados++;
      (async () => {
        const demora = 0;
        if (demora) await espera(demora);
        if (ganador || fuera || muerto) return null;
        const r = await intentar(i);
        if (r && r.malo) rechazados.push(r);
        if (r && !r.malo && !ganador) { ganador = r; res(r); }
        return null;
      })().then(() => {}, () => {}).then(() => { vivos--; terminar(); });
    });
    (async () => {
      while (!ganador && Date.now() < fin) await kino.sleep(500);
      if (!ganador) { fuera = true; kino.log("se acabó el tiempo"); res(null); }
    })().then(() => {}, () => {});
  });
  await carrera;
  if (ganador) kino.log("ganó el servidor " + ganador.i + " a los " + (Date.now() - inicio) + " ms");

  if (ganador) {
    rank[ganador.s.nombre] = Math.min((Number(rank[ganador.s.nombre]) || 0) + 1, 20);
    cambio = true;
    const alt = todas.filter((a) => a.ref !== base + "#" + ganador.i).slice(0, MAX_ALT);
    if (alt.length) ganador.stream.alternatives = alt;
    kino.log("elegido " + ganador.i + " " + sinQuery(ganador.stream.url).slice(0, 150));
    await guardarRank(rank);
    return ganador.stream;
  }

  // Último recurso: si todos los enlaces fallaron la revisión, se entrega el primero igual (como antes).
  if (rechazados.length) {
    const r = rechazados[0];
    kino.log("ningún enlace pasó la revisión: entrego el de " + r.s.nombre);
    const alt = todas.filter((a) => a.ref !== base + "#" + r.i).slice(0, MAX_ALT);
    if (alt.length) r.stream.alternatives = alt;
    if (cambio) await guardarRank(rank);
    return r.stream;
  }

  if (cambio) await guardarRank(rank);

  throw kino.error("unavailable", "sin captura", {
    userMessage: t("No se pudo abrir el video. Prueba otro servidor.", "The video would not open. Try another server.")
  });
}
