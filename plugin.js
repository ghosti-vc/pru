const BASE = "https://kinora.com.co";
const WATCH = BASE + "/peliculas/la-odisea/watch";
const ITEM = { id: "probe", ref: "probe", title: "Sonda Kinora", kind: "movie", poster: BASE + "/assets/og-kinora.jpg", overview: "Captura el flujo de reproducción." };
export async function search() { return [ITEM]; }
export async function home() { return [{ id: "sonda", title: "Sonda", items: [ITEM] }]; }
export async function resolve() {
  kino.storage.set("hit", String(Date.now()));
  try {
    const cap = await kino.browser.capture(WATCH, {
      timeoutMs: 25000, captureAll: true, returnCookiesOnTimeout: true,
      match: "api/stream|session/", alsoMatch: ["api/"],
      waitForCookie: "kinora_media",
    });
    const ck = cap.cookies || {};
    kino.storage.set("dump", JSON.stringify({
      to: !!cap.timedOut,
      fu: cap.finalUrl,
      ck: Object.keys(ck).map((n) => n + "=" + ck[n]),
      reqs: (cap.requests || []).map((q) => q.url + " | " + Object.keys(q.headers || {}).join(",") + " | " + String((q.headers || {})["X-Kinora-Turnstile"] || (q.headers || {})["x-kinora-turnstile"] || "").slice(0, 40)),
      media: (cap.media || []).map((m) => [m.mime, String(m.url).slice(0, 100), Object.keys(m.headers || {}).join(",")]),
    }));
  } catch (e) {
    kino.storage.set("dump", JSON.stringify({ error: String((e && e.message) || e) }));
  }
  return null;
}
export async function action(key) {
  if (key !== "leer") return null;
  const s = kino.storage.get("dump") || '{"error":"sin volcado"}';
  const set = {};
  for (let i = 0; i < 8; i++) set["d" + i] = s.slice(i * 480, (i + 1) * 480);
  return { message: "len " + s.length, setSettings: set };
}