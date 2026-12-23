// Zero-dependency server: static files, event intake, live views filtered by role, SQLite log.
//   npm start         open demo on this laptop and its Wi-Fi
//   npm run secure    the same, but every screen needs its private link
import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url'; import { randomBytes } from 'node:crypto';
import { seed, clean, reduce, project, sweep, clockNow, SPEED } from '../public/state.js';
import { createAuth, maySee, mayDo } from './auth.js'; import { createSMS } from './sms.js'; import * as ws from './ws.js';

// Older versions of Node have no built-in database. Say that in words, not with a stack trace.
const { DatabaseSync } = await import('node:sqlite').catch(() => { console.error(`Tayaar needs a newer Node: 22.13, 24 or later. This is ${process.version}. Get it at https://nodejs.org`); process.exit(1); });
const root = fileURLToPath(new URL('../public/', import.meta.url));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
export const PAGES = ['/', '/dispatch', '/crew', '/hospital', '/phone', '/family', '/evidence', '/demo'];
const HEADERS = {
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'self'",
};
const SHAPE = 2, KEEP = 6 * 3600e3; // a saved state is picked up again after a restart, unless it is older than this

export function createApp({ db = ':memory:', cityId = process.env.CITY || 'mumbai', speed = SPEED, secret, sms = createSMS({}) } = {}) {
  const J = p => JSON.parse(fs.readFileSync(path.join(root, p)));
  const ctx = { city: J(`city/${cityId}/city.json`), clin: J('clinical.json') };
  const auth = secret ? createAuth(secret) : null, OPEN = ['ops'];

  // ---------- log and saved state ----------
  const sql = new DatabaseSync(db);
  sql.exec(`PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS events(eid TEXT PRIMARY KEY, seq INTEGER, at INTEGER, type TEXT, case_id TEXT, body TEXT);
    CREATE TABLE IF NOT EXISTS saved(id INTEGER PRIMARY KEY CHECK(id=1), at INTEGER, shape TEXT, body TEXT)`);
  const log = sql.prepare('INSERT OR IGNORE INTO events VALUES(?,?,?,?,?,?)'), redact = sql.prepare("UPDATE events SET body='{}' WHERE case_id=?");
  const put = sql.prepare('INSERT OR REPLACE INTO saved VALUES(1,?,?,?)'), shape = cityId + SHAPE;
  const old = sql.prepare('SELECT * FROM saved').get();
  let S = old && old.shape === shape && Date.now() - old.at < KEEP ? JSON.parse(old.body) : seed(ctx.city, ctx.clin, 1000, speed);
  let seq = sql.prepare('SELECT max(seq) m FROM events').get().m || 0, timer = null;
  const now = () => clockNow(S.clock);
  const save = () => { clearTimeout(timer); timer = null; put.run(Date.now(), shape, JSON.stringify(S)); };
  const erase = id => { redact.run(id); save(); }; // at handover the details leave the disk at once, not a second later

  // ---------- live views ----------
  const clients = new Set(), view = (role, id) => project(S, role, id, ctx, now());
  let queued = null;
  const push = () => { timer ??= setTimeout(save, 1000).unref(); queued ??= setTimeout(() => { queued = null; for (const c of clients) c.send(JSON.stringify(view(c.role, c.id))); }, 30); };
  const tick = setInterval(() => { for (const id of sweep(S, now(), ctx)) erase(id); push(); }, 5000); tick.unref();

  // ---------- events ----------
  function accept(raw, who = OPEN) {
    const e = clean(raw, ctx); if (!e || !mayDo(who, e)) return false;
    // Arrival-time beats are frequent and harmless to repeat, so they are not logged.
    if (e.type !== 'case.beat' && !log.run(e.eid, ++seq, Date.now(), e.type, e.case ?? null, JSON.stringify(e)).changes) return false; // sent again after a dead zone
    reduce(S, e, now(), ctx);
    if (e.type === 'case.close') erase(e.case);
    if (sms.on) for (const h in S.sms) for (const m of S.sms[h]) if (!m.me && !m.sent) { m.sent = true; sms.send(h, m.text); }
    return true;
  }
  function reset() { S = seed(ctx.city, ctx.clin, 1000, speed); S.wiped = Date.now(); sql.exec('DELETE FROM events'); save(); push(); }

  // ---------- http ----------
  const zipped = new Map();
  function file(req, res, rel) {
    const f = path.join(root, path.normalize(rel));
    if (!f.startsWith(root) || !fs.existsSync(f) || !fs.statSync(f).isFile()) {
      const person = /text\/html/.test(req.headers.accept || ''); res.writeHead(404, { ...HEADERS, 'content-type': person ? MIME['.html'] : 'text/plain' }); return res.end(person ? fs.readFileSync(path.join(root, '404.html')) : 'Not found');
    }
    const host = /^[\w.:-]+$/.test(req.headers.host || '') ? req.headers.host : 'localhost'; // some browsers do not count a WebSocket to this same server as 'self'
    const ext = path.extname(f), head = { ...HEADERS, 'content-security-policy': `${HEADERS['content-security-policy']}; connect-src 'self' ws://${host} wss://${host}`, 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': 'no-cache' };
    if (/gzip/.test(req.headers['accept-encoding'] || '') && /json|js|css|html|svg/.test(ext)) { // the road graph shrinks to a third
      const k = f + fs.statSync(f).mtimeMs; if (!zipped.has(k)) zipped.set(k, zlib.gzipSync(fs.readFileSync(f)));
      res.writeHead(200, { ...head, 'content-encoding': 'gzip', vary: 'accept-encoding' }); return res.end(zipped.get(k));
    }
    res.writeHead(200, head); fs.createReadStream(f).pipe(res);
  }
  function handle(req, res, u, body) {
    const who = auth ? auth.grants(req) : OPEN, p = u.pathname.replace(/(.)\/+$/, '$1'), post = req.method === 'POST';
    const json = (code, o, more) => { res.writeHead(code, { ...HEADERS, 'content-type': 'application/json', 'cache-control': 'no-store', ...more }); res.end(JSON.stringify(o)); };
    if (p === '/api/info') return json(200, { tayaar: true, city: ctx.city.name, secure: !!auth, who, sms: sms.on, lan: lan(server.address()?.port) });
    if (p === '/api/view') { const r = u.searchParams.get('role'), id = u.searchParams.get('id'); return maySee(who, r, id) ? json(200, view(r, id)) : json(401, { error: 'Sign in first' }); }
    if (p === '/api/links') { // private links for the control room to hand out
      if (!who.includes('ops')) return json(401, { error: 'Sign in first' });
      const key = w => auth ? '#k=' + auth.keyFor(w) : '';
      return json(200, { crew: '/crew' + key('crew'), hospitals: Object.fromEntries(ctx.city.hospitals.map(h => [h.id, key('hospital:' + h.id)])) });
    }
    if (post && p === '/api/login') {
      const b = parse(body), cookie = auth ? auth.login(req, b?.who, b?.key) : '';
      return cookie ? json(200, { ok: true }, { 'set-cookie': cookie }) : cookie === false ? json(429, { error: 'Too many tries. Wait ten minutes.' }) : auth ? json(401, { error: 'That code is not right' }) : json(200, { ok: true });
    }
    if (post && p === '/api/reset') { if (auth) return json(403, { error: 'Reset is for the open demo only' }); reset(); return json(200, { ok: true }); }
    if (post && p === '/api/events') {
      if (auth && !who.length) return json(401, { error: 'Sign in first' });
      const l = parse(body); if (l === undefined) return json(400, { error: 'Body must be JSON' });
      const n = (Array.isArray(l) ? l : [l]).filter(e => accept(e, who)).length; push(); return json(200, { accepted: n });
    }
    if (post && p === '/api/sms') { // replies from the SMS gateway
      if (!sms.key || u.searchParams.get('key') !== sms.key) return json(403, { error: 'Wrong key' });
      const m = sms.read(req.headers['content-type'] || '', body);
      if (m) { accept({ eid: 'sms-' + String(m.id ?? randomBytes(8).toString('hex')).replace(/[^\w-]/g, '').slice(0, 50), type: 'sms.in', h: m.h, text: m.text }); push(); }
      res.writeHead(200, { 'content-type': 'text/xml' }); return res.end('<Response/>');
    }
    if (p.startsWith('/api/')) return json(404, { error: 'No such address' });
    file(req, res, ['/city.json', '/roads.json', '/map.json'].includes(p) ? `city/${cityId}${p}` : PAGES.includes(p) ? 'index.html' : p.slice(1));
  }
  const address = req => { try { return new URL(req.url, 'http://x'); } catch { return null; } };
  const server = http.createServer((req, res) => {
    const u = address(req), chunks = []; let size = 0;
    const fail = (code, msg) => { if (!res.headersSent) res.writeHead(code, HEADERS); res.end(msg); };
    if (!u) return fail(400, 'Bad address');
    req.on('data', d => { size += d.length; if (size > 2e5) req.destroy(); else chunks.push(d); });
    req.on('end', () => { try { handle(req, res, u, Buffer.concat(chunks).toString()); } catch (e) { console.error(e); fail(500, 'Something went wrong'); } });
  });
  server.on('upgrade', (req, socket) => {
    try {
      const u = address(req), role = u?.searchParams.get('role'), id = u?.searchParams.get('id');
      if (u?.pathname !== '/api/live' || !maySee(auth ? auth.grants(req) : OPEN, role, id)) return socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n');
      const c = ws.accept(req, socket); if (!c) return;
      c.role = role; c.id = id; clients.add(c); c.onClose(() => clients.delete(c)); c.send(JSON.stringify(view(role, id)));
    } catch { socket.destroy(); }
  });
  const close = () => { clearInterval(tick); clearTimeout(queued); save(); clients.forEach(c => c.close()); server.close(); sql.close(); };
  return { server, accept, view, reset, auth, rows: () => sql.prepare('SELECT * FROM events').all(), close };
}
const parse = b => { try { return JSON.parse(b); } catch { return undefined; } };
// Addresses other devices can try. Wi-Fi and cable come before VPNs, virtual machines and containers, because the first one goes into the QR codes.
const VIRTUAL = /^(utun|tun|tap|ppp|wg|br-|docker|veth|vmnet|vboxnet|virbr)|vEthernet|VirtualBox|VMware|Tailscale|ZeroTier/i;
export const sortLan = nets => Object.entries(nets).flatMap(([name, l]) => l.filter(i => i.family === 'IPv4' && !i.internal).map(i => [VIRTUAL.test(name) || i.address.startsWith('169.254.'), i.address])).sort((a, b) => a[0] - b[0]).map(x => x[1]);
const lan = port => sortLan(os.networkInterfaces()).map(a => `http://${a}:${port}`);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = +process.env.PORT || 4173, secure = process.argv.includes('--secure') || process.env.SECRET;
  const secret = secure && (process.env.SECRET || randomBytes(16).toString('hex'));
  const app = createApp({ db: process.env.DB || 'tayaar.db', speed: +process.env.SPEED || SPEED, secret, sms: createSMS() });
  app.server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use. Is Tayaar already running? Try: PORT=4174 npm start` : e); process.exit(1); });
  app.server.listen(port, () => {
    const key = secure ? '#k=' + app.auth.keyFor('ops') : '';
    console.log(`Tayaar is running.\n  This laptop   http://localhost:${port}${secure ? '/dispatch' + key : ''}`);
    for (const u of lan(port)) console.log(`  Same Wi-Fi    ${u}${secure ? '/dispatch' + key : ''}`);
    if (secure) console.log('  Sign-in is on. Open the link above, then use "Link a phone" to add crews and hospitals.');
  });
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { try { app.close(); } finally { process.exit(0); } });
}
