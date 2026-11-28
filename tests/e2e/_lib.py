"""Shared helpers for the Playwright smoke test (python3 -m playwright, chromium)."""
import struct, zlib, json

def png(w, h):
    def chunk(t, d):
        c = struct.pack(">I", len(d)) + t + d
        return c + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 0, 0, 0, 0)
    raw = b"".join(b"\x00" + bytes([(x * 7 + y * 3) % 256 for x in range(w)]) for y in range(h))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")

def call(page, method, url, body=None):
    """fetch() inside the page so the browser session cookie is used."""
    return page.evaluate("""async ([m,u,b]) => { const r = await fetch(u,{method:m,credentials:'same-origin',headers:Object.assign({'X-Requested-With':'pitara'}, b===null?{}:{'Content-Type':'application/json'}),body:b===null?undefined:JSON.stringify(b)}); let d={}; try{d=await r.json()}catch(e){} return {status:r.status,data:d}; }""", [method, url, body])

def upload(page, url, data: bytes, ctype="application/octet-stream"):
    return page.evaluate("""async ([u,arr,ct]) => { const r = await fetch(u,{method:'PUT',credentials:'same-origin',headers:{'X-Requested-With':'pitara','Content-Type':ct},body:new Uint8Array(arr)}); let d={}; try{d=await r.json()}catch(e){} return {status:r.status,data:d}; }""", [url, list(data), ctype])

def no_hscroll(page):
    return page.evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1")
