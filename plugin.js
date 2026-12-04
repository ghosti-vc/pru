
const UA = "okhttp/4.12.0";
const POSTER = "https://image.tmdb.org/t/p/w200/qJ2tW6WMUDux911r6m7haRef0WH.jpg";
const URLS = [
  "https://api.shiwaimov.com/api/v1/access-sentry/mxl-movies/data-enriched",
  "https://prop.shiwaimov.com/application-encript.properties",
  "https://api.mxl-apps.io/api/movies/?server=videovard"
];

function item(id, title, ov) {
  return { id: id, ref: id, kind: "movie", title: title, overview: ov, poster: POSTER, year: "2026" };
}

export async function home() {
  kino.log("diag: arranque");
  const items = [];
  for (const u of URLS) {
    const corto = u.replace(/^https:\/\//, "").slice(0, 34);
    try {
      const r = await kino.fetch(u, { headers: { "User-Agent": UA, "Accept": "*/*" } });
      let t = "";
      try { t = await r.text(); } catch (e) { t = "sin cuerpo"; }
      kino.log("diag", corto, r.status, t.slice(0, 80));
      items.push(item(u, r.status + " · " + corto, t.slice(0, 400)));
    } catch (e) {
      const msg = String((e && (e.code || e.message)) || e);
      kino.log("diag fallo", corto, msg);
      items.push(item(u, "ERR " + msg + " · " + corto, msg));
    }
  }
  return [{ id: "d", title: "Diagnóstico", items: items }];
}

export async function search() { return []; }
export async function resolve() { throw kino.error("not_found", "diag"); }
