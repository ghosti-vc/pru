const BASE = "https://kinora.com.co";
const WATCH = BASE + "/peliculas/la-odisea/watch";
const GUESS = ["kinora_media_session", "kinora_session", "kinora_media", "kinora_play", "kinora_play_session", "kinora_media_play", "kinora_media_token", "kinora_token", "kinora_auth", "kinora_sid", "kinora_media_ok", "kinora_verified", "kinora_gate", "kinora_media_visit", "cf_clearance", "__cf_bm"];
const ITEM = { id: "probe", ref: "probe", title: "Sonda Kinora", kind: "movie", poster: BASE + "/assets/og-kinora.jpg", overview: "Abre ventana y captura sesión." };
export async function search() { return [ITEM]; }
export async function home() { return [{ id: "sonda", title: "Sonda", items: [ITEM] }]; }
export async function resolve() { return null; }
export async function action(key) {
  if (key === "abrir") {
    try {
      const r = await kino.visualBrowser.open({
        url: WATCH, title: "Verifica, play y Listo", timeoutMs: 240000,
        collect: { cookies: GUESS, html: true, finalUrl: true },
      });
      const h = String(r.html || "");
      const found = (h.match(/https?:\/\/[^"'\\\s]+\.(?:m3u8|mp4)[^"'\\\s]*/gi) || []).slice(0, 3);
      kino.storage.set("dump", JSON.stringify({
        st: r.status, fu: r.finalUrl,
        names: Object.keys(r.cookies || {}),
        ck: Object.keys(r.cookies || {}).map((n) => n + "=" + String(r.cookies[n]).slice(0, 70)),
        found, hl: h.length,
        hasVideo: /<video|m3u8|\.mp4/i.test(h),
      }));
      return { message: "st=" + r.status + " ck=" + Object.keys(r.cookies || {}).length + " hl=" + h.length + " f=" + found.length };
    } catch (e) {
      kino.storage.set("dump", JSON.stringify({ error: String((e && e.message) || e) }));
      return { message: "ERR " + String((e && e.message) || e).slice(0, 80) };
    }
  }
  if (key === "estado") {
    return { message: "keys=" + kino.storage.keys().join(",") };
  }
  if (key !== "leer") return null;
  const s = kino.storage.get("dump") || '{"error":"sin volcado"}';
  const set = {};
  for (let i = 0; i < 8; i++) set["d" + i] = s.slice(i * 480, (i + 1) * 480);
  return { message: "len " + s.length, setSettings: set };
}