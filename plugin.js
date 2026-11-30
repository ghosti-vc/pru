// PelisMXL — plugin de Kino.
// Catálogo por kino.tmdb (sin clave en el código). Enlaces por la API de MXL.
// La API de MXL está detrás de un WAF de Cloudflare que solo deja pasar al
// cliente de la app original: se imitan sus cabeceras y, si aun así bloquea,
// se pasa por el proxy OkHttp de Termux (formato /proxy/{dominio}/{ruta}).
// Kino no admite 127.0.0.1 ni en hosts ni en un ajuste url, así que el proxy
// se escribe con la IP de la red local del teléfono.

const UA = "okhttp/4.12.0";
const APPID = "a1b2c3d4-e5f6-7890-abcd-ef1234567890";
const DEVICE = "f47ac10b-58cc-4372-a567-0e02b2c3d479";
const API = ["https://prop.shiwaimov.com", "https://api.shiwaimov.com", "https://check.shiwaimov.com"];
const IMG = "https://image.tmdb.org/t/p/w500";
const M3U8 = "application/vnd.apple.mpegurl";
const MAX_SERVERS = 4;
const MAX_SEASONS = 40;
const MAX_EPISODES = 5000;
const MAX_CANDIDATES = 4;
const MAX_EMBED_DEPTH = 3;
const MAX_REQUESTS = 52;

let reqs = 0;

function log() {
  try { kino.log.apply(null, arguments); } catch (e) {}
}

function en() { return String(kino.lang || "es-CO").toLowerCase().indexOf("en") === 0; }
function pick(pair) { return en() ? pair[1] : pair[0]; }
function tmdbLang() { return en() ? "en-US" : "es-ES"; }

const MSG = {
  down: ["El servidor de MXL no responde ahora. Inténtalo más tarde.",
         "MXL is not answering right now. Try again later."],
  noproxy: ["Escribe la dirección del proxy en la configuración del plugin.",
            "Type the proxy address in the plugin settings."],
  proxy: ["El proxy del celular no responde. Revísalo en Termux.",
          "The phone proxy is not answering. Check it in Termux."],
  empty: ["Este título no tiene ningún servidor disponible.",
          "This title has no server available."],
  tmdb: ["No pude cargar el catálogo. Revisa tu conexión.",
         "Could not load the catalog. Check your connection."]
};

// Ids de género de TMDB a los géneros de Kino.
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

function clean