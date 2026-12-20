const BASE = "https://kinora.com.co";
const DEF = BASE + "/peliculas/la-odisea";
const ITEM = { id: "probe", ref: "probe", title: "Sonda Kinora", kind: "movie", poster: BASE + "/assets/og-kinora.jpg", overview: "Captura sesión de media." };
export async function search() { return [ITEM]; }
export async function home() { return [{ id: "sonda", title: "Sonda", items: [ITEM] }]; }
const hk = (h, k) => h[k] || h[k.toLowerCase()] || h["X-Kinora-" + k] || h["x-kinora-" + k.toLowerCase()] || "";
export async function resolve(ref) {
  const url = kino.config.get("url") || DEF;
  kino.storage.set("hit", String(url) + " " + Date.now());
  try {
    const cap = await kino.browser.capture(url, {
      timeoutMs: 25000, captureAll: true, returnCookiesOnTimeout: true,
      alsoMatch: ["/api/"], match: "__nope__",
    });
    const ck = cap.cookies || {};
    kino.storage.set("dump", JSON.stringify({
      ua: (cap.userAgent || "").slice(0, 60),
      ck: Object.keys(ck).map((n) => n + "=" + String(ck[n]).slice(0, 36)),
      reqs: (cap.requests || []).filter((q) => q.u.includes("kinora.com.co"))
        .map((q) => q.u + " | " + Object.keys(q.h).join(",") + " | " + (q.h["X-Kinora-Turnstile"] || q.h["x-kinora-turnstile"] || "").slice(0, 45)),
      media: (cap.media || []).map((x) => String(x.url).slice(0, 90)),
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