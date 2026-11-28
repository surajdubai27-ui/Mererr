"use strict";
/* Minimal SMTP client (no dependency): implicit TLS (SMTP_SECURE=true, usually port 465) or STARTTLS (port 587),
   AUTH PLAIN/LOGIN, UTF-8 subject, multipart text+HTML. Credentials are never sent without TLS unless SMTP_ALLOW_INSECURE=true
   (only meant for a local relay). If SMTP_HOST / SMTP_FROM are not set the mailer reports `configured:false` and sends nothing:
   the app then falls back to logging links (development only) and the UI says so. */
const net = require("net");
const tls = require("tls");
const os = require("os");
const crypto = require("crypto");

function fromEnv(env) {
  env = env || process.env;
  const secure = env.SMTP_SECURE === "true";
  return {
    host: env.SMTP_HOST || "", port: Number(env.SMTP_PORT) || (secure ? 465 : 587), secure,
    user: env.SMTP_USER || "", pass: env.SMTP_PASS || "", from: env.SMTP_FROM || "",
    starttls: env.SMTP_STARTTLS !== "false", allowInsecure: env.SMTP_ALLOW_INSECURE === "true", timeoutMs: Number(env.SMTP_TIMEOUT_MS) || 15000
  };
}
const clean = (s) => String(s == null ? "" : s).replace(/[\r\n\u0000]+/g, " ").trim();
const ADDR_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/;
function parseAddress(s) {                                   // "Name <a@b.c>" or "a@b.c"
  const m = /^(?:(.*?)\s*)?<([^<>]+)>$/.exec(clean(s));
  const addr = (m ? m[2] : clean(s)).trim(), name = m && m[1] ? m[1].replace(/^"|"$/g, "") : "";
  return ADDR_RE.test(addr) ? { addr, name } : null;
}
const encWord = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : "=?UTF-8?B?" + Buffer.from(s, "utf8").toString("base64") + "?=");
const b64Lines = (s) => Buffer.from(s, "utf8").toString("base64").replace(/(.{76})/g, "$1\r\n");

function buildMessage(conf, msg, from, to) {
  const boundary = "pitara_" + crypto.randomBytes(12).toString("hex"), domain = from.addr.split("@")[1];
  const fromHdr = from.name ? encWord(from.name) + " <" + from.addr + ">" : from.addr;
  const head = [
    "From: " + fromHdr, "To: " + to.addr, "Subject: " + encWord(clean(msg.subject)), "Date: " + new Date().toUTCString(),
    "Message-ID: <" + crypto.randomBytes(12).toString("hex") + "@" + domain + ">", "MIME-Version: 1.0", "Auto-Submitted: auto-generated",
    msg.html ? 'Content-Type: multipart/alternative; boundary="' + boundary + '"' : "Content-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64"
  ].join("\r\n");
  let body;
  if (msg.html) body = "--" + boundary + "\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" + b64Lines(msg.text || "") +
    "\r\n--" + boundary + "\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" + b64Lines(msg.html) + "\r\n--" + boundary + "--";
  else body = b64Lines(msg.text || "");
  return (head + "\r\n\r\n" + body).replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..");   // dot-stuffing
}

/* one connection = line/reply reader + writer; replaced after STARTTLS */
function conn(socket, timeoutMs) {
  let buf = "", cur = [], replies = [], waiter = null, error = null;
  const flush = () => { while (waiter && replies.length) { const w = waiter; waiter = null; w.resolve(replies.shift()); } if (waiter && error) { const w = waiter; waiter = null; w.reject(error); } };
  socket.setTimeout(timeoutMs, () => { error = new Error("smtp_timeout"); socket.destroy(); flush(); });
  socket.on("data", (d) => {
    buf += d.toString("utf8");
    let i;
    while ((i = buf.indexOf("\r\n")) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 2); cur.push(line);
      const m = /^(\d{3})([ -]|$)/.exec(line);
      if (m && m[2] !== "-") { replies.push({ code: Number(m[1]), text: cur.join("\n") }); cur = []; }
    }
    flush();
  });
  socket.on("error", (e) => { error = error || e; flush(); });
  socket.on("close", () => { error = error || new Error("smtp_closed"); flush(); });
  return {
    socket, encrypted: socket instanceof tls.TLSSocket,
    read: () => new Promise((resolve, reject) => { if (replies.length) return resolve(replies.shift()); if (error) return reject(error); waiter = { resolve, reject }; }),
    write: (s) => new Promise((resolve, reject) => socket.write(s, (e) => (e ? reject(e) : resolve()))),
    close: () => { try { socket.end(); socket.destroy(); } catch (e) { /* already closed */ } }
  };
}

