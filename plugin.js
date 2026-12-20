const BASE = "https://kinora.com.co";
const WATCH = BASE + "/peliculas/la-odisea/watch";
const GUESS = ["kinora_media", "kinora_media_visit", "cf_clearance"];
const ITEM = { id: "probe", ref: "probe", title: "Sonda Kinora", kind: "movie", poster: BASE + "/assets/og-kinora.jpg", overview: "Gate + captura con cookie inyectada." };
export async function search() { return [ITEM]; }
export async function home() { return [{ id: "sonda", title: "Sonda", items: [ITEM] }]; }
export async function resolve() { return null; }
export async function action(key) {
  if (key === "abrir") {
    let out = {};
    try {
      const v = await kino.visualBrowser.open({
        url: WATCH, title: "Verifica y Listo", timeoutMs: 240000, collect: { cookies: GUESS },
      });
      const ck = v.cookies || {};
      const cookie = Object.keys(ck).map((n) => n + "=" + ck[n]).join("; ");
      out.names = Object.keys(ck);
      out.ck = Object.keys(ck).map((n) => n + "=" + ck[n]);
      try {
        const cap = await kino.browser.capture(WATCH, {
          timeoutMs: 25000, captureAll: true, returnCookiesOnTimeout: true,
          match: "api/stream", alsoMatch: ["session/"], headers: { "Cookie": cookie },
        });
        out.reqs = (cap.requests || []).map((q) => String(q.url).replace(BASE, "") + " | " + String((q.headers || {})["X-Kinora-Turnstile"] || (q.headers || {})["x-kinora-turnstile"] || "-").slice(0, 28));
        out.media = (cap.media || []).map((m) => String(m.url).slice(0, 90));
        out.to = !!cap.timedOut;
      } catch (e) {
        out.capErr = String((e && e.message) || e);
      }
      kino.storage.set("dump", JSON.stringify(out));
      return { message: "ck=" + out.names.length + " reqs=" + (out.reqs || []).length + (out.capErr ? " E:" + out.capErr.slice(0, 40) : "") };
    } catch (e) {
      kino.storage.set("dump", JSON.stringify({ error: String((e && e.message) || e) }));
      return { message: "ERR " + String((e && e.message) || e).slice(0, 70) };
    }
  }
  if (key !== "leer") return null;
  const s = kino.storage.get("dump") || '{"error":"sin volcado"}';
  const set = {};
  for (let i = 0; i < 8; i++) set["d" + i] = s.slice(i * 480, (i + 1) * 480);
  return { message: "len " + s.length, setSettings: set };
}