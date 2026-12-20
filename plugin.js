const BASE = "https://kinora.com.co";
const ITEM = { id: "probe", ref: "probe", title: "Sonda Kinora", kind: "movie", poster: BASE + "/assets/og-kinora.jpg", overview: "Captura sesión de media." };
export async function search() { return [ITEM]; }
export async function home() { return [{ id: "sonda", title: "Sonda", items: [ITEM] }]; }
export async function resolve(ref) {
  kino.storage.set("hit", String(ref) + " " + Date.now());
  try {
    const cap = await kino.browser.capture(BASE + "/", {
      timeoutMs: 25000, captureAll: true, returnCookiesOnTimeout: true,
      alsoMatch: ["session/", "stream", "verify", "prefetch"],
    });
    kino.storage.set("dump", JSON.stringify({
      ua: cap.userAgent || "",
      ck: cap.cookies || {},
      reqs: (cap.requests || []).map((q) => ({ m: q.method, u: q.url, h: q.headers })),
      media: (cap.media || []).map((x) => [x.mime, x.url]),
      fu: cap.finalUrl, to: !!cap.timedOut,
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