const BASE = "https://kinora.com.co";
const ITEM = { id: "probe", ref: "probe", title: "Sonda Kinora", kind: "movie", poster: BASE + "/assets/og-kinora.jpg", overview: "Verifica el gate y prueba catálogo." };
export async function search() { return [ITEM]; }
export async function home() { return [{ id: "sonda", title: "Sonda", items: [ITEM] }]; }
export async function resolve(ref) {
  kino.storage.set("hit", String(ref) + " " + Date.now());
  try {
    const cap = await kino.browser.capture(BASE + "/", {
      timeoutMs: 25000, captureAll: true, returnCookiesOnTimeout: true,
      waitForCookie: "kinora_media_visit", match: "api/", alsoMatch: ["session/", "stream", "verify"],
    });
    const ck = cap.cookies || {};
    let probe = "no";
    try {
      const r = await kino.fetch(BASE + "/api/search?q=odisea&type=movie&audio=all&ui_lang=es-MX", {
        headers: { "Referer": BASE + "/", "Accept": "*/*" },
      });
      const j = r.json();
      probe = r.status + " " + String((j && j.results && j.results[0] && j.results[0].title) || "");
    } catch (e) { probe = "ERR " + String((e && e.message) || e).slice(0, 60); }
    kino.storage.set("dump", JSON.stringify({
      probe,
      to: !!cap.timedOut,
      ck: Object.keys(ck).filter((n) => /kinora|^cf_|^__cf/i.test(n)).map((n) => n + "=" + String(ck[n]).slice(0, 70)),
      reqs: (cap.requests || []).map((q) => String(q.url || "").slice(0, 70)).slice(0, 10),
    }));
  } catch (e) {
    kino.storage.set("dump", JSON.stringify({ error: String((e && e.message) || e) }));
  }
  return null;
}
export async function action(key) {
  if (key === "estado") {
    return { message: "keys=" + kino.storage.keys().join(",") + " hit=" + String(kino.storage.get("hit") || "NO") };
  }
  if (key !== "leer") return null;
  const s = kino.storage.get("dump") || '{"error":"sin volcado"}';
  const set = {};
  for (let i = 0; i < 8; i++) set["d" + i] = s.slice(i * 480, (i + 1) * 480);
  return { message: "len " + s.length, setSettings: set };
}