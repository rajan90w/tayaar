// Zero-dependency server: static files, event intake, role-filtered live streams, SQLite log.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { seed, reduce, project, MIN_MS } from '../public/state.js';
const root = fileURLToPath(new URL('../public/', import.meta.url));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const PAGES = ['/', '/dispatch', '/crew', '/hospital', '/family', '/evidence', '/demo'];
const TYPES = new Set(['env', 'hosp.state', 'hosp.fresh', 'case.open', 'case.leg', 'case.vitals', 'case.beat', 'hosp.reply', 'case.arrive', 'case.close']);

export function createApp({ db = ':memory:', cityId = process.env.CITY || 'mumbai' } = {}) {
  const J = p => JSON.parse(fs.readFileSync(path.join(root, p)));
  const ctx = { city: J(`city/${cityId}/city.json`), clin: J('clinical.json') };
  const sql = new DatabaseSync(db);
  sql.exec('CREATE TABLE IF NOT EXISTS events(eid TEXT PRIMARY KEY, seq INTEGER, at INTEGER, type TEXT, case_id TEXT, body TEXT)');
  const ins = sql.prepare('INSERT OR IGNORE INTO events VALUES(?,?,?,?,?,?)'), redact = sql.prepare("UPDATE events SET body='{}' WHERE case_id=?");
  const T0 = Date.now(), nowMin = () => (Date.now() - T0) / MIN_MS + 1000;
  let S = seed(ctx.city, ctx.clin, nowMin()), seq = 0; const clients = new Set();
  const send = c => c.res.write(`data: ${JSON.stringify(project(S, c.role, c.id, ctx, nowMin()))}\n\n`);
  let queued = false; const push = () => { if (queued) return; queued = true; setTimeout(() => { queued = false; clients.forEach(send); }, 30); };
  function accept(e) {
    if (!e || !TYPES.has(e.type) || typeof e.eid !== 'string') return false;
    if (!ins.run(e.eid, ++seq, Date.now(), e.type, e.case ?? null, JSON.stringify(e)).changes) return false; // replayed from an offline outbox
    reduce(S, e, nowMin(), ctx);
    if (e.type === 'case.close') redact.run(e.case);
    return true;
  }
  const beat = setInterval(() => { // simulated heartbeat of hospitals with a live feed
    for (const h of ctx.city.hospitals) if (h.feed === 'live') for (const k in S.live[h.id]) S.live[h.id][k].t = nowMin();
    push();
  }, 5000); beat.unref();
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const json = (code, o) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(o)); };
    if (u.pathname === '/api/stream') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
      const c = { res, role: u.searchParams.get('role'), id: u.searchParams.get('id') }; clients.add(c); send(c);
      req.on('close', () => clients.delete(c)); return;
    }
    if (u.pathname === '/api/view') return json(200, project(S, u.searchParams.get('role'), u.searchParams.get('id'), ctx, nowMin()));
    if (req.method === 'POST' && (u.pathname === '/api/events' || u.pathname === '/api/reset')) {
      let b = ''; req.on('data', d => { b += d; if (b.length > 2e5) req.destroy(); });
      req.on('end', () => {
        if (u.pathname === '/api/reset') { S = seed(ctx.city, ctx.clin, nowMin()); push(); return json(200, { ok: true }); }
        let l; try { l = JSON.parse(b); } catch { return json(400, { error: 'Body must be JSON' }); }
        const n = (Array.isArray(l) ? l : [l]).filter(accept).length; push(); json(200, { accepted: n });
      }); return;
    }
    const rel = u.pathname === '/city.json' ? `city/${cityId}/city.json` : u.pathname === '/roads.json' ? `city/${cityId}/roads.json` : PAGES.includes(u.pathname) ? 'index.html' : u.pathname.slice(1);
    const f = path.join(root, path.normalize(rel));
    if (!f.startsWith(root) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' }); fs.createReadStream(f).pipe(res);
  });
  return { server, accept, view: (r, i) => project(S, r, i, ctx, nowMin()), rows: () => sql.prepare('SELECT * FROM events').all(), close: () => { clearInterval(beat); clients.forEach(c => c.res.end()); server.close(); } };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = +process.env.PORT || 4173;
  createApp({ db: process.env.DB || ':memory:' }).server.listen(port, () => console.log(`TAYAAR on http://localhost:${port}`));
}
