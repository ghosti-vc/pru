// PelisMAX - películas, series y anime en español (PelisGO, Reypelis, Pelis182 y OnlyPelis) en un solo plugin.
// Une el mismo título de varias fuentes, ordena los servidores con el Latino primero y saca el video de VOE,
// Fastream, StreamWish, Ok.ru y otros directamente (sin navegador) cuando se puede. No salta captchas.

const REF = "https://reypelis.net/";
const HOME_ROW = 20;
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

// Cabeceras con las que el reproductor pide el video: muchos servidores responden 403 si falta el origen o el navegador.
function playHeaders(pageUrl) {
  const m = /^(https?:\/\/[^\/?#]+)/i.exec(String(pageUrl || ""));
  const h = { Referer: pageUrl, "User-Agent": UA };
  if (m) h.Origin = m[1];
  return h;
}
const PAGE_VIEW = 40;
const MAX_RESULTS = 100;

// Textos que lee la persona: español por defecto, inglés si kino.lang es "en-US".
function tr(es, en) {
  return (typeof kino !== "undefined" && kino.lang === "en-US") ? en : es;
}

function decodeEntities(s) {
  return String(s || "")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .trim();
}

function stripTags(s) {
  return decodeEntities(String(s || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " "));
}

function attr(tag, name) {
  const a = new RegExp(name + "=([\"'])([^\"']*)\\1", "i").exec(tag);
  return a ? a[2] : "";
}

function hostOf(u) {
  const m = /^https?:\/\/([^\/?#]+)/i.exec(String(u || ""));
  return m ? m[1] : "";
}

function absUrl(u) {
  let x = String(u || "").trim();
  if (x.startsWith("//")) x = "https:" + x;
  return /^https:\/\//i.test(x) ? x : "";
}

// ---- Cachés -------------------------------------------------------------------------------------

const EMPTY = [];

function cget(map, k, ms) {
  const h = map.get(k);
  if (!h) return null;
  if (Date.now() - h.t > ms) { map.delete(k); return null; }
  return h.v;
}

function cput(map, k, v, max) {
  if (map.size > (max || 80)) map.delete(map.keys().next().value);
  map.set(k, { t: Date.now(), v });
  return v;
}

const PAGE_TTL = 120000;
const pageCache = new Map();   // url -> página analizada (y texto crudo)
const playCache = new Map();   // url de playlist ya verificada
const candCache = new Map();   // ref -> servidores
const resCache = new Map();    // ref -> stream resuelto
const epCache = new Map();     // ref -> lista de capítulos
const secCache = new Map();    // sección -> items

// -- Lectura de reproductores embebidos ---------------------------------------------------------
// Muchos reproductores esconden el video: dentro de un script "empaquetado" (eval(function(p,a,c,k,e,d)...)
// o en un texto en base64 (atob). Aquí se desarman, sin ejecutar nada, para buscar el .m3u8 / .mp4.

const MEDIA_RE = /["'`]((?:https?:)?\/\/[^"'`\s<>\\]+?\.(?:m3u8|mp4)(?:\?[^"'`\s<>\\]*)?)["'`]/i;
const MEDIA_G = new RegExp(MEDIA_RE.source, "gi");
const LOOSE_G = /((?:https?:)?\/\/[^\s"'`<>\\]+?\.(?:m3u8|mp4)(?:\?[^\s"'`<>\\]*)?)/gi;

// Videos de prueba que traen los reproductores y sus librerías (Big Buck Bunny y compañía).
// Nunca son el capítulo: se descartan para no mostrarlos por error.
const DEMO_MEDIA = /pinup_preroll|[_\/-]preroll[_.\/-]|agl00\d\.com|big[_-]?buck[_-]?bunny|\bbbb[_-]|sintel|elephants?[_-]?dream|tears[_-]?of[_-]?steel|gtv-videos-bucket|commondatastorage|test-?streams|bitdash|bitmovin|mux\.dev|zencdn|oceans\.mp4|flowplayer\.com|jwplatform|\/samples?\/|(?:googleapis|gstatic|jsdelivr|cdnjs|unpkg)\./i;
// Los enlaces de streamtape.com/e/... son la página del reproductor (no el video) y el sitio responde 403: se descartan.
const isDemo = (u) => DEMO_MEDIA.test(String(u || "")) || /streamtape\.[a-z]+\/e\//i.test(String(u || ""));

function normText(s) {
  return String(s || "").replace(/\\\//g, "/").replace(/\\u0026/gi, "&").replace(/&amp;/g, "&");
}

// Desarma un script empaquetado con el método clásico "p,a,c,k,e,d".
function unpackPacked(src) {
  const re = /\}\s*\(\s*(['"])((?:\\[\s\S]|(?!\1)[^\\])*)\1\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(['"])((?:\\[\s\S]|(?!\5)[^\\])*)\5\s*\.split\(\s*['"]\|['"]\s*\)/;
  const m = re.exec(src);
  if (!m) return null;
  const payload = m[2].replace(/\\(['"\\])/g, "$1").replace(/\\n/g, "\n");
  const radix = Number(m[3]);
  let count = Number(m[4]);
  if (!(radix >= 2 && radix <= 62) || !(count > 0 && count < 100000)) return null;
  const dict = m[6].split("|");
  const enc = (c) => (c < radix ? "" : enc(Math.floor(c / radix))) + ((c = c % radix) > 35 ? String.fromCharCode(c + 29) : c.toString(36));
  const map = {};
  while (count--) map[enc(count)] = dict[count] || enc(count);
  return payload.replace(/\b\w+\b/g, (w) => (map[w] != null ? map[w] : w));
}

function unpackAll(html) {
  const out = [];
  let i = 0;
  while (out.length < 4) {
    const k = html.indexOf("eval(function(p,a,c,k,e", i);
    if (k < 0) break;
    const u = unpackPacked(html.slice(k, k + 80000));
    if (u) out.push(u);
    i = k + 20;
  }
  return out;
}

function base64Texts(html) {
  const out = [];
  const re = /atob\(\s*["']([A-Za-z0-9+\/=_-]{16,})["']\s*\)/g;
  let m;
  while ((m = re.exec(html)) && out.length < 6) {
    try { out.push(atob(m[1].replace(/-/g, "+").replace(/_/g, "/"))); } catch (e) { /* no era base64 */ }
  }
  return out;
}

function findMediaN(t) {
  MEDIA_G.lastIndex = 0;
  let m;
  while ((m = MEDIA_G.exec(t))) {
    const u = absUrl(m[1]);
    if (u && !isDemo(u)) return u;
  }
  return "";
}

// Igual, pero sin exigir comillas: el texto que sale de un base64 suele ser el enlace "pelado".
function findMediaLooseN(t) {
  LOOSE_G.lastIndex = 0;
  let m;
  while ((m = LOOSE_G.exec(t))) {
    const u = absUrl(m[1]);
    if (u && !isDemo(u)) return u;
  }
  return "";
}

const SKIP_HOST = /(google|gstatic|facebook|doubleclick|googletagmanager|cloudflare|jsdelivr|cdnjs|jquery|bootstrap|fontawesome|histats|yandex)/i;

// Enlaces a otras páginas de reproductor que esta página abre o inserta (iframes y textos de script).
function linkOf(html, packed, b64) {
  const out = [];
  const add = (u, base) => {
    const a = absUrl(u);
    if (!a || a === base || out.indexOf(a) >= 0) return;
    if (SKIP_HOST.test(hostOf(a))) return;
    if (/\.(?:js|css|png|jpe?g|gif|svg|webp|ico|woff2?|ttf)(\?|$)/i.test(a)) return;
    out.push(a);
  };
  for (const raw of [html].concat(packed, b64)) {
    const t = normText(raw);
    const fr = /<iframe[^>]*src=["']([^"']+)["']/gi;
    let f;
    while ((f = fr.exec(t))) add(f[1]);
    const ur = /["'`]((?:https?:)?\/\/[^"'`\s<>\\]+)["'`]/g;
    let u;
    while ((u = ur.exec(t))) {
      if (/\/(?:e|embed|v|f|play|player|stream|d)\/[A-Za-z0-9_-]{6,}/i.test(u[1])) add(u[1]);
    }
  }
  // Lo que sale de un base64 suele ser el enlace "pelado", sin comillas.
  for (const raw of b64) {
    const bare = /(?:https?:)?\/\/[^\s"'`<>\\]+/g;
    let b;
    const t = normText(raw);
    while ((b = bare.exec(t))) add(b[0]);
  }
  return out.slice(0, 4);
}

// UNA sola pasada por página: desarmar, normalizar y buscar video o enlaces. El resultado se cachea.
function analyze(html) {
  const raw = String(html || "");
  const packed = unpackAll(raw);
  const b64 = base64Texts(raw);
  let media = findMediaN(normText(raw));
  for (let i = 0; i < packed.length && !media; i++) media = findMediaN(normText(packed[i]));
  for (let i = 0; i < b64.length && !media; i++) media = findMediaN(normText(b64[i]));
  if (!media) for (let i = 0; i < b64.length && !media; i++) media = findMediaLooseN(normText(b64[i]));
  return { media, links: media ? EMPTY : linkOf(raw, packed, b64), len: raw.length };
}

// ok.ru guarda el video en un bloque de datos de su página ("hlsManifestUrl" o la lista de calidades).
function okruMedia(html) {
  const t = String(html || "").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  const clean = (u) => String(u).replace(/\\+u0026/gi, "&").replace(/\\+\//g, "/");
  for (const key of ["hlsManifestUrl", "ondemandHls", "hlsMasterPlaylistUrl"]) {
    const m = new RegExp('\\\\*"' + key + '\\\\*"\\s*:\\s*\\\\*"(https?:[^"]*?)\\\\*"').exec(t);
    if (m) return clean(m[1]);
  }
  const order = ["ultra", "quad", "full", "hd", "sd", "low", "lowest", "mobile"];
  let best = "", bestRank = 99;
  const re = /\\*"name\\*"\s*:\s*\\*"([a-z]+)\\*"\s*,\s*\\*"url\\*"\s*:\s*\\*"(https?:[^"]*?)\\*"/g;
  let m;
  while ((m = re.exec(t))) { const i = order.indexOf(m[1]); const rk = i < 0 ? 50 : i; if (rk < bestRank) { bestRank = rk; best = clean(m[2]); } }
  return best;
}

// Página con caché: el segundo nivel y el reintento por página diminuta no vuelven a pedirla.
async function pageOf(url, referer) {
  const hit = cget(pageCache, url, PAGE_TTL);
  if (hit) return hit;
  const r = await kino.fetch(url, { headers: { Referer: referer || REF } });
  if (!r.ok) return { status: r.status, html: "", a: null };
  const html = await r.text();
  return cput(pageCache, url, { status: r.status, html, a: analyze(html) }, 60);
}

async function embedFromHtml(embedUrl, depth, referer) {
  const d = depth || 0;
  if (isHoster(embedUrl)) {
    try {
      const hm = await hosterMedia(embedUrl, referer);
      if (hm) return hm;
    } catch (e) { /* se sigue por el camino normal */ }
  }
  const page = await pageOf(embedUrl, referer);
  if (!page.a) return null;
  let { html, a } = page;
  let u = a.media;
  if (!u && /(^|\.)ok\.ru$/i.test(hostOf(embedUrl))) u = okruMedia(html);
  // Una página diminuta, sin video ni enlaces, suele ser una pantalla de comprobación del servidor:
  // con la cookie que acaba de dejar, el segundo intento trae la página real. Un solo reintento.
  if (!u && d >= 1 && html.length < 3000 && !/byse/i.test(hostOf(embedUrl)) && !a.links.length) {
    if (typeof kino.sleep === "function") await kino.sleep(700);
    const again = await kino.fetch(embedUrl, { headers: { Referer: referer || REF } });
    if (again.ok) {
      const h2 = await again.text();
      if (h2.length > html.length) {
        a = cput(pageCache, embedUrl, { status: 200, html: h2, a: analyze(h2) }, 60);
        html = h2;
        u = a.media;
      }
    }
  }
  if (u) return { url: u, mime: /\.m3u8/i.test(u) ? "application/x-mpegurl" : "video/mp4", headers: playHeaders(embedUrl) };
  if (d >= 2) return null;
  const links = a.links.filter((l) => !/byse/i.test(hostOf(l))).slice(0, d === 0 ? 3 : 2);
  for (const l of links) {
    try {
      const got = await embedFromHtml(l, d + 1, embedUrl);
      if (got) return got;
    } catch (e) { /* siguiente */ }
  }
  return null;
}

async function captureEmbed(embedUrl, ms, referer) {
  if (typeof kino === "undefined" || !kino.browser || typeof kino.browser.capture !== "function") return null;
  const page = await kino.browser.capture(embedUrl, { timeoutMs: ms, headers: { Referer: referer || REF } });
  const media = page && Array.isArray(page.media) ? page.media : [];
  const first = media.find((x) => x && typeof x.url === "string" && /^https?:\/\//.test(x.url) && !isDemo(x.url));
  if (!first) return null;
  const out = { url: first.url, mime: first.mime || first.mimeType || (/\.m3u8(\?|$)/i.test(first.url) ? "application/x-mpegurl" : "video/mp4") };
  if (first.headers && typeof first.headers === "object") out.headers = first.headers;
  return out;
}

// ---- Extractores directos por servidor (tomados de Kino Resolver) --------------------------------
// Para los servidores más comunes se saca el video leyendo la página (o la API del servidor), sin
// abrir el navegador. Si no logran nada, se sigue con el método de siempre.

const H_VOE = /voe\.sx|voe-unblock|voeunbl|voeun|edwardarriveoften|yodelswartlike|nathanfromsubject|reputationsheriff|fittingcentermondaysunday|tinycat-voe-fashion|scatch176duplicities|arianathankspecial|cloudwindow-route/i;
const H_WISH = /stream.?wish|strwish|embedwish|wishembed|awish|dwish|mwish|wishfast|sfastwish|flaswish|obeywish|cdnwish|asnwish|flastwish|jodwish|swhoi|swdyu|wishonly|playerwish|hlswish|iplayerhls|hlsflast|ghbrisk|cybervynx|streamhg|hlsflex|hglink|hgplaycdn|vibuxer|yuguaab/i;
const H_TAPE = /streamtape|strtape|strcloud|stape|tapewithadblock|streamadblock|watchadsontape|shavetape|strtpe/i;
const H_HIDE = /streamhide|playhide|guccihide|moviesm4u|louishide|ahvsh|movhide/i;
const H_LARE = /streamlare|slmaxed|slwatch|sltube|streamlure/i;
const H_VIMEOS = /\bvimeos\.(net|zip|to|sx|cc|xyz|lol|art|fun)\b/i;

const hx = (re, s, i) => { const m = re.exec(String(s || "")); return m ? m[i === undefined ? 1 : i] : ""; };
const rot13 = (s) => s.replace(/[a-zA-Z]/g, (c) => { const b = c <= "Z" ? 65 : 97; return String.fromCharCode(b + ((c.charCodeAt(0) - b + 13) % 26)); });
const b64 = (s) => { try { return atob(String(s).replace(/[^A-Za-z0-9+\/=_-]/g, "").replace(/-/g, "+").replace(/_/g, "/")); } catch (e) { return ""; } };

function voeDecode(html) {
  try {
    const raw = hx(/<script type="application\/json">(\[".*?"\])<\/script>/s, html);
    if (!raw) return null;
    let s = rot13(JSON.parse(raw)[0]);
    for (const j of ["@$", "^^", "~@", "%?", "*~", "!!", "#&"]) s = s.split(j).join("");
    const d1 = b64(s);
    let sh = "";
    for (let i = 0; i < d1.length; i++) sh += String.fromCharCode((d1.charCodeAt(i) - 3 + 256) % 256);
    return JSON.parse(b64(sh.split("").reverse().join("")));
  } catch (e) { return null; }
}

const fileOfPacked = (html) => {
  for (const t of unpackAll(html)) {
    const f = hx(/(?:file|"hls\d?")\s*:\s*"([^"]+\.(?:m3u8|mp4)[^"]*)"/i, t) || hx(/(?:file|"hls\d?")\s*:\s*"(https?:[^"]+)"/i, t) || hx(/sources\s*:\s*\[\s*\{\s*file\s*:\s*"([^"]+)"/i, t) || hx(/src\s*:\s*"(https?:[^"]+)"/i, t);
    if (f) return f;
  }
  return "";
};
const fixU = (u) => String(u || "").replace(/\\\//g, "/").replace(/&amp;/g, "&");
const okU = (u) => /^https?:\/\//i.test(u || "") && !isDemo(u);

// Devuelve { url, mime, headers } o null.
async function hosterMedia(url, refer) {
  const h = hostOf(url);
  const RF = refer || REF;
  const page = async (u, hdr) => {
    const p = await pageOf(u, (hdr && hdr.Referer) || RF);
    return p.a ? p.html : "";
  };
  const out = (u, referer, extra) => {
    u = fixU(u);
    if (!okU(u)) return null;
    const hd = referer ? playHeaders(referer) : undefined;
    const o = { url: u, mime: /\.m3u8/i.test(u) ? "application/x-mpegurl" : "video/mp4" };
    if (hd || extra) o.headers = Object.assign({}, hd || {}, extra || {});
    return o;
  };
  let html, u;

  if (H_VOE.test(h)) {
    const id = hx(/voe\.sx\/(?:e\/)?([A-Za-z0-9]+)/i, url);
    const first = id ? "https://voe.sx/e/" + id : url;
    html = await page(first, { Referer: RF });
    if (/permanentToken|Redirecting/.test(html)) {
      const r = hx(/window\.location\.href\s*=\s*'(https?:\/\/[^']+)'/, html);
      if (r) html = await page(r, { Referer: "https://voe.sx/" });
    }
    if (/File not found|no longer available|Error 404/i.test(html)) return null;
    const d = voeDecode(html);
    if (d) { u = d.source || d.direct_access_url; if (u) return out(u, "https://voe.sx/"); }
    u = hx(/(?:mp4|hls)'\s*:\s*'([^']+)'/, html);
    if (u && u.startsWith("aHR0")) u = b64(u);
    if (!u) { try { const v = hx(/let\s+[0-9a-f]+\s*=\s*'(.*?)'/i, html); const j = JSON.parse(b64(v).split("").reverse().join("")); u = j.file; } catch (e) { /* nada */ } }
    return u ? out(u, "https://voe.sx/") : null;
  }

  if (H_VIMEOS.test(h)) {
    const ref = "https://" + h + "/";
    html = await page(url, { Referer: ref });
    if (/File not found|deleted|no longer available/i.test(html)) return null;
    for (const t of unpackAll(html)) {
      u = hx(/file\s*:\s*["']([^"']+\.m3u8[^"']*)/i, t) || hx(/(https?:\/\/[^"']+\.m3u8[^"']*)/i, t) || hx(/file\s*:\s*["'](https?:[^"']+)["']/i, t);
      if (u) return out(u, ref);
    }
    return null;
  }

  if (H_TAPE.test(h)) {
    const tok = async (p) => {
      const t = await page(p, { Referer: p });
      if (/Video not found/i.test(t)) return null;
      return hx(/getElementById\('\w+link'\)\.innerHTML\s*=\s*"[^"]+"\s*.*?\('[^']*?\/([^']+)'\)/s, t);
    };
    const norm = url.replace("/v/", "/e/").replace(/\/e\/e\//, "/e/");
    let t = await tok(norm);
    if (!t) t = await tok(norm.replace("/e/", "/v/"));
    return t ? out("https://streamtape.com/" + t + "&stream=1", norm) : null;
  }

  if (H_LARE.test(h)) {
    const id = hx(/\/[ev]\/(\w+)/, url);
    if (!id) return null;
    const r = await kino.fetch("https://streamlare.com/api/video/stream/get", { method: "POST", body: { form: { id } } });
    let j = null;
    try { j = JSON.parse(await r.text()); } catch (e) { /* nada */ }
    u = j && j.result && j.result.file;
    return u ? out(u, url) : null;
  }

  if (/(^|\.)ok\.ru$|okru\.link|odnoklassniki/i.test(h)) {
    if (/okru\.link\/v2/.test(url)) {
      const v = hx(/t=([\w.]+)/, url);
      const r = await kino.fetch("https://apizz.okru.link/decoding", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: url }, body: { form: { video: v } } });
      const d = await r.text();
      u = hx(/"url":"(.*?)"/, d);
      return u ? out(u) : null;
    }
    if (/okru\.link/.test(url)) {
      const d = await page("https://okru.link/details.php?v=" + hx(/t=(\w+)/, url), { Referer: REF });
      u = hx(/"file":"(.*?)"/, d);
      return u ? out(u) : null;
    }
    html = await page(url, { Referer: "https://ok.ru/" });
    u = okruMedia(html);
    return u ? out(u, "https://ok.ru/") : null;
  }

  if (H_WISH.test(h) || H_HIDE.test(h) || /streamvid|vidstreamz|fastream|supervideo|vidmoly|mp4upload|uqload|vidoza|videzz|lulu(?:stream|vdo)/i.test(h)) {
    let ref = RF, extra;
    let p = url;
    if (/uqload/i.test(h)) { ref = "https://uqload.com/"; }
    if (/supervideo/i.test(h)) { ref = "https://supervideo.cc/"; if (!/\/e\//.test(p)) p = p.replace("supervideo.cc/", "supervideo.cc/e/"); }
    if (/mp4upload/i.test(h) && !/embed-/.test(p)) p = p.replace(/mp4upload\.com\//, "mp4upload.com/embed-") + (/\.html/.test(p) ? "" : ".html");
    const hdr = { Referer: ref };
    if (/uqload/i.test(h)) hdr.Origin = ref;
    if (/vidmoly/i.test(h)) {
      p = p.replace("/embed-", "/").replace(/\/[dwv]\//, "/");
      if (!/\.html/.test(p)) p += ".html";
      hdr.cookie = "cf_turnstile_demo_pass_" + p.replace(/^https?:\/\/[^\/]+\//, "").replace(".html", "") + "=1";
      hdr.Referer = RF;
    }
    html = await page(p, hdr);
    if (!html || /File (?:was )?(?:not found|deleted)|no longer available|Video not found|>Security Check</i.test(html)) return null;
    u = "";
    if (/vidoza|videzz|lulu(?:stream|vdo)/i.test(h)) {
      const s = hx(/sourcesCode\s*:\s*(\[\{.*?\}\])/s, html).replace(/(\w+):/g, '"$1":');
      try { const arr = JSON.parse(s); u = (arr[arr.length - 1] || {}).src || (arr[arr.length - 1] || {}).file; } catch (e) { /* nada */ }
    }
    if (!u) u = fileOfPacked(html);
    if (!u) u = hx(/sources\s*:\s*\[\s*\{\s*file\s*:\s*["']([^"']+)["']/, html) || hx(/sources\s*:\s*\[\s*["'](https?:[^"']+)["']/, html);
    if (!u && /mp4upload/i.test(h)) u = hx(/"(https[^"]+\.mp4)"/, html) || hx(/"file":"([^"]+)/, html) || hx(/src:"([^"]+)/, html);
    if (!u) return null;
    if (/uqload|supervideo/i.test(h)) extra = { Origin: ref.replace(/\/$/, "") };
    return out(u, /mp4upload/i.test(h) ? p : ref === RF ? p : ref, extra);
  }
  return null;
}

const HOSTER_RE = new RegExp([H_VOE, H_WISH, H_TAPE, H_HIDE, H_LARE, H_VIMEOS].map((r) => r.source).join("|") + "|(?:^|\\.)ok\\.ru$|okru\\.link|streamvid|vidstreamz|fastream|supervideo|vidmoly|mp4upload|uqload|vidoza|videzz|lulu(?:stream|vdo)", "i");
const isHoster = (u) => HOSTER_RE.test(hostOf(u));

// ---- Lectura de los sitios ----------------------------------------------------------------------

async function getText(url, headers) {
  let r;
  try {
    r = await kino.fetch(url, headers ? { headers } : undefined);
  } catch (e) {
    throw kino.error("unavailable", "fetch falló", {
      userMessage: tr("No se pudo abrir el sitio. Prueba de nuevo en un momento.", "Could not open the site. Try again in a moment."),
    });
  }
  if (!r.ok) {
    const um = { userMessage: tr("El sitio respondió con el error " + r.status + ".", "The site answered with error " + r.status + ".") };
    if (r.status === 404) throw kino.error("not_found", "el sitio respondió 404", um);
    if (r.status === 429) throw kino.error("rate_limited", "el sitio respondió 429", um);
    throw kino.error("unavailable", "el sitio respondió " + r.status, um);
  }
  return r.text();
}

async function getJson(url, referer) {
  const t = await getText(url, { Accept: "application/json, text/plain, */*", Referer: referer || REF });
  try { return JSON.parse(t); } catch (e) {
    throw kino.error("unavailable", "respuesta no válida", { userMessage: tr("El sitio respondió algo inesperado.", "The site answered something unexpected.") });
  }
}

const enc = encodeURIComponent;
const dec = (s) => { try { return decodeURIComponent(s); } catch (e) { return String(s || ""); } };

function mkItem(src, kind, key, title, poster, year) {
  const t = stripTags(title);
  if (!t) return null;
  return {
    id: src + "-" + String(key).replace(/[^A-Za-z0-9_-]+/g, "-").slice(0, 80),
    ref: src + "|" + (kind === "movie" ? "m" : kind === "anime" ? "a" : "s") + "|" + key,
    title: t.slice(0, 200),
    kind: kind === "movie" ? "movie" : "series",
    genres: [kind === "movie" ? "peliculas" : "series"],
    poster: poster || undefined,
    year: /^\d{4}$/.test(String(year || "")) ? Number(year) : undefined,
  };
}

// ====================================================================================================
//  FUENTES: PelisGO (pg), Reypelis (ry), Pelis182 (pe), OnlyPelis (op)
// ====================================================================================================
const PG = "https://pelisgo.online";
const RY = "https://reypelis.net";
const PE = "https://pelis182.net";
const OP = "https://onlypelis.com";

const A = (base, u) => { u = decodeEntities(u); return u.startsWith("//") ? "https:" + u : u.charAt(0) === "/" ? base + u : u; };
const LANG_NAME = ["Latino", "Castellano", "Subtitulado"];
function langRank(s) {
  s = String(s || "").toLowerCase();
  if (/latino|lat\b/.test(s)) return 0;
  if (/castellano|espa[nñ]ol|cast\b|espa/.test(s)) return 1;
  return 2;
}
const jsonStr = (s) => { try { return JSON.parse('"' + s + '"'); } catch (e) { return String(s || ""); } };
const posterUrl = (p) => { p = String(p || ""); return p.startsWith("//") ? "https:" + p : /^https?:\/\//i.test(p) ? p : undefined; };

// Prueba varias direcciones y devuelve la primera lista con resultados.
async function firstCards(urls, parse, referer) {
  let lastErr = null;
  for (const u of urls) {
    try {
      const cards = parse(await getText(u, { Referer: referer || u }));
      if (cards.length) return cards;
    } catch (e) { lastErr = e; }
  }
  if (lastErr) throw lastErr;
  return [];
}

// ---- Reypelis --------------------------------------------------------------------------------------
function ryCards(h) {
  const out = [];
  const re = /<article class="post[^"]*"[^>]*>([\s\S]*?)<\/article>/g;
  let m;
  while ((m = re.exec(h))) {
    const b = m[1];
    const href = /href="https?:\/\/reypelis\.net\/(pelicula|serie)\/([^\/"?#]+)\/?"/.exec(b);
    if (!href) continue;
    const title = stripTags((/<h2 class="entry-title">([\s\S]*?)<\/h2>/.exec(b) || [])[1]);
    const img = /<img[^>]+src="([^"]+)"/.exec(b);
    const yr = /class="year">\s*(\d{4})/.exec(b);
    const it = mkItem("ry", href[1] === "pelicula" ? "movie" : "series", enc(href[2]), title, img ? posterUrl(decodeEntities(img[1])) : undefined, yr && yr[1]);
    if (it) out.push(it);
  }
  return out;
}
async function ryPage(kind, n) {
  const base = kind === "movie" ? "/pelicula/" : "/serie/";
  const alt = kind === "movie" ? "/cartelera-peliculas/" : "/cartelera-series/";
  const urls = n === 1 ? [RY + base, RY + alt] : [RY + base + "page/" + n + "/", RY + alt + "page/" + n + "/", RY + alt + "?paged=" + n];
  const items = await firstCards(urls, ryCards, RY + "/");
  return { items, hasNext: items.length >= 12 };
}
async function rySearch(q) { return ryCards(await getText(RY + "/?s=" + enc(q), { Referer: RY + "/" })); }

function ryEpList(h, season) {
  const out = [];
  const re = /<li>\s*<article class="post[^"]*episodes[\s\S]*?<\/article>/g;
  let m;
  while ((m = re.exec(h))) {
    const b = m[0];
    const href = /href="https?:\/\/reypelis\.net\/capitulo\/([^\/"?#]+)\/?"/.exec(b);
    if (!href) continue;
    const ne = /num-epi">\s*(\d+)x(\d+)/.exec(b);
    const s = ne ? Number(ne[1]) : season;
    const n = ne ? Number(ne[2]) : out.length + 1;
    const img = /<img[^>]+src="([^"]+)"/.exec(b);
    out.push({ season: s, number: n, ref: "ry|e|" + enc(href[1]), title: stripTags((/<h2 class="entry-title">([\s\S]*?)<\/h2>/.exec(b) || [])[1]) || tr("Episodio ", "Episode ") + n, poster: img ? posterUrl(decodeEntities(img[1])) : undefined });
  }
  return out;
}
async function ryEpisodes(slug) {
  const url = RY + "/serie/" + slug + "/";
  const h = await getText(url, { Referer: RY + "/" });
  const title = stripTags((/<h1 class="entry-title">([\s\S]*?)<\/h1>/.exec(h) || [])[1]) || slug.replace(/-/g, " ");
  const postId = (/data-post="(\d+)"/.exec(h) || /postid-(\d+)/.exec(h) || [])[1];
  const seasons = [];
  h.replace(/data-season="(\d+)"/g, (_, s) => { if (seasons.indexOf(Number(s)) < 0) seasons.push(Number(s)); return ""; });
  if (!seasons.length) seasons.push(1);
  let eps = ryEpList(h, 1);
  const first = eps.length ? eps[0].season : 1;
  const others = seasons.filter((s) => s !== first).slice(0, 12);
  const got = await Promise.allSettled(others.map(async (s) => {
    let l = [];
    if (postId) {
      try {
        const r = await kino.fetch(RY + "/wp-admin/admin-ajax.php", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Requested-With": "XMLHttpRequest", Referer: url }, body: { form: { action: "action_select_season", season: String(s), post: String(postId) } } });
        if (r.ok) l = ryEpList(await r.text(), s);
      } catch (e) { /* sin ajax */ }
    }
    if (!l.length) {
      try { l = ryEpList(await getText(RY + "/capitulo/" + slug + "-temporada-" + s + "-capitulo-1/", { Referer: url }), s); } catch (e) { /* sin esa temporada */ }
    }
    l.forEach((e) => { e.season = s; });
    return l;
  }));
  got.forEach((g) => { if (g.status === "fulfilled") eps = eps.concat(g.value); });
  return { series: { title }, episodes: eps };
}
async function ryCandidates(spec) {
  const p = spec.split("|");
  const page = RY + (p[0] === "m" ? "/pelicula/" : "/capitulo/") + dec(p[1]) + "/";
  const h = await getText(page, { Referer: RY + "/" });
  const tabs = {};
  h.replace(/href="#options-(\d+)"[^>]*>([\s\S]*?)<\/a>/g, (_, i, t) => { tabs[i] = stripTags(t); return ""; });
  const cands = [];
  const re = /<div id="options-(\d+)"[\s\S]*?<iframe[^>]*?(?:data-src|src)="([^"]+)"/g;
  let m;
  while ((m = re.exec(h))) {
    const lang = langRank(tabs[m[1]]);
    cands.push({ url: A(RY, m[2]), lang, label: "Reypelis · " + LANG_NAME[lang], referer: page });
  }
  return cands;
}

// ---- Pelis182 --------------------------------------------------------------------------------------
const SEASON_TAIL = /\s*[-–—:]?\s*temporada\s*\d+\s*$/i;
function peCards(h) {
  const out = [];
  const re = /<article class="p182-card"[^>]*>([\s\S]*?)<\/article>/g;
  let m;
  while ((m = re.exec(h))) {
    const b = m[1];
    const href = /href="https?:\/\/pelis182\.net\/([^\/"?#]+)\/?"/.exec(b);
    if (!href) continue;
    const slug = href[1];
    const isSeason = /-temporada-\d+$/.test(slug);
    const t = stripTags((/<h3[^>]*>([\s\S]*?)<\/h3>/.exec(b) || [])[1]).replace(SEASON_TAIL, "");
    const img = /<img[^>]+src="([^"]+)"/.exec(b);
    const yr = /<span>\s*(\d{4})\s*<\/span>/.exec(b);
    const it = mkItem("pe", isSeason ? "series" : "movie", enc(slug), t, img ? posterUrl(decodeEntities(img[1])) : undefined, yr && yr[1]);
    if (it) out.push(it);
  }
  return out;
}
async function pePage(kind, n) {
  let urls;
  if (kind === "anime") urls = [PE + "/category/anime/" + (n > 1 ? "page/" + n + "/" : "")];
  else if (kind === "series") urls = [PE + "/category/series/" + (n > 1 ? "page/" + n + "/" : "")];
  else urls = n === 1 ? [PE + "/catalogo/"] : [PE + "/catalogo/page/" + n + "/", PE + "/catalogo/?paged=" + n, PE + "/catalogo/?pagina=" + n];
  let items = await firstCards(urls, peCards, PE + "/");
  if (kind === "movie") items = items.filter((x) => x.kind === "movie");
  return { items, hasNext: items.length >= 8 };
}
async function peSearch(q) { return peCards(await getText(PE + "/?s=" + enc(q), { Referer: PE + "/" })); }

function peButtons(h) {
  const out = [];
  const re = /<button[^>]*class="server-button[^"]*"[^>]*data-iframe="([^"]*)"[^>]*>([^<]*)<\/button>/g;
  let m;
  while ((m = re.exec(h))) {
    const src = /src=["']([^"']+)/i.exec(decodeEntities(m[1]));
    if (src) out.push({ url: src[1], label: m[2].trim() });
  }
  return out;
}
async function peEpisodes(slug) {
  const base = slug.replace(/-temporada-\d+$/, "");
  const res = [];
  const one = async (s) => {
    const sl = base + "-temporada-" + s;
    const h = await getText(PE + "/" + sl + "/", { Referer: PE + "/" });
    const btns = peButtons(h);
    const title = stripTags((/<h1 class="watch-title">([\s\S]*?)<\/h1>/.exec(h) || [])[1]).replace(SEASON_TAIL, "");
    return { s, sl, btns, title };
  };
  let seasons = [];
  const r1 = await Promise.allSettled([1, 2, 3, 4, 5, 6].map(one));
  r1.forEach((r) => { if (r.status === "fulfilled" && r.value.btns.length) seasons.push(r.value); });
  if (seasons.length >= 6) {
    const r2 = await Promise.allSettled([7, 8, 9, 10, 11, 12].map(one));
    r2.forEach((r) => { if (r.status === "fulfilled" && r.value.btns.length) seasons.push(r.value); });
  }
  seasons.sort((a, b) => a.s - b.s);
  const eps = [];
  seasons.forEach((se) => se.btns.forEach((b, i) => {
    const mm = /x\s*(\d+)/i.exec(b.label);
    const n = mm ? Number(mm[1]) : i + 1;
    eps.push({ season: se.s, number: n, ref: "pe|e|" + enc(se.sl) + "|" + i, title: tr("Episodio ", "Episode ") + n });
  }));
  return { series: { title: (seasons[0] && seasons[0].title) || base.replace(/-/g, " ") }, episodes: eps };
}
async function peCandidates(spec) {
  const p = spec.split("|");
  const page = PE + "/" + dec(p[1]) + "/";
  const h = await getText(page, { Referer: PE + "/" });
  let url = "";
  if (p[0] === "e") { const b = peButtons(h)[Number(p[2]) || 0]; url = b ? b.url : ""; }
  else {
    const f = /<iframe[^>]+src=["']([^"']+)/i.exec(h);
    url = f ? f[1] : "";
  }
  if (!url) return [];
  return [{ url: A(PE, url), lang: 0, label: "Pelis182", referer: PE + "/", page }];
}

// ---- OnlyPelis -------------------------------------------------------------------------------------
function opCards(h) {
  const out = [];
  const re = /<article class="dpm-card[^"]*"[^>]*>([\s\S]*?)<\/article>/g;
  let m;
  while ((m = re.exec(h))) {
    const b = m[1];
    const href = /href="https?:\/\/onlypelis\.com\/(pelicula|serie|series)\/([^\/"?#]+)\/?"/.exec(b);
    if (!href) continue;
    const t = stripTags((/<h3[^>]*>([\s\S]*?)<\/h3>/.exec(b) || [])[1]).replace(/\s*\(\d{4}\)\s*$/, "");
    const img = /<img[^>]+src="([^"]+)"/.exec(b);
    const yr = /<span>\s*(\d{4})\s*<\/span>/.exec(b);
    const it = mkItem("op", href[1] === "pelicula" ? "movie" : "series", enc(href[2]), t, img ? posterUrl(decodeEntities(img[1])) : undefined, yr && yr[1]);
    if (it && it.kind === "movie") out.push(it);
  }
  return out;
}
async function opPage(n, path) {
  const base = path || "/pelicula/";
  const items = await firstCards([OP + base + (n > 1 ? "page/" + n + "/" : "")], opCards, OP + "/");
  return { items, hasNext: items.length >= 12 };
}
async function opSearch(q) { return opCards(await getText(OP + "/?s=" + enc(q), { Referer: OP + "/" })); }
async function opCandidates(spec) {
  const p = spec.split("|");
  const page = OP + "/pelicula/" + dec(p[1]) + "/";
  const h = await getText(page, { Referer: OP + "/" });
  const opts = [];
  const re = /<li[^>]*class=['"]dooplay_player_option['"][^>]*data-type=['"](\w+)['"][^>]*data-post=['"](\d+)['"][^>]*data-nume=['"](\w+)['"][^>]*>([\s\S]*?)<\/li>/g;
  let m;
  while ((m = re.exec(h))) opts.push({ type: m[1], post: m[2], nume: m[3], title: stripTags(m[4]) });
  const cands = [];
  const jobs = opts.slice(0, 6).map(async (o) => {
    let embed = "";
    try {
      const r = await kino.fetch(OP + "/wp-admin/admin-ajax.php", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Requested-With": "XMLHttpRequest", Referer: page }, body: { form: { action: "doo_player_ajax", post: o.post, nume: o.nume, type: o.type } } });
      if (r.ok) embed = embedOf(await r.text());
    } catch (e) { /* sin ajax */ }
    if (!embed) {
      try { embed = embedOf(await getText(OP + "/wp-json/dooplayer/v2/" + o.post + "/" + o.type + "/" + o.nume, { Referer: page })); } catch (e) { /* sin REST */ }
    }
    if (!embed) return null;
    const lang = langRank(o.title);
    return { url: embed, lang: /ver/i.test(o.title) && lang === 2 ? 0 : lang, label: "OnlyPelis" + (o.title ? " · " + o.title : ""), referer: page };
  });
  (await Promise.allSettled(jobs)).forEach((r) => { if (r.status === "fulfilled" && r.value) cands.push(r.value); });
  return cands;
}
// La respuesta de DooPlay es JSON {embed_url, type}; embed_url puede ser un <iframe ...>.
function embedOf(t) {
  let u = "";
  try { const j = JSON.parse(t); u = String((j && (j.embed_url || j.url)) || ""); } catch (e) { u = String(t || ""); }
  const f = /<iframe[^>]+src=["']([^"']+)/i.exec(u);
  if (f) u = f[1];
  u = u.replace(/\\\//g, "/");
  return /^(https?:)?\/\//i.test(u) ? A(OP, u) : "";
}

// ---- PelisGO ---------------------------------------------------------------------------------------
// El sitio (Next.js) guarda sus datos en "self.__next_f.push([1,\"...\"])": se juntan y se desescapan.
function rscText(h) {
  let t = "";
  const re = /self\.__next_f\.push\(\[1,"((?:[^"\\]|\\[\s\S])*)"\]\)/g;
  let m;
  while ((m = re.exec(h))) t += jsonStr(m[1]);
  return t;
}
const PG_LANG = { cmm5jys20000d12uxchnk1lg7: 0, cmm5jys2d000e12ux0nymuwh4: 1 };
function pgCards(h) {
  const t = rscText(h);
  const out = [];
  const seen = new Set();
  const re = /\{"id":"([a-z0-9]+)","title":"((?:[^"\\]|\\.)*)","slug":"([^"]+)","poster":(?:"([^"]*)"|null),"year":(\d+|null)[^{}]*?"type":"(movie|serie)"/g;
  let m;
  while ((m = re.exec(t))) {
    if (seen.has(m[1])) continue;
    seen.add(m[1]);
    const isMovie = m[6] === "movie";
    const it = mkItem("pg", isMovie ? "movie" : "series", enc(m[3]) + (isMovie ? "|" + m[1] : ""), jsonStr(m[2]), m[4] || undefined, m[5] === "null" ? "" : m[5]);
    if (it) out.push(it);
  }
  return out;
}
async function pgPage(kind, n) {
  const items = pgCards(await getText(PG + (kind === "movie" ? "/movies" : "/series") + (n > 1 ? "?page=" + n : ""), { Referer: PG + "/" }));
  return { items, hasNext: items.length >= 20 };
}
async function pgSearch(q) {
  const want = normTitle(q);
  try {
    const r = await kino.fetch(PG + "/api/search?q=" + enc(q) + "&limit=24", { headers: pgHeaders(), timeoutMs: 6000 });
    if (r.ok) {
      const j = JSON.parse(await r.text());
      const res = j && Array.isArray(j.results) ? j.results : [];
      const apiOut = [];
      for (const x of res) {
        if (!x || !x.id || !x.slug) continue;
        const isMovie = !(x.type === "serie" || x.type === "series" || x.type === "tv");
        const it = mkItem("pg", isMovie ? "movie" : "series", enc(x.slug) + (isMovie ? "|" + x.id : ""), x.title, x.poster, x.year);
        if (it) apiOut.push(it);
      }
      if (apiOut.length) return apiOut;
    }
  } catch (e) { /* se cae a la búsqueda por HTML */ }
  const urls = [PG + "/search?q=" + enc(q), PG + "/movies?search=" + enc(q), PG + "/series?search=" + enc(q)];
  const res = await Promise.allSettled(urls.map(async (u) => pgCards(await getText(u, { Referer: PG + "/" }))));
  const out = [];
  const seen = new Set();
  res.forEach((r) => {
    if (r.status !== "fulfilled") return;
    for (const it of r.value) if (!seen.has(it.id) && normTitle(it.title).indexOf(want) >= 0) { seen.add(it.id); out.push(it); }
  });
  return out;
}
// Busca una lista JSON ("seasons":[...]) dentro del texto del sitio.
function jsonArrayAfter(t, key) {
  const i = t.indexOf(key);
  if (i < 0) return null;
  const s = t.indexOf("[", i);
  if (s < 0) return null;
  let depth = 0, inStr = false;
  for (let k = s; k < t.length; k++) {
    const c = t.charAt(k);
    if (inStr) { if (c === "\\") k++; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === "[") depth++;
    else if (c === "]") { depth--; if (depth === 0) { try { return JSON.parse(t.slice(s, k + 1)); } catch (e) { return null; } } }
  }
  return null;
}
async function pgEpisodes(slug) {
  const h = await getText(PG + "/series/" + slug + "/temporada/1/episodio/1", { Referer: PG + "/" });
  const t = rscText(h);
  const title = jsonStr((/"serieTitle":"((?:[^"\\]|\\.)*)"/.exec(t) || [])[1] || "") || slug.replace(/-/g, " ");
  const seasons = jsonArrayAfter(t, '"seasons":');
  const eps = [];
  if (seasons) {
    for (const s of seasons) for (const e of (s.episodes || [])) {
      eps.push({ season: Number(s.number) || 1, number: Number(e.number) || eps.length + 1, ref: "pg|e|" + enc(slug) + "|" + (Number(s.number) || 1) + "|" + (Number(e.number) || 1), title: stripTags(e.title) || tr("Episodio ", "Episode ") + e.number, poster: e.poster || undefined });
    }
  }
  if (!eps.length) {
    const re = new RegExp("/series/" + slug.replace(/[^\w-]/g, "") + "/temporada/(\\d+)/episodio/(\\d+)", "g");
    const seen = new Set();
    let m;
    while ((m = re.exec(h))) { const k = m[1] + "x" + m[2]; if (seen.has(k)) continue; seen.add(k); eps.push({ season: Number(m[1]), number: Number(m[2]), ref: "pg|e|" + enc(slug) + "|" + m[1] + "|" + m[2], title: tr("Episodio ", "Episode ") + m[2] }); }
  }
  return { series: { title }, episodes: eps };
}
// Saca los enlaces {url, languageId, isBroken...} de los datos del sitio.
function pgLinks(t, ownId) {
  const out = [];
  const re = /\{"id":"[a-z0-9]+","name":[^{}]*?"url":"(https?:[^"]+)"[^{}]*?\}/g;
  let m;
  while ((m = re.exec(t))) {
    const o = m[0];
    if (/"isBroken":true/.test(o)) continue;
    const ep = /"episodeId":(?:null|"(\w+)")/.exec(o);
    if (ownId && ep && ep[1] && ep[1] !== ownId) continue;
    const lg = /"languageId":"(\w+)"/.exec(o);
    const lang = lg && PG_LANG[lg[1]] !== undefined ? PG_LANG[lg[1]] : 2;
    out.push({ url: jsonStr(m[1]), lang, label: "PelisGO · " + LANG_NAME[lang], referer: PG + "/" });
  }
  return out;
}
function walkLinks(o, out, lang) {
  if (!o || typeof o !== "object") return;
  if (Array.isArray(o)) { o.forEach((x) => walkLinks(x, out, lang)); return; }
  let l = lang;
  const lg = o.languageId || (o.language && (typeof o.language === "string" ? o.language : o.language.id || o.language.name)) || o.lang;
  if (lg) l = PG_LANG[lg] !== undefined ? PG_LANG[lg] : langRank(lg);
  const u = o.url || o.embedUrl || o.embed_url || o.link;
  if (typeof u === "string" && /^https?:\/\//i.test(u) && !/\.(jpe?g|png|webp|gif)(\?|$)/i.test(u) && !o.isBroken) out.push({ url: u, lang: l === undefined ? 0 : l, label: "PelisGO · " + LANG_NAME[l === undefined ? 0 : l], referer: PG + "/" });
  Object.keys(o).forEach((k) => { if (o[k] && typeof o[k] === "object") walkLinks(o[k], out, l); });
}
// Cabeceras de la app web de PelisGO (copiadas del plugin que sí reproduce).
function pgHeaders(referer) {
  return { Origin: PG, Accept: "*/*", "Accept-Language": "es-ES,es;q=0.9", "Sec-Fetch-Dest": "empty", "Sec-Fetch-Mode": "cors", "Sec-Fetch-Site": "same-origin", "X-Requested-With": "XMLHttpRequest", Referer: referer || PG + "/", "User-Agent": UA };
}
let pgTok = { token: null, exp: 0 };
async function pgToken() {
  const now = Date.now();
  if (pgTok.token && now < pgTok.exp) return pgTok.token;
  try {
    const r = await kino.fetch(PG + "/api/session/sync", { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, pgHeaders()), timeoutMs: 7000 });
    const txt = await r.text();
    if (!r.ok) return null;
    const j = JSON.parse(txt);
    const tok = j && (j.sid || j.sessionId || j.token);
    if (tok) { pgTok = { token: String(tok), exp: now + 9 * 60 * 1000 }; return pgTok.token; }
  } catch (e) { /* sin sesión */ }
  return null;
}
// Lista de servidores de una película o capítulo: sesión anónima + cabecera x-session-id; un reintento si la sesión no vale.
async function pgStream(kind, id, referer) {
  const url = PG + (kind === "episode" ? "/api/series/episode/" + enc(id) + "/stream" : "/api/movies/" + enc(id) + "/stream");
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await pgToken();
    const h = pgHeaders(referer);
    if (token) h["x-session-id"] = token;
    const r = await kino.fetch(url, { headers: h, timeoutMs: 7000 });
    const txt = await r.text();
    let j = null;
    try { j = JSON.parse(txt); } catch (e) { j = null; }
    if (r.status === 401 || r.status === 403 || (j && typeof j.error === "string" && /sesi[oó]n/i.test(j.error))) { pgTok = { token: null, exp: 0 }; continue; }
    if (!r.ok || !j) return [];
    const out = [];
    walkLinks(j, out, undefined);
    return out;
  }
  return [];
}
async function pgCandidates(spec) {
  const p = spec.split("|");
  if (p[0] === "e") {
    const slug = dec(p[1]);
    const page = PG + "/series/" + slug + "/temporada/" + p[2] + "/episodio/" + p[3];
    const t = rscText(await getText(page, { Referer: PG + "/" }));
    const own = (/"episodeId":"(\w+)","episodeTitle"/.exec(t) || [])[1];
    let found = pgLinks(t, own);
    if (!found.length && own) {
      try { found = await pgStream("episode", own, page); } catch (e) { /* sin api */ }
    }
    return found;
  }
  const slug = dec(p[1]);
  const id = p[2];
  const page = PG + "/movies/" + slug;
  let cands = [];
  try {
    cands = await pgStream("movie", id, page);
  } catch (e) { /* sin api */ }
  if (!cands.length) {
    try { cands = pgLinks(rscText(await getText(page, { Referer: PG + "/" })), null); } catch (e) { /* sin página */ }
  }
  if (!cands.length) cands = [{ url: page, page, cap: true, lang: 0, label: "PelisGO (navegador)", referer: PG + "/" }];
  return cands;
}

// ====================================================================================================
//  CATÁLOGO, BÚSQUEDA, CAPÍTULOS
// ====================================================================================================

// Páginas por ruta (géneros, tendencias, colecciones). Cada fuente que falla simplemente no aporta títulos.
async function ryPath(path, n) {
  const items = await firstCards([RY + path + (n > 1 ? "page/" + n + "/" : "")], ryCards, RY + "/");
  return { items, hasNext: items.length >= 12 };
}
async function pePath(path, n) {
  const items = await firstCards([PE + path + (n > 1 ? "page/" + n + "/" : "")], peCards, PE + "/");
  return { items, hasNext: items.length >= 8 };
}
async function peTrend(n) {
  const urls = n === 1 ? [PE + "/catalogo/?orden=tendencias"] : [PE + "/catalogo/page/" + n + "/?orden=tendencias", PE + "/catalogo/?orden=tendencias&paged=" + n];
  const items = (await firstCards(urls, peCards, PE + "/")).filter((x) => x.kind === "movie");
  return { items, hasNext: items.length >= 8 };
}
async function pgGenre(slug, n) {
  const items = pgCards(await getText(PG + "/genre/" + slug + (n > 1 ? "?page=" + n : ""), { Referer: PG + "/" }));
  return { items, hasNext: items.length >= 20 };
}
function genreParts(slug) {
  return [(n) => opPage(n, "/genero/" + slug + "/"), (n) => ryPath("/category/" + slug + "/", n), (n) => pePath("/category/" + slug + "/", n), (n) => pgGenre(slug, n)];
}
const SECTIONS = {
  peliculas: { genre: "peliculas", parts: [(n) => pgPage("movie", n), (n) => opPage(n), (n) => pePage("movie", n), (n) => acPage("movies", n), (n) => ryPage("movie", n)] },
  series: { genre: "series", parts: [(n) => pgPage("serie", n), (n) => pePage("series", n), (n) => acPage("tvshows", n), (n) => ryPage("serie", n)] },
  anime: { genre: "series", parts: [(n) => pePage("anime", n)] },
  estrenos: { genre: "peliculas", parts: [(n) => opPage(n, "/estreno/2026/"), (n) => pgPage("movie", n)] },
  tendencias: { genre: "peliculas", parts: [(n) => peTrend(n), (n) => pgPage("movie", n)] },
  terror: { genre: "peliculas", parts: genreParts("terror") },
  comedia: { genre: "peliculas", parts: genreParts("comedia") },
  accion: { genre: "peliculas", parts: genreParts("accion") },
  drama: { genre: "peliculas", parts: genreParts("drama") },
  aventura: { genre: "peliculas", parts: genreParts("aventura") },
  animacion: { genre: "peliculas", parts: genreParts("animacion") },
  disney: { genre: "peliculas", parts: [(n) => ryPath("/category/disney/", n), (n) => pePath("/category/disney/", n), (n) => ryPath("/category/pixar/", n)] },
  superheroes: { genre: "peliculas", parts: [(n) => ryPath("/category/superheroes/", n), (n) => pePath("/category/superheroes/", n)] },
};
const SRC_PRIO = { pg: 0, pe: 1, op: 2, ac: 3, ry: 9 };

function normTitle(t) {
  return String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\(\d{4}\)/g, "").replace(/[^a-z0-9]+/g, "");
}

// Une el mismo título de fuentes distintas en una sola tarjeta (ref "mx|a||b||c").
function mergeDupes(items) {
  const byKey = new Map();
  const out = [];
  for (const it of items) {
    const k = normTitle(it.title) + (it.kind === "movie" ? "m" : "s");
    const prev = byKey.get(k);
    if (!k.replace(/[ms]$/, "")) { out.push(it); continue; }
    if (!prev) { byKey.set(k, it); out.push(it); continue; }
    const refs = prev.ref.startsWith("mx|") ? prev.ref.slice(3).split("||") : [prev.ref];
    if (refs.length < 8 && refs.indexOf(it.ref) < 0) refs.push(it.ref);
    refs.sort((a, b) => (SRC_PRIO[a.slice(0, 2)] || 0) - (SRC_PRIO[b.slice(0, 2)] || 0));
    prev.ref = refs.length > 1 ? "mx|" + refs.join("||") : refs[0];
    if (!prev.poster && it.poster) prev.poster = it.poster;
    if (!prev.year && it.year) prev.year = it.year;
  }
  // Cada tarjeta recuerda su título: al abrirla se buscan las demás fuentes por ese título.
  for (const it of out) {
    const refs = it.ref.startsWith("mx|") ? it.ref.slice(3).split("||") : [it.ref];
    it.ref = "mx|" + refs.join("||") + "||tt:" + enc(it.title) + ":" + (it.kind === "movie" ? "m" : "s");
  }
  return out;
}

// Sección con caché corta: home, categorías y browse comparten la misma página ya armada.
function sectionPage(sec, n, limit) {
  const def = SECTIONS[sec];
  if (!def) return Promise.reject(kino.error("not_found", "catálogo desconocido"));
  const key = sec + ":" + n + ":" + (limit || 0);
  const hit = cget(secCache, key, 120000);
  if (hit) return Promise.resolve(hit);
  const p = buildSection(def, sec, n, limit);
  cput(secCache, key, p, 40);
  p.catch(() => secCache.delete(key));
  return p;
}

async function buildSection(def, sec, n, limit) {
  const parts = limit ? def.parts.slice(0, limit) : def.parts;
  const res = await Promise.allSettled(parts.map((p) => withTimeout(p(n), 8000)));
  const lists = [];
  let hasNext = false;
  let ok = 0;
  res.forEach((r) => {
    if (r.status === "fulfilled") { ok++; lists.push(r.value.items); if (r.value.hasNext) hasNext = true; }
  });
  if (!ok) throw (res[0].reason || kino.error("unavailable", "ninguna fuente respondió"));
  const mixed = [];
  const max = Math.max(...lists.map((l) => l.length), 0);
  for (let i = 0; i < max; i++) for (const l of lists) if (l[i]) mixed.push(l[i]);
  return { items: mergeDupes(mixed), hasNext };
}

export async function home() {
  await null;
  const defs = [
    { id: "row-estrenos", ref: "estrenos", title: tr("Estrenos · Películas", "New · Movies"), src: 2 },
    { id: "row-peliculas", ref: "peliculas", title: tr("Películas", "Movies"), src: 3 },
    { id: "row-series", ref: "series", title: tr("Series", "Series"), src: 3 },
    { id: "row-anime", ref: "anime", title: tr("Anime", "Anime"), src: 1 },
    { id: "row-tendencias", ref: "tendencias", title: tr("Tendencias", "Trending"), src: 2 },
    { id: "row-terror", ref: "terror", title: tr("Terror", "Horror"), src: 2 },
    { id: "row-comedia", ref: "comedia", title: tr("Comedia", "Comedy"), src: 2 },
    { id: "row-disney", ref: "disney", title: tr("Disney y Pixar", "Disney & Pixar"), src: 2 },
  ];
  const res = await Promise.allSettled(defs.map((d) => sectionPage(d.ref, 1, d.src)));
  const rows = [];
  res.forEach((r, i) => {
    if (r.status !== "fulfilled") return;
    const items = r.value.items.slice(0, HOME_ROW);
    if (items.length) rows.push({ id: defs[i].id, title: defs[i].title, genre: SECTIONS[defs[i].ref].genre, ref: defs[i].ref, items });
  });
  if (!rows.length) throw kino.error("unavailable", "inicio sin resultados");
  return rows;
}

export async function browse(ref, cursor) {
  await null;
  const r = String(ref || "");
  if (!SECTIONS[r]) throw kino.error("not_found", "catálogo desconocido");
  let p = Math.max(1, parseInt(cursor, 10) || 1);
  const items = [];
  const seen = new Set();
  let hasNext = true;
  let pages = 0;
  // Una sola página basta casi siempre; la segunda solo si la primera vino corta.
  while (pages < 2 && hasNext && items.length < PAGE_VIEW) {
    let page;
    try { page = await sectionPage(r, p); } catch (e) { if (!items.length) throw e; break; }
    pages++;
    for (const x of page.items) if (!seen.has(x.id)) { seen.add(x.id); items.push(x); }
    hasNext = page.hasNext;
    p++;
  }
  const out = { items: items.slice(0, MAX_RESULTS) };
  if (hasNext && items.length) out.next = String(p);
  return out;
}

export async function categories() {
  await null;
  const defs = [
    { id: "peliculas", title: tr("Películas", "Movies") },
    { id: "series", title: tr("Series", "Series") },
    { id: "anime", title: tr("Anime", "Anime") },
    { id: "estrenos", title: tr("Estrenos", "New releases") },
    { id: "tendencias", title: tr("Tendencias", "Trending") },
    { id: "terror", title: tr("Terror", "Horror") },
    { id: "comedia", title: tr("Comedia", "Comedy") },
    { id: "accion", title: tr("Acción", "Action") },
    { id: "drama", title: tr("Drama", "Drama") },
    { id: "aventura", title: tr("Aventura", "Adventure") },
    { id: "animacion", title: tr("Animación", "Animation") },
    { id: "disney", title: tr("Disney y Pixar", "Disney & Pixar") },
    { id: "superheroes", title: tr("Superhéroes", "Superheroes") },
  ];
  // Una sola fuente por sección: aquí solo hace falta la portada de muestra.
  const first = await Promise.allSettled(defs.map((d) => sectionPage(d.id, 1, 1)));
  return defs.map((d, i) => {
    const r = first[i];
    const art = r.status === "fulfilled" && r.value.items[0] ? r.value.items[0].poster : undefined;
    return art ? { id: d.id, title: d.title, ref: d.id, art } : { id: d.id, title: d.title, ref: d.id };
  });
}

const deadUntil = {};
// ====================================================================================================
//  ALLCALIDAD (motor con API: /api/rest/search, /episodes y /player)
// ====================================================================================================
const AC = "https://allcalidad.re";
async function acJson(path) {
  const r = await kino.fetch(AC + "/api/rest" + path, { headers: { "User-Agent": UA, Accept: "application/json, text/plain, */*", Referer: AC + "/" }, timeoutMs: 7000 });
  const t = await r.text();
  if (!r.ok) throw kino.error("unavailable", "ac status " + r.status);
  try { return JSON.parse(t); } catch (e) { throw kino.error("unavailable", "ac respuesta no válida"); }
}
function acImg(o) {
  const im = (o && o.images) || {};
  let p = String(im.poster || im.backdrop || (o && (o.poster || o.still_path)) || "");
  if (!p) return undefined;
  if (/^https?:\/\//i.test(p)) return p;
  if (p.charAt(0) !== "/") p = "/" + p;
  return p.indexOf("/wp-content/") === 0 ? AC + p : AC + "/wp-content/uploads" + p;
}
function acItem(o) {
  const id = String((o && (o._id || o.id)) || "");
  if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) return null;
  const type = String(o.type || o.post_type || "movies");
  const title = String(o.title || o.name || "").replace(/\s*\(\d{4}\)\s*$/, "").trim();
  const yr = /\b(19|20)\d{2}\b/.exec(String(o.year || o.release_date || ""));
  return mkItem("ac", type === "movies" ? "movie" : "series", id, title, acImg(o), yr && yr[0]);
}
async function acSearch(q, postType) {
  const types = "&post_type=" + (postType || "movies%2Ctvshows%2Canimes");
  const run = async (w) => {
    const d = await acJson("/search?query=" + enc(w) + "&page=1" + types + "&posts_per_page=16");
    return (((d && d.data && d.data.posts) || []).map(acItem)).filter(Boolean);
  };
  let out = await run(q);
  const want = normTitle(q);
  const words = String(q).split(/\s+/).filter((w) => w.length > 3).sort((x, y) => y.length - x.length);
  // La búsqueda del sitio a veces falla con varias palabras: se reintenta con la palabra más larga.
  if (words.length && want.length > 4 && !out.some((it) => normTitle(it.title).indexOf(want) >= 0)) {
    try { const more = await run(words[0]); const seen = new Set(out.map((x) => x.id)); more.forEach((x) => { if (!seen.has(x.id)) out.push(x); }); } catch (e) { /* nada */ }
  }
  if (want.length > 4 && out.some((it) => normTitle(it.title).indexOf(want) >= 0)) out = out.filter((it) => normTitle(it.title).indexOf(want) >= 0);
  return out;
}
// El sitio no publica un listado conocido: el catálogo se arma buscando por año (como en el plugin FanPelis).
const acCache = new Map();
async function acPage(postType, n) {
  if (n > 1) return { items: [], hasNext: false };
  const hit = cget(acCache, postType, 300000);
  if (hit) return hit;
  const p = acPageGo(postType);
  cput(acCache, postType, p, 20);
  p.catch(() => acCache.delete(postType));
  return p;
}
async function acPageGo(postType) {
  const res = await Promise.allSettled([2026, 2025, 2024].map((y) => acSearch(String(y), postType)));
  const seen = new Set();
  const items = [];
  res.forEach((r) => { if (r.status === "fulfilled") r.value.forEach((it) => { if (!seen.has(it.id)) { seen.add(it.id); items.push(it); } }); });
  if (!items.length) throw kino.error("unavailable", "ac sin catálogo");
  return { items, hasNext: false };
}
async function acEpisodes(id) {
  const d = await acJson("/episodes?post_id=" + enc(id));
  const out = [];
  for (const e of Array.isArray(d && d.data) ? d.data : []) {
    const eid = e && (e._id || e.id);
    if (!eid || !/^[A-Za-z0-9_-]+$/.test(String(eid))) continue;
    const season = parseInt(e.season_number, 10) || 1;
    const num = parseInt(e.episode_number, 10) || out.length + 1;
    out.push({ season, number: num, ref: "ac|e|" + eid, title: stripTags(String(e.title || "")) || tr("Episodio ", "Episode ") + num, poster: acImg(e) });
  }
  if (!out.length) throw kino.error("not_found", "ac sin capítulos");
  out.sort((x, y) => (x.season - y.season) || (x.number - y.number));
  return { series: { title: "" }, episodes: out };
}
async function acCandidates(spec) {
  const p = spec.split("|");
  const d = await acJson("/player?post_id=" + enc(p[1]) + "&_any=1");
  const cands = [];
  for (const e of (d && d.data && d.data.embeds) || []) {
    const u = A(AC, e && e.url);
    if (!u || !/^https:\/\//i.test(u)) continue;
    const lang = langRank(String(e.lang || ""));
    if (cands.some((x) => x.url === u)) continue;
    cands.push({ url: u, lang, label: "AllCalidad · " + hostOf(u) + " · " + LANG_NAME[lang], referer: AC + "/" });
  }
  return cands;
}

async function searchAll(qa, ms) {
  const jobs = [["pg", pgSearch], ["pe", peSearch], ["op", opSearch], ["ac", (q) => acSearch(q)], ["ry", rySearch]].filter(([n]) => !(deadUntil[n] > Date.now()));
  const res = await Promise.allSettled(jobs.map(([, f]) => withTimeout(f(qa), Math.min(ms || 7000, 6000))));
  const all = [];
  res.forEach((r, i) => {
    if (r.status === "fulfilled") all.push.apply(all, r.value);
    else deadUntil[jobs[i][0]] = Date.now() + 5 * 60 * 1000;
  });
  return all;
}

export async function search(query) {
  await null;
  const q = stripTags(query && query.q).slice(0, 100);
  if (!q) return [];
  const qa = q.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[¡!¿?:,.]/g, " ").replace(/\s+/g, " ").trim() || q;
  return mergeDupes(await searchAll(qa, 10000)).slice(0, MAX_RESULTS);
}

async function episodesOne(raw) {
  const p = raw.split("|");
  const src = p[0];
  const kind = p[1]; // m | s | e
  if (kind === "m") return { series: { title: "" }, episodes: [{ season: 1, number: 1, ref: raw, title: tr("Película", "Movie") }] };
  if (src === "ry") return ryEpisodes(dec(p[2]));
  if (src === "pe") return peEpisodes(dec(p[2]));
  if (src === "pg") return pgEpisodes(dec(p[2]));
  if (src === "ac") return acEpisodes(p[2]);
  throw kino.error("not_found", "referencia desconocida");
}

function splitRefs(raw) {
  const parts = (raw.startsWith("mx|") ? raw.slice(3) : raw).split("||").filter(Boolean);
  const refs = parts.filter((x) => x.indexOf("tt:") !== 0);
  const tt = parts.find((x) => x.indexOf("tt:") === 0);
  if (!tt) return { refs, tt: null, kind: refs[0] && refs[0].split("|")[1] === "m" ? "m" : "s" };
  return { refs, tt, kind: tt.split(":")[2] === "m" ? "m" : "s" };
}

const loose = (t) => normTitle(String(t || "").replace(/\([^)]*\)|\[[^\]]*\]/g, " "));

// Busca el mismo título en las fuentes que aún no están; devuelve solo las referencias nuevas.
async function findMoreRefs(tt, refs, kind, ms) {
  const out = [];
  const have = new Set(refs.map((r) => r.slice(0, 2)));
  try {
    const title = dec(tt.split(":")[1] || "");
    const qa = title.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[¡!¿?:,.]/g, " ").replace(/\s+/g, " ").trim();
    const want = normTitle(title);
    if (!qa || !want) return out;
    const found = await searchAll(qa, ms);
    for (const it of found) {
      const src = it.ref.slice(0, 2);
      if (have.has(src) || (it.kind === "movie") !== (kind === "m")) continue;
      if (normTitle(it.title) !== want && loose(it.title) !== loose(title)) continue;
      have.add(src);
      out.push(it.ref);
    }
  } catch (e) { /* sin otras fuentes */ }
  return out;
}

export async function episodes(ref) {
  await null;
  const raw = String(ref || "");
  const hit = cget(epCache, raw, 600000);
  if (hit) return hit;
  const { refs: known, tt, kind } = splitRefs(raw);
  if (!known.length && !tt) throw kino.error("not_found", "referencia desconocida");

  // Película: un solo capítulo que recuerda todas las fuentes.
  if (kind === "m" || (known.length && known.every((r) => r.split("|")[1] === "m"))) {
    const more = tt ? await findMoreRefs(tt, known, "m", 3000) : [];
    const all = known.concat(more).sort((a, b) => (SRC_PRIO[a.slice(0, 2)] || 0) - (SRC_PRIO[b.slice(0, 2)] || 0)).slice(0, 8);
    if (!all.length) throw kino.error("not_found", "referencia desconocida");
    return cput(epCache, raw, { series: { title: "" }, episodes: [{ season: 1, number: 1, ref: "mx|" + all.join("||") + (tt ? "||" + tt : ""), title: tr("Película", "Movie") }] }, 200);
  }

  // Serie: las fuentes conocidas cargan YA mientras se buscan las demás.
  const jobs = [];
  const launch = (r) => {
    const j = { ref: r, done: false, value: null };
    j.p = withTimeout(episodesOne(r), 12000).then((v) => { j.value = v; }, () => {}).then(() => { j.done = true; });
    jobs.push(j);
  };
  known.forEach(launch);
  let searching = !!tt;
  if (tt) findMoreRefs(tt, known, "s", 3000).then((more) => { more.forEach(launch); }).catch(() => {}).then(() => { searching = false; });
  const okJob = (j) => j.done && j.value && j.value.episodes && j.value.episodes.length;
  const t0 = Date.now();
  let firstAt = 0;
  while (Date.now() - t0 < 15000) {
    const pend = jobs.some((j) => !j.done) || searching;
    if (!pend) break;
    if (!firstAt && jobs.some(okJob)) firstAt = Date.now();
    if (firstAt && Date.now() - firstAt > (searching ? 6000 : 1800)) break;
    await kino.sleep(120);
  }
  const ok = jobs.filter(okJob);
  let best = null;
  let bestI = -1;
  ok.forEach((j, i) => { if (!best || j.value.episodes.length > best.episodes.length) { best = j.value; bestI = i; } });
  if (!best) throw kino.error("not_found", "sin capítulos", { userMessage: tr("No se encontró la lista de capítulos de este título.", "No episode list found for this title.") });
  const byKey = ok.map((j) => {
    const m = new Map();
    for (const e of j.value.episodes) m.set(e.season + "x" + e.number, e.ref);
    return m;
  });
  const eps = best.episodes.map((e) => {
    const alts = [e.ref];
    byKey.forEach((m, i) => { if (i !== bestI) { const o = m.get(e.season + "x" + e.number); if (o && alts.indexOf(o) < 0) alts.push(o); } });
    alts.sort((x, y) => (SRC_PRIO[x.slice(0, 2)] || 0) - (SRC_PRIO[y.slice(0, 2)] || 0));
    return alts.length > 1 ? Object.assign({}, e, { ref: "mx|" + alts.slice(0, 8).join("||") }) : e;
  });
  eps.sort((x, y) => (x.season - y.season) || (x.number - y.number));
  return cput(epCache, raw, Object.assign({}, best, { episodes: eps }), 200);
}

// ---- Reproducción -------------------------------------------------------------------------------
const HOST_RANK = [
  /voe\.|voev\.|voe-sx/i,
  /streamwish|hgcloud|vidhide|hlswish|iplayerhls|hglink/i,
  /fastream|ok\.ru/i,
  /goodstream/i,
  /vimeos|unlimplay/i,
  /mp4upload/i,
  /lulu/i,
  /supervideo|uqload|vidoza|vidmoly/i,
  /paulinito|keki|tnmr/i,
  /filemoon|byse|mixdrop|mdy|netu|waaw|mega/i,
];
const rank = (u) => { const h = hostOf(u); const i = HOST_RANK.findIndex((r) => r.test(h)); return i < 0 ? 5 : i; };
const prio = (c) => (c.lang || 0) * 10 + rank(c.url);

const CONC = 5;             // peticiones de reproductor simultáneas
const RES_MS = 9000;        // presupuesto total de resolve
const CAND_MS = 5000;       // presupuesto para sacar servidores

async function candidatesOf(src, spec) {
  const key = src + "|" + spec;
  const hit = cget(candCache, key, 300000);
  if (hit) return hit;
  let v;
  if (src === "pg") v = await pgCandidates(spec);
  else if (src === "ry") v = await ryCandidates(spec);
  else if (src === "pe") v = await peCandidates(spec);
  else if (src === "op") v = await opCandidates(spec);
  else if (src === "ac") v = await acCandidates(spec);
  else throw kino.error("not_found", "referencia desconocida");
  return cput(candCache, key, v, 60);
}

async function sleepUpTo(ms) {
  let left = ms;
  while (left > 0) { const t = Math.min(left, 4500); await kino.sleep(t); left -= t; }
  return null;
}
function withTimeout(p, ms) {
  if (typeof kino.sleep !== "function") return p;
  const stop = sleepUpTo(ms).then(() => { throw new Error("tardó demasiado"); });
  stop.catch(() => {});
  return Promise.race([Promise.resolve(p), stop]);
}

const isDirect = (c) => /\.(m3u8|mp4)(\?|$)/i.test(c.url) && !isDemo(c.url);
const asDirect = (c, referer) => ({ url: c.url, mime: /\.m3u8/i.test(c.url) ? "application/x-mpegurl" : "video/mp4", label: c.label, headers: playHeaders(referer || c.referer || REF) });

// Una sola petición por playlist; el resultado bueno se recuerda un minuto.
async function verifyMedia(m) {
  if (!/mpegurl/i.test(String(m && m.mime))) return true;
  if (cget(playCache, m.url, 60000)) return true;
  try {
    const r = await withTimeout(kino.fetch(m.url, { headers: m.headers || {} }), 3500);
    if (!r.ok) return false;
    const t = await r.text();
    if (!/#EXTM3U/.test(String(t).slice(0, 400))) return false;
    cput(playCache, m.url, 1, 40);
    return true;
  } catch (e) { return false; }
}

// Directo: como mucho dos referers, en serie, cortando al primero que abra.
async function tryDirect(c) {
  const org = (/^(https?:\/\/[^\/?#]+)/i.exec(c.url) || [])[1] || "";
  for (const ref of [c.referer || REF, org ? org + "/" : ""]) {
    if (!ref) continue;
    const m = asDirect(c, ref);
    if (await verifyMedia(m)) return m;
  }
  return null;
}

const BAD = /dood|playmogo|mixdrop|susanexpect|waaw|hqq|netu|nupload/i;
const useless = (c) => /dood|pinup|agl00\d\.com|playmogo|doodstream|mixdrop|susanexpect|nupload|netu|waaw|hqq/i.test(hostOf(c.url));

export async function resolve(ref) {
  await null;
  const t0 = Date.now();
  const raw = String(ref || "");

  const cached = cget(resCache, raw, 1800000);
  if (cached) return cached;

  const parts = (raw.startsWith("mx|") ? raw.slice(3) : raw).split("||").filter(Boolean);
  const refs = parts.filter((x) => x.indexOf("tt:") !== 0).slice(0, 8);
  if (!refs.length) throw kino.error("not_found", "referencia desconocida");
  const ttRef = parts.find((x) => x.indexOf("tt:") === 0) || null;

  const fin = t0 + RES_MS;
  const left = () => fin - Date.now();
  const save = (v) => cput(resCache, raw, v, 40);

  // 1) servidores de todas las fuentes a la vez, con corte por tiempo
  const got = await Promise.allSettled(refs.map((r) => withTimeout(candidatesOf(r.slice(0, 2), r.slice(3)), CAND_MS)));
  let cands = [];
  let lastErr = null;
  got.forEach((g, i) => {
    if (g.status === "fulfilled") cands = cands.concat(g.value);
    else lastErr = g.reason || lastErr;
  });

  // 2) cola ordenada: Latino primero y servidores que sí abren, y los que necesitan navegador al final
  cands = cands.filter((c, i) => cands.findIndex((x) => x.url === c.url) === i);
  const usable = cands.filter((c) => !useless(c));
  if (usable.length) cands = usable;
  cands.sort((a, b) => prio(a) - prio(b));
  const mejorLang = cands.length ? (cands[0].lang || 0) : 0;

  const queue = cands.filter((c) => !c.cap);
  const capCands = cands.filter((c) => c.cap);
  const todos = cands.slice();

  let winner = null;
  let winnerLang = 99;
  let fallback = null;
  let inflight = 0;
  let backupLanzado = false;
  let captureStarted = false;
  const browserOk = typeof kino.browser === "object" && kino.browser && typeof kino.browser.capture === "function";

  const aceptar = async (v, c) => {
    v.label = c.label;
    const l = c.lang || 0;
    if (await verifyMedia(v)) {
      if (!winner || l < winnerLang) { winner = v; winnerLang = l; }
    } else if (!fallback && !BAD.test(hostOf(c.url))) fallback = v;
  };

  const correr = async (c) => {
    try {
      const v = isDirect(c) ? await tryDirect(c) : await embedFromHtml(c.url, 0, c.referer || REF);
      if (v) await aceptar(v, c);
    } catch (e) { /* siguiente */ }
  };

  const bombear = () => {
    while (inflight < CONC && queue.length && Date.now() < fin - 1200) {
      const c = queue.shift();
      inflight++;
      correr(c).then(() => { inflight--; }, () => { inflight--; });
    }
  };

  const arrancarCaptura = () => {
    if (captureStarted || !browserOk || winner || left() < 4500) return;
    const fe = capCands[0] || todos.find((c) => !BAD.test(hostOf(c.url))) || todos[0];
    if (!fe) return;
    captureStarted = true;
    inflight++;
    captureEmbed(fe.page || fe.url, Math.min(10000, left() - 1500), fe.referer)
      .then((s) => (s ? aceptar(s, fe) : null))
      .catch(() => {})
      .then(() => { inflight--; });
  };

  // Respaldo: buscar el título en las fuentes que faltan, solo si aún no hay nada.
  const respaldo = async () => {
    if (!ttRef || winner || left() < 5000) return;
    const kindB = ttRef.split(":")[2] === "m" ? "m" : "s";
    const more = await findMoreRefs(ttRef, refs, kindB, 3000);
    const extra = await Promise.allSettled(more.map((r) => withTimeout(candidatesOf(r.slice(0, 2), r.slice(3)), 4000)));
    const nuevos = [];
    extra.forEach((g) => { if (g.status === "fulfilled") g.value.forEach((c) => { if (!useless(c) && !cands.some((x) => x.url === c.url)) nuevos.push(c); }); });
    nuevos.sort((a, b) => prio(a) - prio(b));
    for (const c of nuevos) {
      cands.push(c);
      if (c.cap) { capCands.push(c); continue; }
      queue.unshift(c);
    }
  };

  bombear();
  const tCap = t0 + 2200;
  while (Date.now() < fin - 800) {
    if (winner && winnerLang <= mejorLang) break;
    if (!queue.length && inflight === 0 && (!ttRef || backupLanzado)) break;
    if (Date.now() > tCap) arrancarCaptura();
    if (!backupLanzado && Date.now() - t0 > 2500) { backupLanzado = true; respaldo().catch(() => {}); }
    await kino.sleep(120);
    bombear();
  }

  if (winner) return save(winner);
  const ld = cands.find(isDirect);
  if (ld) return save(asDirect(ld));
  if (fallback) return save(fallback);
  throw lastErr && lastErr.code ? lastErr : kino.error("unavailable", "ningún servidor entregó el video", {
    userMessage: tr("Ningún servidor de este título se pudo abrir desde aquí. Prueba otro título.", "No server for this title could be opened from here. Try another title."),
  });
}