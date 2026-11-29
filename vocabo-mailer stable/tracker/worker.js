// Vocabo Mailer — Cloud worker v3 (Cloudflare Worker + D1, free tier)
//
// Public (used inside emails):
//   GET  /o/<c>/<r>/<sig>.gif       open pixel
//   GET  /c/<c>/<r>/<sig>?u=URL     click redirect (signed)
//   GET  /u/<c>/<r>/<sig>           unsubscribe page   · POST = one-click unsubscribe
//   GET  /i/<id>                    hosted image
// Private (Authorization: Bearer SECRET):
//   GET  /health                    → { ok, version, features }
//   GET  /stats?c=<campaign>        → open / click / unsubscribe rows
//   POST /sync/push                 { docs:[{key,value,updated,deleted}] }
//   GET  /sync/pull?since=<ms>      → { docs, now }
//   POST /img                       raw image body → { url }
//   POST /notify                    { token, chat, text } → Telegram
//   POST /smtp/save                 { id, host, port, secure, user, pass } → stores credentials encrypted
//   POST /smtp/test                 { id } → logs in to the SMTP server and reports problems
//   POST /smtp/send                 { id, from, to, raw } → relays one email (raw MIME) over SMTP
//   POST /smtp/delete               { id }
//
// Bindings: DB (D1 database) · SECRET (secret text) · optional BRAND (text, default "Vocabo")

import { connect } from 'cloudflare:sockets';

const VERSION = 3;
const GIF = Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'), (c) => c.charCodeAt(0));
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
let ready = false;

async function ensureTables(env) {
  if (ready) return;
  await env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS events (c TEXT NOT NULL, r INTEGER NOT NULL, type TEXT NOT NULL, url TEXT, ts INTEGER NOT NULL, ua TEXT)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_events_c ON events (c)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS docs (key TEXT PRIMARY KEY, value TEXT, updated INTEGER NOT NULL, deleted INTEGER DEFAULT 0, rcv INTEGER NOT NULL DEFAULT 0)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_docs_rcv ON docs (rcv)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS images (id TEXT PRIMARY KEY, type TEXT, data TEXT, created INTEGER)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, data TEXT NOT NULL, updated INTEGER NOT NULL)'),
  ]);
  ready = true;
}

