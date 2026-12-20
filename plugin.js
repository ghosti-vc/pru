// Sonda: captura la cookie de visita de Kinora y la vuelca en d0..d7.
export async function search() { return []; }
export async function resolve() { return null; }

export async function action(key) {
  if (key !== "go") return null;
  let out;
  try {
    const r = await kino.browser.capture("https://kinora.com.co/", {
      timeoutMs: 25000,
      captureAll: true,
      match: "/api/",
      alsoMatch: ["site/verify", "session/bootstrap", "challenge"],
      returnCookiesOnTimeout: true,
    });
    out = {
      finalUrl: r.finalUrl,
      ua: r.userAgent,
      cookies: r.cookies || {},
      reqs: (r.requests || []).map((q) => q.method + " " + q.url),
      media: (r.media || []).map((m) => m.url),
      timedOut: !!r.timedOut,
    };
  } catch (e) {
    out = { error: String((e && e.message) || e) };
  }
  const s = JSON.stringify(out);
  const set = {};
  for (let i = 0; i < 8; i++) set["d" + i] = s.slice(i * 480, (i + 1) * 480);
  return { message: "len " + s.length, setSettings: set };
}