function createMailer(conf) {
  conf = Object.assign({}, fromEnv(), conf || {});
  const from = parseAddress(conf.from);
  const configured = !!(conf.host && from);
  const connect = () => new Promise((resolve, reject) => {
    const opts = { host: conf.host, port: conf.port };
    const s = conf.secure ? tls.connect(Object.assign({ servername: conf.host }, opts), () => resolve(s)) : net.connect(opts, () => resolve(s));
    s.once("error", reject);
  });
  async function deliver(msg) {
    const to = parseAddress(msg.to);
    if (!to) return { sent: false, reason: "bad_recipient" };
    let c = conn(await connect(), conf.timeoutMs);
    const expect = async (codes, line) => {
      if (line) await c.write(line + "\r\n");
      const r = await c.read();
      if (!codes.includes(r.code)) throw new Error("smtp_" + r.code + ": " + r.text.split("\n")[0].slice(0, 120));
      return r;
    };
    try {
      await expect([220]);
      let ehlo = await expect([250], "EHLO " + (os.hostname() || "localhost").replace(/[^A-Za-z0-9.-]/g, ""));
      if (!conf.secure && conf.starttls && /STARTTLS/i.test(ehlo.text)) {
        await expect([220], "STARTTLS");
        const up = tls.connect({ socket: c.socket, servername: conf.host });
        await new Promise((res, rej) => { up.once("secureConnect", res); up.once("error", rej); });
        c = conn(up, conf.timeoutMs);
        ehlo = await expect([250], "EHLO " + (os.hostname() || "localhost").replace(/[^A-Za-z0-9.-]/g, ""));
      }
      if (conf.user) {
        if (!c.encrypted && !conf.allowInsecure) throw new Error("smtp_refusing_plaintext_auth");
        try { await expect([235], "AUTH PLAIN " + Buffer.from("\0" + conf.user + "\0" + conf.pass).toString("base64")); }
        catch (e) {
          if (!/AUTH[ =].*LOGIN/i.test(ehlo.text) || /smtp_535/.test(e.message)) throw e;
          await expect([334], "AUTH LOGIN"); await expect([334], Buffer.from(conf.user).toString("base64")); await expect([235], Buffer.from(conf.pass).toString("base64"));
        }
      }
      await expect([250], "MAIL FROM:<" + from.addr + ">");
      await expect([250, 251], "RCPT TO:<" + to.addr + ">");
      await expect([354], "DATA");
      await expect([250], buildMessage(conf, msg, from, to) + "\r\n.");
      try { await c.write("QUIT\r\n"); } catch (e) { /* ignore */ }
      return { sent: true };
    } finally { c.close(); }
  }
  return {
    configured,
    describe: () => ({ configured, host: configured ? conf.host : null, port: configured ? conf.port : null, secure: conf.secure, from: configured ? from.addr : null, auth: !!conf.user }),
    /* Never throws: returns { sent:true } or { sent:false, reason }. */
    send: async (msg) => {
      if (!configured) return { sent: false, reason: "smtp_not_configured" };
      try { return await deliver(msg); } catch (e) { return { sent: false, reason: String(e && e.message || e).slice(0, 200) }; }
    }
  };
}
module.exports = { createMailer, fromEnv, parseAddress, buildMessage };
