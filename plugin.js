const BASE = "https://kinora.com.co";
const WATCH = BASE + "/peliculas/la-odisea/watch";
const GUESS = ["kinora_media", "kinora_media_visit", "cf_clearance", "__cf_bm", "kinora_session"];
const ITEM = { id: "probe", ref: "probe", title: "Sonda Kinora", kind: "movie", poster: BASE + "/assets/og-kinora.jpg", overview: "Verifica y prueba bootstrap+stream." };
export async function search() { return [ITEM]; }
export async function home() { return [{ id: "sonda", title: "Sonda", items: [ITEM] }]; }
export async function resolve() { return null; }

async function call(path, ck, method) {
  const r = await kino.fetch(BASE + path, {
    method: method || "GET",
    headers: { "Cookie": ck, "Referer": WATCH, "Accept": "*/*" },
    cookies: false,
  });
  let b = "";
  try { b = r.text().slice(0, 240); } catch (e) { b = "ERR"; }
  return { s: r.status, b };
}

export async function action(key) {
  if (key === "abrir") {
    try {
      const r = await kino.visualBrowser.open({
        url: WATCH, title: "Verifica, play y Listo", timeoutMs: 240000,
        collect: { cookies: GUESS },
      });
      const ck = r.cookies || {};
      const cookie = Object.keys(ck).map((n) => n + "=" + ck[n]).join("; ");
      const boot = await call("/api/session/bootstrap", cookie, "POST");
      let hdr = "";
      try {
        const j = JSON.parse(boot.b);
        const h = j.challenge || "";
        if (h) {
          const d = await kino.crypto.hash("sha256", h, { outputEncoding: "hex" });
          hdr = h + "." + d;
        }
      } catch (e) {}
      let stream = { s: 0, b: "sin challenge" };
      if (hdr) {
        const r2 = await kino.fetch(BASE + "/api/stream?id=1306519&media=movie&audio=sub&ui_lang=es-MX", {
          headers: { "Cookie": cookie, "X-Kinora-Media": hdr, "Referer": WATCH, "Accept": "*/*" },
          cookies: false,
        });
        stream = { s: r2.status, b: r2.text().slice(0, 300) };
      }
      kino.storage.set("dump", JSON.stringify({
        st: r.status, names: Object.keys(ck),
        boot, hdr: hdr.slice(0, 24), stream,
      }));
      return { message: "boot=" + boot.s + " stream=" + stream.s };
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