export async function sign(secret, data) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
  return [...new Uint8Array(sig)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function log(env, c, r, type, url, req) {
  await ensureTables(env);
  await env.DB.prepare('INSERT INTO events (c, r, type, url, ts, ua) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(c, r, type, url, Date.now(), (req.headers.get('user-agent') || '').slice(0, 200))
    .run();
}

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...CORS } });
const authed = (req, env) => env.SECRET && req.headers.get('authorization') === `Bearer ${env.SECRET}`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function page(title, body, brand) {
  return new Response(`<!DOCTYPE html><html lang="bn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>
body{margin:0;background:#f4f6f5;font-family:'Noto Sans Bengali','Hind Siliguri',system-ui,-apple-system,Segoe UI,Arial,sans-serif;color:#15201b;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:20px;box-sizing:border-box}
.card{background:#fff;border-radius:16px;box-shadow:0 10px 40px rgba(0,0,0,.08);padding:36px 32px;max-width:440px;width:100%;text-align:center}
.brand{font:700 24px Arial,sans-serif;margin-bottom:22px}.brand b{color:#06703f}
h1{font-size:21px;margin:0 0 10px}p{color:#5b6a63;line-height:1.7;margin:0 0 22px}
button{background:#06703f;color:#fff;border:0;border-radius:999px;padding:13px 28px;font-weight:600;font-size:16px;cursor:pointer;font-family:inherit}
button:hover{background:#055c34}.ok{width:56px;height:56px;border-radius:50%;background:#e8f4ee;color:#06703f;display:flex;align-items:center;justify-content:center;font-size:28px;margin:0 auto 16px}
</style></head><body><div class="card"><div class="brand"><b>${esc(brand[0] || '')}</b>${esc(brand.slice(1))}</div>${body}</div></body></html>`,
  { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesToB64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const parts = url.pathname.split('/').filter(Boolean);
    const brand = env.BRAND || 'Vocabo';
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });

    // ---------- open pixel ----------
    if (parts[0] === 'o' && parts.length === 4) {
      const [, c, rs, sigGif] = parts;
      const r = parseInt(rs, 10);
      if (env.SECRET && Number.isFinite(r) && sigGif.replace(/\.gif$/, '') === (await sign(env.SECRET, `${c}.${r}.`))) {
        ctx.waitUntil(log(env, c, r, 'open', null, req).catch(() => {}));
      }
      return new Response(GIF, { headers: { 'Content-Type': 'image/gif', 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0, private', Pragma: 'no-cache', Expires: '0' } });
    }

    // ---------- click redirect ----------
    if (parts[0] === 'c' && parts.length === 4) {
      const [, c, rs, sig] = parts;
      const r = parseInt(rs, 10);
      const target = url.searchParams.get('u') || '';
      if (!/^https?:\/\//i.test(target) || !env.SECRET || sig !== (await sign(env.SECRET, `${c}.${r}.${target}`))) {
        return new Response('This link is invalid or has expired.', { status: 400 });
      }
      ctx.waitUntil(log(env, c, r, 'click', target, req).catch(() => {}));
      return Response.redirect(target, 302);
    }

    // ---------- unsubscribe ----------
    if (parts[0] === 'u' && parts.length === 4) {
      const [, c, rs, sig] = parts;
      const r = parseInt(rs, 10);
      if (!env.SECRET || !Number.isFinite(r) || sig !== (await sign(env.SECRET, `${c}.${r}.unsub`))) {
        return page('Invalid link', '<h1>লিংকটি সঠিক নয়</h1><p>This unsubscribe link is invalid.</p>', brand);
      }
      if (req.method === 'POST') {
        await log(env, c, r, 'unsub', null, req);
        const ct = req.headers.get('content-type') || '';
        // RFC 8058 one-click (from Gmail's button) just needs a 200
        if (!ct.includes('form') || (await req.clone().text()).includes('List-Unsubscribe=One-Click')) return new Response('OK');
        return page('Unsubscribed', '<div class="ok">✓</div><h1>আনসাবস্ক্রাইব সম্পন্ন হয়েছে</h1><p>আপনি আর এই ধরনের ইমেইল পাবেন না।<br>You have been unsubscribed.</p>', brand);
      }
      return page('Unsubscribe', `<h1>ইমেইল পাওয়া বন্ধ করতে চান?</h1><p>নিচের বাটনে ক্লিক করলে আপনি আর ${esc(brand)}-এর এই ধরনের ইমেইল পাবেন না।<br><span style="font-size:14px">Click below to stop receiving these emails.</span></p>
        <form method="POST"><input type="hidden" name="confirm" value="1"><button type="submit">Unsubscribe করুন</button></form>`, brand);
    }

    // ---------- hosted images ----------
    if (parts[0] === 'i' && parts.length === 2) {
      await ensureTables(env);
      const id = parts[1].replace(/\.\w+$/, '');
      const row = await env.DB.prepare('SELECT type, data FROM images WHERE id = ?').bind(id).first();
      if (!row) return new Response('Not found', { status: 404 });
      return new Response(b64ToBytes(row.data), { headers: { 'Content-Type': row.type, 'Cache-Control': 'public, max-age=31536000, immutable', ...CORS } });
    }

    // ---------- private API ----------
    if (!authed(req, env)) {
      if (['/health', '/stats', '/sync/push', '/sync/pull', '/img', '/notify'].includes(url.pathname) || url.pathname.startsWith('/smtp/')) return json({ ok: false, error: 'Wrong secret' }, 401);
      return new Response(`${brand} Mailer cloud is running (v${VERSION}).`, { headers: CORS });
    }
    await ensureTables(env);

    if (url.pathname === '/health') return json({ ok: true, version: VERSION, features: ['tracking', 'unsubscribe', 'sync', 'images', 'notify', 'smtp'] });

    if (url.pathname === '/stats') {
      const c = url.searchParams.get('c');
      if (!c) return json({ ok: false, error: 'Missing c' }, 400);
      const { results } = await env.DB.prepare(
        'SELECT r, type, url, MIN(ts) AS first, MAX(ts) AS last, COUNT(*) AS n FROM events WHERE c = ? GROUP BY r, type, url'
      ).bind(c).all();
      return json({ ok: true, rows: results });
    }

    if (url.pathname === '/sync/push' && req.method === 'POST') {
      const { docs = [] } = await req.json();
      const now = Date.now();
      const stmts = docs.slice(0, 200).map((d) =>
        env.DB.prepare(`INSERT INTO docs (key, value, updated, deleted, rcv) VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated = excluded.updated, deleted = excluded.deleted, rcv = excluded.rcv
          WHERE excluded.updated >= docs.updated`).bind(String(d.key), d.deleted ? null : JSON.stringify(d.value), Number(d.updated) || now, d.deleted ? 1 : 0, now)
      );
      if (stmts.length) await env.DB.batch(stmts);
      return json({ ok: true, saved: stmts.length });
    }

    if (url.pathname === '/sync/pull') {
      const since = Number(url.searchParams.get('since')) || 0;
      const { results } = await env.DB.prepare('SELECT key, value, updated, deleted, rcv FROM docs WHERE rcv > ? ORDER BY rcv LIMIT 200').bind(since).all();
      const cursor = results.length ? results[results.length - 1].rcv : since;
      return json({ ok: true, cursor, more: results.length === 200, docs: results.map((d) => ({ key: d.key, updated: d.updated, deleted: !!d.deleted, value: d.value ? JSON.parse(d.value) : null })) });
    }

    if (url.pathname === '/img' && req.method === 'POST') {
      const type = (req.headers.get('content-type') || 'image/png').split(';')[0];
      if (!/^image\/(png|jpeg|gif|webp)$/.test(type)) return json({ ok: false, error: 'Only PNG, JPG, GIF or WebP' }, 400);
      const bytes = new Uint8Array(await req.arrayBuffer());
      if (bytes.length > 1400000) return json({ ok: false, error: 'Image too large (max ~1.4 MB)' }, 400);
      const id = crypto.randomUUID().replace(/-/g, '').slice(0, 20);
      await env.DB.prepare('INSERT INTO images (id, type, data, created) VALUES (?, ?, ?, ?)').bind(id, type, bytesToB64(bytes), Date.now()).run();
      const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }[type];
      return json({ ok: true, url: `${url.origin}/i/${id}.${ext}` });
    }

    if (url.pathname === '/notify' && req.method === 'POST') {
      const { token, chat, text } = await req.json();
      if (!token || !chat) return json({ ok: false, error: 'Missing Telegram token or chat id' }, 400);
      const tg = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chat, text: String(text || '').slice(0, 3500), disable_web_page_preview: true }),
      });
      const data = await tg.json().catch(() => ({}));
      return json({ ok: !!data.ok, error: data.ok ? undefined : data.description || 'Telegram error' }, data.ok ? 200 : 400);
    }

    if (url.pathname.startsWith('/smtp/') && req.method === 'POST') {
      const body = await req.json().catch(() => ({}));
      const id = String(body.id || '').slice(0, 80);
      if (!id) return json({ ok: false, error: 'Missing account id' }, 400);

      if (url.pathname === '/smtp/save') {
        const old = await loadAccount(env, id).catch(() => null);
        const acc = {
          host: String(body.host || '').trim(), port: Number(body.port) || 465, secure: body.secure || 'ssl',
          user: String(body.user || '').trim(), pass: body.pass ? String(body.pass) : old?.pass || '',
        };
        if (!acc.host || !acc.user || !acc.pass) return json({ ok: false, error: 'Host, username and password are required' }, 400);
        await env.DB.prepare('INSERT INTO accounts (id, data, updated) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated = excluded.updated')
          .bind(id, await encrypt(env.SECRET, JSON.stringify(acc)), Date.now()).run();
        return json({ ok: true });
      }
      if (url.pathname === '/smtp/delete') {
        await env.DB.prepare('DELETE FROM accounts WHERE id = ?').bind(id).run();
        return json({ ok: true });
      }
      const acc = await loadAccount(env, id).catch(() => null);
      if (!acc) return json({ ok: false, kind: 'config', error: 'This sending account is not saved in the cloud (or the SECRET changed). Edit the account and enter the password again.' }, 404);
      if (url.pathname === '/smtp/test') {
        const r = await smtpSend({ ...acc, test: true });
        return json(r, r.ok ? 200 : 400);
      }
      if (url.pathname === '/smtp/send') {
        const to = [].concat(body.to || []).map(String).filter(Boolean);
        if (!to.length || !body.from || !body.raw) return json({ ok: false, error: 'Missing from / to / raw' }, 400);
        const r = await smtpSend({ ...acc, from: String(body.from), to, raw: String(body.raw) });
        return json(r, r.ok ? 200 : 400);
      }
    }

    return json({ ok: false, error: 'Not found' }, 404);
  },
};

