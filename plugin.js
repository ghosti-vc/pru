// arregla_dex.js
const fs = require("fs"), crypto = require("crypto");
const b = fs.readFileSync("wyccwfx.dex");
function adler32(buf) {
  let a = 1, s = 0;
  for (let i = 0; i < buf.length; i++) { a = (a + buf[i]) % 65521; s = (s + a) % 65521; }
  return ((s << 16) | a) >>> 0;
}
b.writeUInt32LE(adler32(b.subarray(12)), 8);
crypto.createHash("sha1").update(b.subarray(32)).digest().copy(b, 12);
fs.writeFileSync("wyccwfx_fix.dex", b);
console.log("listo", b.length);