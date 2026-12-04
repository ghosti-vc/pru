
const UA = "okhttp/4.12.0";
const POSTER = "https://image.tmdb.org/t/p/w200/qJ2tW6WMUDux911r6m7haRef0WH.jpg";
const URLS = [
  "https://api.shiwaimov.com/api/v1/access-sentry/mxl-movies/data-enriched",
  "https://prop.shiwaimov.com/application-encript.properties",
  "https://api.mxl-apps.io/api/movies/?server=videovard"
];

export async function home() {
  const items = [];
  for (let i = 0; i < URLS.length; i++) {
    const u = URLS[i];
    const id = "i" + i;
    const corto = u.replace(/^https:\/\//, "").slice(0, 34);
    let title;
    let ov;
    try {
      const r = await kino.fetch(u, { headers: { "User-Agent": UA, "Accept": "*/*" } });
      let t = "";
      try { t = await r.text(); } catch (e) { t = "sin cuerpo"; }
      title = r.status + " · " + corto;
      ov = t.slice(0, 400);
    } catch (e) {
      const msg = String((e && (e.code || e.message)) || e);
      title = "ERR " + msg + " · " + corto;
      ov = msg;
    }
    items.push({ id: id, ref: id, kind: "movie", title: title, overview: ov, poster: POSTER, year: "2026" });
  }
  return [{ id: "d", title: "Diagnóstico", items: items }];
}

export async function search() { return []; }
export async function resolve() { throw kino.error("not_found", "diag"); }