// ================= encrypted account store =================
async function aesKey(secret) {
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${secret}|vocabo-smtp-v1`));
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}
async function encrypt(secret, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(secret), new TextEncoder().encode(text)));
  const all = new Uint8Array(iv.length + ct.length);
  all.set(iv); all.set(ct, iv.length);
  return bytesToB64(all);
}
async function decrypt(secret, b64) {
  const all = b64ToBytes(b64);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, await aesKey(secret), all.slice(12));
  return new TextDecoder().decode(pt);
}
async function loadAccount(env, id) {
  await ensureTables(env);
  const row = await env.DB.prepare('SELECT data FROM accounts WHERE id = ?').bind(id).first();
  return row ? JSON.parse(await decrypt(env.SECRET, row.data)) : null;
}

// ================= minimal SMTP client (ports 465 / 587; port 25 is blocked on Workers) =================
class SmtpError extends Error {
  constructor(code, message, stage) { super(message); this.code = code; this.stage = stage; }
}
const utf8b64 = (s) => bytesToB64(new TextEncoder().encode(s));

class SmtpConn {
  constructor(socket) { this.attach(socket); }
  attach(socket) {
    this.socket = socket;
    this.reader = socket.readable.getReader();
    this.writer = socket.writable.getWriter();
    this.dec = new TextDecoder();
    this.buf = '';
  }
  async read() {
    const lines = [];
    for (;;) {
      let i;
      while ((i = this.buf.indexOf('\n')) < 0) {
        const { value, done } = await this.reader.read();
        if (done) throw new SmtpError(0, 'The mail server closed the connection', 'read');
        this.buf += this.dec.decode(value, { stream: true });
      }
      const line = this.buf.slice(0, i).replace(/\r$/, '');
      this.buf = this.buf.slice(i + 1);
      lines.push(line);
      if (/^\d{3}(?: |$)/.test(line)) return { code: Number(line.slice(0, 3)), text: lines.map((l) => l.slice(4)).join('\n') };
    }
  }
  async send(data, expect, stage) {
    await this.writer.write(new TextEncoder().encode(data));
    const r = await this.read();
    if (expect && !expect.includes(r.code)) throw new SmtpError(r.code, r.text, stage);
    return r;
  }
  cmd(line, expect, stage) { return this.send(line + '\r\n', expect, stage || line.split(' ')[0]); }
  async upgrade() {
    this.reader.releaseLock();
    this.writer.releaseLock();
    this.attach(this.socket.startTls());
  }
}

function classifySmtp(e) {
  const code = e.code || 0, stage = e.stage || '', msg = String(e.message || e);
  if (stage === 'AUTH' || [530, 534, 535].includes(code)) return { kind: 'auth', error: `Login failed — check the username and password (${code} ${msg})` };
  if (stage === 'RCPT' && code >= 500) return { kind: 'invalid_recipient', error: `Recipient rejected: ${code} ${msg}` };
  if (code >= 400 && code < 500) return { kind: 'rate', error: `Server is busy or limiting you — will retry (${code} ${msg})` };
  if (stage === 'DATA' && code >= 500) return { kind: 'rejected', error: `Message rejected by the server: ${code} ${msg}` };
  if (code >= 500) return { kind: 'rejected', error: `${code} ${msg}` };
  if (/timed out|timeout/i.test(msg)) return { kind: 'network', error: 'The mail server did not answer in time — check host and port' };
  if (/STARTTLS/i.test(msg)) return { kind: 'config', error: msg };
  return { kind: 'network', error: `Could not talk to the mail server: ${msg}. Check host, port and security setting.` };
}

export async function smtpSend({ host, port, secure, user, pass, from, to = [], raw, test = false }, connectFn = connect) {
  const p = Number(port) || 465;
  const mode = secure === 'none' ? 'off' : secure === 'starttls' || (p === 587 && secure !== 'ssl') ? 'starttls' : 'on';
  let socket, tid;
  const timer = new Promise((_, rej) => { tid = setTimeout(() => rej(new SmtpError(0, 'timed out', 'connect')), 25000); });
  const work = (async () => {
    socket = connectFn({ hostname: host, port: p }, { secureTransport: mode, allowHalfOpen: false });
    const c = new SmtpConn(socket);
    const hello = await c.read();
    if (hello.code !== 220) throw new SmtpError(hello.code, hello.text, 'greeting');
    let ehlo = await c.cmd('EHLO vocabo-mailer', [250]);
    if (mode === 'starttls') {
      if (!/STARTTLS/i.test(ehlo.text)) throw new SmtpError(0, 'This server/port does not offer STARTTLS — try port 465 with SSL', 'STARTTLS');
      await c.cmd('STARTTLS', [220]);
      await c.upgrade();
      ehlo = await c.cmd('EHLO vocabo-mailer', [250]);
    }
    if (user) {
      const methods = (ehlo.text.match(/AUTH[ =]([^\n]*)/i) || [])[1] || 'PLAIN LOGIN';
      if (/PLAIN/i.test(methods)) await c.cmd('AUTH PLAIN ' + utf8b64(`\u0000${user}\u0000${pass}`), [235], 'AUTH');
      else {
        await c.cmd('AUTH LOGIN', [334], 'AUTH');
        await c.cmd(utf8b64(user), [334], 'AUTH');
        await c.cmd(utf8b64(pass), [235], 'AUTH');
      }
    }
    if (test) {
      await c.cmd('QUIT').catch(() => {});
      return { ok: true, server: hello.text.slice(0, 120) };
    }
    await c.cmd(`MAIL FROM:<${from}>`, [250], 'MAIL');
    for (const t of to) await c.cmd(`RCPT TO:<${t}>`, [250, 251], 'RCPT');
    await c.cmd('DATA', [354], 'DATA');
    let body = raw.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..');
    if (!body.endsWith('\r\n')) body += '\r\n';
    const r = await c.send(body + '.\r\n', [250], 'DATA');
    await c.cmd('QUIT').catch(() => {});
    const id = (r.text.match(/(?:queued as|id=|<)\s*([\w.@<>-]{6,})/i) || [])[1] || '';
    return { ok: true, id, response: r.text.slice(0, 200) };
  })();
  try {
    return await Promise.race([work, timer]);
  } catch (e) {
    return { ok: false, code: e.code || 0, ...classifySmtp(e) };
  } finally {
    clearTimeout(tid);
    try { socket?.close(); } catch {}
  }
}
