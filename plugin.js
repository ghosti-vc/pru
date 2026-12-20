// Sonda Kinora: la captura corre en resolve (único ámbito permitido) y guarda el volcado.
const BASE = "https://kinora.com.co";

export async function search() {
  return [{
    id: "probe",
    ref: "probe",
    title: "Sonda Kinora (dale play)",
    kind: "movie",
    overview: "Captura la cookie de visita y prueba los endpoints.",
  }];
}

async function api(path, cookie, ua) {
  try {
    const r = await kino.fetch(BASE + path, {
      headers: {
        "Cookie": cookie,
        "User-Agent": ua,
        "Accept": "application/json",
        "Referer": BASE + "/",
        "Origin": BASE,
      },
      cookies: false,
    });
    return { s: r.status, b: r.text().slice(0, 260) };
  } catch (e) {
    return { s: 0, b: "ERR " + String((e && e.message) || e).slice(0, 120) };
  }
}

export async function resolve() {
  let out;
  try {
    const cap = await kino.browser.capture(BASE + "/", {
      timeoutMs: 25000,
      captureAll: true,
      match: "/api/",
      alsoMatch: ["site/verify", "session/bootstrap", "challenge"],
      returnCookiesOnTimeout: true,
    });
    const ck = cap.cookies || {};
    const names = Object.keys(ck);
    const cookie = names.map((n) => n + "=" + ck[n]).join("; ");
    const ua = cap.userAgent || "";
    out = {
      ua: ua.slice(0, 90),
      names,
      lens: names.map((n) => n + ":" + String(ck[n]).length),
      finalUrl: cap.finalUrl,
      timedOut: !!cap.timedOut,
      reqs: (cap.requests || []).map((q) => q.method + " " + q.url).slice(0, 6),
      gate: await api("/api/site/gate", cookie, ua),
      home: await api("/api/home", cookie, ua),
      search: await api("/api/search?q=duna&ui_lang=es-MX", cookie, ua),
    };
  } catch (e) {
    out = { error: String((e && e.message) || e) };
  }
  kino.storage.set("dump", JSON.stringify(out));
  return null;
}

export async function action(key) {
  if (key === "limpiar") {
    kino.storage.remove("dump");
    const set = {};
    for (let i = 0; i < 8; i++) set["d" + i] = "";
    return { message: "limpio", setSettings: set };
  }
  if (key !== "leer") return null;
  const s = kino.storage.get("dump") || '{"error":"sin volcado"}';
  const set = {};
  for (let i = 0; i < 8; i++) set["d" + i] = s.slice(i * 480, (i + 1) * 480);
  return { message: "len " + s.length, setSettings: set };
}