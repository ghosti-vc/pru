const BASE = "https://kinora.com.co";
const ITEM = { id: "probe", ref: "probe", title: "Sonda Kinora", kind: "movie", poster: BASE + "/assets/og-kinora.jpg", overview: "Captura la cookie y prueba endpoints." };
export async function search() { return [ITEM]; }
export async function home() { return [{ id: "sonda", title: "Sonda", items: [ITEM] }]; }
export async function resolve(ref) {
  kino.storage.set("hit", String(ref) + " " + Date.now());
  let pick = null;
  try {
    const cap = await kino.browser.capture(BASE + "/", {
      timeoutMs: 25000, captureAll: true, match: "/api/", returnCookiesOnTimeout: true,
    });
    const list = cap.media || [];
    pick = list.find((x) => /m3u8|mpd/i.test(x.url + " " + (x.mime || ""))) || list[0] || null;
    kino.storage.set("dump", JSON.stringify({
      ua: cap.userAgent || "",
      ck: cap.cookies || {},
      media: list.map((x) => [x.mime, x.url, x.headers]),
      reqs: (cap.requests || []).map((q) => q.method + " " + q.url).slice(0, 8),
      fu: cap.finalUrl, to: !!cap.timedOut,
    }));
  } catch (e) {
    kino.storage.set("dump", JSON.stringify({ error: String((e && e.message) || e) }));
  }
  if (!pick) return null;
  return { url: pick.url, mime: pick.mime || "application/octet-stream", headers: pick.headers || {} };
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