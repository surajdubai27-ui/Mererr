"use strict";
/* Image validation from real bytes (never from the file name or the client's Content-Type).
   Only PNG and JPEG are accepted. SVG/HTML/GIF/WebP and truncated or corrupt files are rejected, because SVG can carry
   script and the others are not needed. Returns { mime, ext, width, height } or null. */
const zlib = require("zlib");
const MAX_SIDE = 8192;
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngInfo(b) {
  if (b.length < 45 || !b.subarray(0, 8).equals(PNG_SIG)) return null;
  let p = 8, width = 0, height = 0, sawIdat = false, first = true;
  while (p + 12 <= b.length) {
    const len = b.readUInt32BE(p), type = b.toString("latin1", p + 4, p + 8), end = p + 12 + len;
    if (end > b.length) return null;                                   // truncated chunk
    if (first) { if (type !== "IHDR" || len !== 13) return null; width = b.readUInt32BE(p + 8); height = b.readUInt32BE(p + 12); first = false; }
    if (typeof zlib.crc32 === "function" && (zlib.crc32(b.subarray(p + 4, p + 8 + len)) >>> 0) !== b.readUInt32BE(p + 8 + len)) return null;   // corrupt chunk
    if (type === "IDAT") sawIdat = true;
    if (type === "IEND") return end === b.length && sawIdat && width > 0 && height > 0 && width <= MAX_SIDE && height <= MAX_SIDE ? { mime: "image/png", ext: "png", width, height } : null;
    p = end;
  }
  return null;                                                         // no IEND: truncated
}

function jpegInfo(b) {
  if (b.length < 20 || b[0] !== 0xff || b[1] !== 0xd8 || b[b.length - 2] !== 0xff || b[b.length - 1] !== 0xd9) return null;   // SOI … EOI
  let p = 2;
  while (p + 4 <= b.length) {
    if (b[p] !== 0xff) return null;
    let m = b[p + 1];
    if (m === 0xff) { p++; continue; }                                 // fill byte
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { p += 2; continue; }
    const len = b.readUInt16BE(p + 2);
    if (len < 2 || p + 2 + len > b.length) return null;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      if (len < 8) return null;
      const height = b.readUInt16BE(p + 5), width = b.readUInt16BE(p + 7);
      return width > 0 && height > 0 && width <= MAX_SIDE && height <= MAX_SIDE ? { mime: "image/jpeg", ext: "jpg", width, height } : null;
    }
    if (m === 0xda) return null;                                       // scan reached without a frame header
    p += 2 + len;
  }
  return null;
}

function imageInfo(buf) {
  if (!Buffer.isBuffer(buf)) return null;
  try { return pngInfo(buf) || jpegInfo(buf); } catch (e) { return null; }
}
module.exports = { imageInfo };
