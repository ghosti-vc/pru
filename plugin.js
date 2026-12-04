
const UA = "okhttp/4.12.0";
const URLS = [
  "https://api.shiwaimov.com/api/v1/access-sentry/mxl-movies/data-enriched",
  "https://prop.shiwaimov.com/application-encript.properties",
  "https://api.mxl-apps.io/api/movies/?server=videovard"
];

export async function home() {
  const items = [];
  for (const u of URLS) {
    let title;
    let ov;
    try {
      const r = await kino.fetch(u, { headers: { "User-Agent": UA, "Accept": "*/*" } });
      const t = await r.text();
      title = r.status + " · " + u.replace(/^https:\/\//, "").slice(0, 38);
      ov = t.slice(0, 400);
    } catch (e) {
      title = "ERR · " + u.replace(/^https:\/\//, "").slice(0, 32);
      ov = String((e && (e.code || e.message)) || e);
    }
    items.push({ id: u, ref: u, kind: "movie", title: title, overview: ov });
  }
  return [{ id: "d", title: "Diagnóstico", items: items }];
}

export async function search() { return []; }
export async function resolve() { throw kino.error("not_found", "diag"); }