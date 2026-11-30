const BASE = "https://playlatam.site";
const LLAVE = "7hA4oMy1vmGSFJjbrAWx-xneFQEY_PAq";
const UA = "okhttp/4.12.0";
const RANGER = "Ranger/4.9.4-17294ac0";
const APP_VERSION = "7.34";
const VERSION_CODE = "186";
const MAX_FILAS = 20;
const MAX_ITEMS = 60;
const MAX_EPIS = 5000;
const VIDA_MS = 170 * 86400000;

let cred = null;

function en() { return String(kino.lang || "es-CO").toLowerCase().indexOf("en") === 0; }
function pick(p) { return en() ? p[1] : p[0]; }
function log() { try { kino.log(Array.prototype.slice.call(arguments).join(" ")); } catch (e) {} }

const MSG = {
  down: ["El servidor de EpicTV no responde ahora. Inténtalo más tarde.",
         "EpicTV is not answering right now. Try again later."],
  empty: ["Este título no tiene nada disponible.",
          "This title has nothing available."]
};

const GEN = {
  "accion": "accion", "acción": "accion", "aventura": "aventura",
  "animacion": "animacion", "animación": "animacion", "anime": "anime",
  "comedia": "comedia", "crimen": "crimen", "documental": "documental",
  "drama": "drama", "familiar": "infantil", "infantil": "infantil",
  "fantasia": "fantasia", "fantasía": "fantasia", "historia": "historia",
  "terror": "terror", "musica": "musica", "música": "musica",
  "misterio": "misterio", "romance": "romance", "suspenso": "suspenso",
  "thriller": "suspenso", "guerra": "guerra", "belico": "guerra",
  "bélico": "guerra", "western": "western"
};

function genres(list) {
  const out = [];
  if (!Array.isArray(list)) return out;
  for (let i = 0; i < list.length && out.length < 5; i++) {
    const g = GEN[String(list[i]).toLowerCase().trim()];
    if (g && out.indexOf(g) === -1) out.push(g);
  }
  return out;
}

function idOf(ref) {
  const s = String(ref || "");
  const i = s.indexOf(":");
  return i === -1 ? s : s.slice(i + 1);
}

function hex8() {
  const abc = "0123456789abcdef";
  let s = "";
  for (let i = 0; i < 8; i++) s += abc.charAt(Math.floor(Math.random() * 16));
  return s;
}

async function aparato() {
  let a = await kino.storage.get("ap");
  if (!a || String(a).length < 4) { a = hex8(); await kino.storage.set("ap", a); }
  return String(a);
}

function headers(ap, c) {
  const h = {
    "User-Agent": UA,
    "Accept": "application/json",
    "clientType": "android_mxl",
    "platformid": "android",
    "devicemodel": "android",
    "versionCode": VERSION_CODE,
    "rnVersion": "2.13.0",
    "lang": en() ? "en" : "es",
    "X-Llave": LLAVE,
    "X-Aparato": ap,
    "X-App-Version": APP_VERSION,
    "Referer": BASE + "/",
    "Origin": BASE
  };
  if (c) h["X-Cred"] = c;
  return h;
}

async function credGuardada() {
  const raw = await kino.storage.get("cred");
  if (!raw) return null;
  try {
    const c = JSON.parse(raw);
    if (c && c.c && Date.now() < Number(c.exp)) return c;
  } catch (e) {}
  return null;
}

async function registrar() {
  const ap = await aparato();
  const r = await kino.fetch(BASE + "/registrar", { headers: headers(ap), timeoutMs: 9000 });
  if (!r.ok) throw kino.error("unavailable", "registro " + r.status, { userMessage: pick(MSG.down) });
  const d = await r.json().catch(function () { return null; });
  const c = d && (d.credencial || d.cred);
  if (!c) throw kino.error("unavailable", "sin credencial", { userMessage: pick(MSG.down) });
  const dias = Number(d.dura_dias) || 180;
  const reg = { c: String(c), exp: Date.now() + Math.min(dias * 86400000, VIDA_MS) - 86400000 };
  await kino.storage.set("cred", JSON.stringify(reg));
  log("registrado");
  return reg;
}

async function asegurar() {
  if (cred && Date.now() < cred.exp) return cred;
  cred = await credGuardada();
  if (cred) return cred;
  cred = await registrar();
  return cred;
}

async function api(path) {
  const ap = await aparato();
  let c = await asegurar();
  let r = await kino.fetch(BASE + path, { headers: headers(ap, c.c), timeoutMs: 9000 });
  if (r.status === 401 || r.status === 403) {
    cred = await registrar();
    r = await kino.fetch(BASE + path, { headers: headers(ap, cred.c), timeoutMs: 9000 });
  }
  if (!r.ok) throw kino.error("unavailable", "http " + r.status, { userMessage: pick(MSG.down) });
  const d = await r.json().catch(function () { return null; });
  if (!d || d.ok === false) throw kino.error("not_found", (d && d.error) || "vacio");
  return d;
}

function toItem(x) {
  const serie = String(x.tipo || "") === "serie";
  const it = {
    id: x.id,
    ref: (serie ? "s:" : "m:") + x.id,
    title: String(x.nombre || "Sin título").slice(0, 200),
    kind: serie ? "series" : "movie"
  };
  if (x.cartel) it.poster = x.cartel;
  if (x.anio) it.year = String(x.anio);
  if (x.sinopsis) it.overview = String(x.sinopsis).slice(0, 600);
  const g = genres(x.generos);
  if (g.length) it.genres = g;
  if (typeof x.puntaje === "number") it.rating = x.puntaje;
  return it;
}

const SECCION = { peliculas: "peliculas", series: "series", anime: "anime", infantil: "infantil" };

