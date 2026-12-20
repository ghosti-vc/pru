const BASE = "https://kinora.com.co";
const WATCH = BASE + "/peliculas/la-odisea/watch";
const GUESS = ["kinora_media", "kinora_media_visit", "cf_clearance", "__cf_bm", "kinora_session"];
const ITEM = { id: "probe", ref: "probe", title: "Sonda Kinora", kind: "movie", poster: BASE + "/assets/og-kinora.jpg", overview: "Verifica y prueba bootstrap+stream." };
export async function search() { return [ITEM]; }
export async function home() { return [{ id: "sonda", title: "Sonda", items: [ITEM] }]; }
export async function resolve() { return null; }

function hdrs(ck, ua) {
  const h = {
    "User-Agent": ua, "Referer": WATCH, "Origin": BASE,
    "Accept": "*/*", "Accept-Language": "es-CO,es;q=0.9",
    "sec-ch-ua": '"Android WebView";v="159", "Not/A)Brand";v="8", "Chromium";v="159"',
    "sec-ch-ua-mobile": "?1", "sec-ch-ua-platform": '"Android"',
    "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty",
  };
  if (ck) h.Cookie = ck;
  return h;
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
      const ua = r.userAgent || "Mozilla/5.0 (Linux; Android 12; SM-G970U1 Build/SP1A.210812.016) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.58 Mobile Safari/537.36";
      const b1 = await kino.fetch(BASE + "/api/session/bootstrap", { method: "POST", headers: hdrs(cookie, ua), cookies: true });
      const bb = b1.text().slice(0, 240);
      let hdr = "";
      try {
        const h = (JSON.parse(bb) || {}).challenge || "";
        if (h) hdr = h + "." + (await kino.crypto.hash("sha256", h, { outputEncoding: "hex" }));
      } catch (e) {}
      let stream = { s: 0, b: "sin challenge" };
      if (hdr) {
        const r2 = await kino.fetch(BASE + "/api/stream?id=1306519&media=movie&audio=sub&ui_lang=es-MX", {
          headers: Object.assign(hdrs(null, ua), { "X-Kinora-Media": hdr }), cookies: true,
        });
        stream = { s: r2.status, b: r2.text().slice(0, 300) };
      }
      kino.storage.set("dump", JSON.stringify({
        st: r.status, names: Object.keys(ck),
        ck: Object.keys(ck).map((n) => n + "=" + ck[n]),
        boot: { s: b1.status, b: bb }, hdr: hdr.slice(0, 20), stream,
      }));
      return { message: "boot=" + b1.status + " stream=" + stream.s };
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