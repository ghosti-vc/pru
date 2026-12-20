const BASE = "https://kinora.com.co";
const DEF = BASE + "/";
const ITEM = { id: "probe", ref: "probe", title: "Sonda Kinora", kind: "movie", poster: BASE + "/assets/og-kinora.jpg", overview: "Captura sesión de media." };
export async function search() { return [ITEM]; }
export async function home() { return [{ id: "sonda", title: "Sonda", items: [ITEM] }]; }
export async function resolve(ref) {
  const url = kino.config.get("url") || DEF;
  kino.storage.set("hit", String(url) + " " + Date.now());
  try {
    const cap = await kino.browser.capture(url, {
      timeoutMs: 25000, captureAll: true, returnCookiesOnTimeout: true,
      match: "session/verify|api/stream|api/prefetch", alsoMatch: ["/api/"],
    });
    const ck = cap.cookies || {};
    kino.storage.set("dump", JSON.stringify({
      reqs: (cap.requests || []).filter((q) => String(q.url || "").includes("kinora.com.co"))
        .map((q) => q.url + " | " + Object.keys(q.headers || {}).join(",") + " | " + String((q.headers || {})["X-Kinora-Turnstile"] || (q.headers || {})["x-kinora-turnstile"] || "").slice(0, 40)),
      media: (cap.media || []).map((x) => String(x.url).slice(0, 80)),
      ck: Object.keys(ck).filter((n) => /kinora|^cf_|^__cf/i.test(n)).map((n) => n + "=" + String(ck[n]).slice(0, 60)),
      to: !!cap.timedOut,
    }));
  } catch (e) {
    kino.storage.set("dump", JSON.stringify({ error: String((e && e.message) || e), url }));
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