export async function settingsStatus() {
  await null;
  try {
    const c = await asegurar();
    const ap = await aparato();
    const r = await kino.fetch(BASE + "/vod/inicio", { headers: headers(ap, c.c), timeoutMs: 8000 });
    return { estado: r.ok ? "conexión ok · credencial activa" : "el servidor responde " + r.status };
  } catch (e) {
    return { estado: "sin conexión: " + ((e && e.code) || "red") };
  }
}

export async function home() {
  await null;
  const d = await api("/vod/inicio");
  const filas = Array.isArray(d.filas) ? d.filas : [];
  const out = [];
  for (let i = 0; i < filas.length && out.length < MAX_FILAS; i++) {
    const f = filas[i] || {};
    const raw = Array.isArray(f.items) ? f.items : [];
    const items = [];
    for (let j = 0; j < raw.length && items.length < MAX_ITEMS; j++) {
      if (raw[j] && raw[j].id) items.push(toItem(raw[j]));
    }
    if (!items.length) continue;
    out.push({
      id: "f" + i,
      title: String(f.titulo || "Destacados").slice(0, 80),
      genre: SECCION[String(f.seccion || "")] || "peliculas",
      items: items
    });
  }
  if (!out.length) throw kino.error("not_found", "inicio vacio", { userMessage: pick(MSG.empty) });
  return out;
}

export async function search(arg) {
  await null;
  const q = String((arg && (arg.query || arg.q)) || arg || "").trim();
  if (!q) return [];
  const d = await api("/vod/buscar?q=" + encodeURIComponent(q));
  const raw = Array.isArray(d.items) ? d.items : [];
  const out = [];
  for (let i = 0; i < raw.length && out.length < 100; i++) {
    if (raw[i] && raw[i].id) out.push(toItem(raw[i]));
  }
  if (!out.length) throw kino.error("not_found", "sin resultados");
  return out;
}

export async function details(ref) {
  await null;
  const d = await api("/vod/titulo?id=" + encodeURIComponent(idOf(ref)));
  if (d.disponible === false) throw kino.error("not_found", "no disponible", { userMessage: pick(MSG.empty) });
  const it = toItem(d);
  if (d.fondo) it.backdrop = d.fondo;
  return it;
}

export async function episodes(ref) {
  await null;
  const id = idOf(ref);
  const d = await api("/vod/titulo?id=" + encodeURIComponent(id));
  const out = [];
  const temps = Array.isArray(d.temporadas) ? d.temporadas : [];
  for (let t = 0; t < temps.length; t++) {
    const sn = Number(temps[t].n) || t + 1;
    const caps = Array.isArray(temps[t].capitulos) ? temps[t].capitulos : [];
    for (let k = 0; k < caps.length && out.length < MAX_EPIS; k++) {
      const c = caps[k] || {};
      const n = Number(c.n);
      if (!n || !c.id) continue;
      out.push({ season: sn, number: n, ref: "e:" + c.id, title: String(c.nombre || ("Episodio " + n)).slice(0, 200) });
    }
    if (out.length >= MAX_EPIS) break;
  }
  if (!out.length && Array.isArray(d.capitulos)) {
    for (let k = 0; k < d.capitulos.length; k++) {
      const c = d.capitulos[k] || {};
      const n = Number(c.n);
      if (!n || !c.id) continue;
      out.push({ season: 1, number: n, ref: "e:" + c.id, title: String(c.nombre || ("Episodio " + n)).slice(0, 200) });
    }
  }
  if (!out.length) throw kino.error("not_found", "sin episodios", { userMessage: pick(MSG.empty) });
  return {
    series: { ref: "s:" + id, title: String(d.nombre || "Serie").slice(0, 200), poster: d.cartel || undefined },
    episodes: out
  };
}

function mimeOf(url, tipo) {
  const u = String(url || "").toLowerCase();
  if (u.indexOf(".m3u8") !== -1) return "application/vnd.apple.mpegurl";
  if (u.indexOf(".mp4") !== -1) return "video/mp4";
  if (u.indexOf(".mpd") !== -1) return "application/dash+xml";
  if (tipo === "ts" || u.indexOf(".ts") !== -1) return "video/mp2t";
  return "video/mp4";
}

export async function resolve(ref) {
  await null;
  const s = String(ref || "");
  if (s.indexOf("u:") === 0) {
    const u = s.slice(2);
    return { url: u, mime: mimeOf(u), headers: { "User-Agent": RANGER } };
  }
  if (s.indexOf("s:") === 0) {
    const d = await episodes(ref);
    const first = d.episodes[0];
    if (!first) throw kino.error("not_found", "serie sin episodios", { userMessage: pick(MSG.empty) });
    return resolve(first.ref);
  }
  const d = await api("/vod/play?id=" + encodeURIComponent(idOf(ref)));
  if (!d.url) throw kino.error("not_found", "sin enlace", { userMessage: pick(MSG.empty) });
  const out = { url: String(d.url), mime: mimeOf(d.url, d.tipo) };
  const cab = d.cabeceras && typeof d.cabeceras === "object" ? d.cabeceras : null;
  out.headers = cab && cab["User-Agent"] ? { "User-Agent": String(cab["User-Agent"]) } : { "User-Agent": RANGER };
  const alt = Array.isArray(d.alternativas) ? d.alternativas : [];
  if (alt.length) {
    out.alternatives = [];
    for (let i = 0; i < alt.length && out.alternatives.length < 8; i++) {
      const u = alt[i] && (alt[i].url || alt[i]);
      if (u) out.alternatives.push({ label: pick(["Alternativa " + (i + 1), "Mirror " + (i + 1)]), ref: "u:" + u });
    }
  }
  return out;
}