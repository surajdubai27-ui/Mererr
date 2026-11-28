"use strict";
const fs = require("fs");
const EXTS = [".apk", ".zip", ".exe", ".msi", ".dmg", ".deb", ".appimage"];
const VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,31}$/;
const ABIS = ["arm64-v8a", "armeabi-v7a", "x86", "x86_64"];

/* Structural APK check without dependencies: valid ZIP central directory + AndroidManifest.xml + code/resources.
   Also reports which native-library ABIs are really inside (lib/<abi>/). It does NOT prove the app is safe. */
function inspectApk(file) {
  const fd = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(fd).size;
    if (size < 100) return null;
    const head = Buffer.alloc(4); fs.readSync(fd, head, 0, 4, 0);
    if (head.readUInt32LE(0) !== 0x04034b50) return null;
    const tailLen = Math.min(size, 65557), tail = Buffer.alloc(tailLen);
    fs.readSync(fd, tail, 0, tailLen, size - tailLen);
    let e = -1;
    for (let i = tailLen - 22; i >= 0; i--) if (tail.readUInt32LE(i) === 0x06054b50) { e = i; break; }
    if (e < 0) return null;
    const total = tail.readUInt16LE(e + 10), cdSize = tail.readUInt32LE(e + 12), cdOff = tail.readUInt32LE(e + 16);
    if (total === 0 || total === 0xffff || cdSize > 16 * 1024 * 1024 || cdOff + cdSize > size) return null;
    const cd = Buffer.alloc(cdSize); fs.readSync(fd, cd, 0, cdSize, cdOff);
    const names = []; let p = 0;
    while (p + 46 <= cdSize && names.length < total) {
      if (cd.readUInt32LE(p) !== 0x02014b50) return null;
      const nl = cd.readUInt16LE(p + 28), el = cd.readUInt16LE(p + 30), cl = cd.readUInt16LE(p + 32);
      names.push(cd.toString("utf8", p + 46, p + 46 + nl)); p += 46 + nl + el + cl;
    }
    if (names.length !== total || !names.includes("AndroidManifest.xml")) return null;
    if (!names.some((n) => /^classes\d*\.dex$/.test(n)) && !names.includes("resources.arsc")) return null;
    return { abis: [...new Set(names.map((n) => (n.match(/^lib\/([^/]+)\//) || [])[1]).filter(Boolean))] };
  } finally { fs.closeSync(fd); }
}

module.exports = { inspectApk, EXTS, VERSION_RE, ABIS };
