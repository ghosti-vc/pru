const BASE = "https://kinora.com.co";
const WATCH = BASE + "/peliculas/la-odisea/watch";
const GUESS = ["kinora_media", "kinora_media_visit", "cf_clearance"];
const ITEM = { id: "probe", ref: "probe", title: "Sonda Kinora", kind: "movie", poster: BASE + "/assets/og-kinora.jpg", overview: "Reproduce y captura el HTML." };
export async function search() { return [ITEM]; }
export async function home() { return [{ id: "sonda", title: "Sonda", items: [ITEM] }]; }
export async function resolve() { return null; }
export async function action(key) {
  if (key === "abrir") {
    try {
      const r = await kino.visualBrowser.open({
        url: WATCH, title: "Verifica, elige idioma, espera y Listo", timeoutMs: 240000,
        collect: { cookies: GUESS, html: true },
      });
      const h = String(r.html || "");
      const urls = Array.from(new Set(h.match(/https?:\/\/[^"'\\\s]{10,200}/g) || []))
        .filter((u) => /\.(jpg|jpeg|png|m3u8|mp4|ts)(\?|$)|segment|seg-|\/hls\//i.test(u)).slice(0, 12);
      const vids = (h.match(/<video[^>]{0,300}>/gi) || []).slice(0, 3);
      const srcs = (h.match(/<source[^>]{0,200}>/gi) || []).slice(0, 3);
      kino.storage.set("dump", JSON.stringify({
        st: r.status, hl: h.length, hasVideo: /<video/i.test(h),
        urls, vids, srcs,
        ck: Object.keys(r.cookies || {}).map((n) => n + "=" + String(r.cookies[n]).slice(0, 30)),
      }));
      return { message: "st=" + r.status + " hl=" + h.length + " u=" + urls.length };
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