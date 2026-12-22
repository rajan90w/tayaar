// Drives the whole story in headless Chrome and saves screenshots.
// usage: node tools/e2e.mjs outDir            own server
//        STATIC=1 node tools/e2e.mjs outDir   static files only, as on Vercel
//        URL=https://... node tools/e2e.mjs outDir   a deployed site
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import http from 'node:http'; import { createApp } from '../server/server.js';
const out = process.argv[2] || 'shots'; fs.mkdirSync(out, { recursive: true });
const hosted = !!(process.env.STATIC || process.env.URL), pub = new URL('../public', import.meta.url).pathname;
const staticSite = async () => { // follows vercel.json, so the rewrites are tested too
  const rw = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url))).rewrites, T = { js: 'text/javascript', css: 'text/css', json: 'application/json', html: 'text/html', svg: 'image/svg+xml', woff2: 'font/woff2' };
  const server = http.createServer((q, r) => { let p = new URL(q.url, 'http://x').pathname; if (p === '/') p = '/index.html'; if (!fs.existsSync(pub + p)) p = rw.find(x => x.source === p)?.destination || p; if (!fs.existsSync(pub + p)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': T[p.split('.').pop()] || 'text/plain' }); fs.createReadStream(pub + p).pipe(r); });
  await new Promise(r => server.listen(0, r)); return [{ server, close: () => server.close() }, `http://localhost:${server.address().port}`];
};
const boot = async () => { if (process.env.URL) return [null, process.env.URL.replace(/\/$/, '')]; if (hosted) return staticSite(); const a = createApp(); await new Promise(r => a.server.listen(0, r)); return [a, `http://localhost:${a.server.address().port}`]; };
const [a, B] = await boot(), [a2, B2] = await boot(); // two servers, so independent parts run side by side
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'tayaar-'));
const ch = spawn(process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--remote-debugging-port=0', '--no-first-run', '--user-data-dir=' + prof, 'about:blank']);
const port = await new Promise(r => ch.stderr.on('data', d => { const m = /127\.0\.0\.1:(\d+)/.exec(d); if (m) r(m[1]); }));
const zzz = ms => new Promise(r => setTimeout(r, ms)); let fails = 0; const errs = [];
async function tab(url, w, h, s = 1, base = B2) {
  const t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json(), ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let n = 0; const p = new Map(); ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { p.get(m.id)(m); p.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') errs.push(url + ' ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text)); };
  const cmd = (method, params = {}) => new Promise(r => { p.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: s, mobile: w < 600 }); await cmd('Page.navigate', { url: base + url });
  const ev = async x => (await cmd('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result?.result?.value;
  await cmd('Network.enable'); return { ev, net: on => cmd('Network.emulateNetworkConditions', { offline: !on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }), shot: async f => fs.writeFileSync(path.join(out, f + '.png'), Buffer.from((await cmd('Page.captureScreenshot')).result.data, 'base64')), until: async (x, ms = 9000) => { for (const t = Date.now(); Date.now() - t < ms; await zzz(100)) if (await ev(x)) return true; return false; } };
}
const check = (n, ok) => { console.log(ok ? '  ok ' : 'FAIL ', n); if (!ok) fails++; };
const has = (f, s) => `(${f ? `document.getElementById('${f}').contentDocument` : 'document'}?.body?.innerText||'').includes(${JSON.stringify(s)})`;
const story = async () => {
  const d =  await tab('/demo', 1600, 900, 1.5, B); await d.until(has('crew', 'What is wrong')); const next = () => d.ev(`document.querySelector('[data-a=next]').click()`);
  await next(); await zzz(900); await next(); check('ranking shown after one tap', await d.until(has('crew', 'Go and alert the hospital'))); await zzz(400); await d.shot('demo2');
  const first = await d.ev(`document.getElementById('crew').contentDocument.querySelector('h1').textContent`);
  await next(); check('hospital alerted', await d.until(has('hos', 'We are ready'))); check('family sees destination', await d.until(has('fam', first))); check('family page has no diagnosis', !(await d.ev(has('fam', 'Heart attack')))); await zzz(2500); await d.shot('demo3');
  { const to = await d.ev(`new URL(document.getElementById('hos').contentWindow.location).searchParams.get('id')`), t = await tab('/hospital?id=' + to, 417, 646, 1.5, B); await t.until(has('', 'We are ready')); await zzz(400); await t.shot('hosp-phone'); }
  await next(); check('offline: SMS fallback', await d.until(has('crew', 'Send by SMS instead'))); await zzz(1200); await d.shot('demo4');
  await next(); check('decline triggers diversion', await d.until(has('crew', 'cannot take this patient'))); await zzz(600); await d.shot('demo5');
  await next(); await zzz(1500); const second = await d.ev(`document.getElementById('crew').contentDocument.querySelector('h1').textContent`); check(`diverted ${first} -> ${second}`, second && second !== first); check('family told of change', await d.until(has('fam', 'The hospital changed')));
  await next(); check('second hospital accepts', await d.until(has('hos', 'ICU bed is held'))); await zzz(1500); await d.shot('demo7');
  await next(); check('arrival', await d.until(has('crew', 'Arrived at'))); await d.ev(`document.getElementById('crew').contentDocument.querySelector('[data-a=close]').click()`); await zzz(600); check('case erased at handover', !(hosted ? await d.ev(`JSON.stringify(JSON.parse(localStorage['tayaar-demo']).S.cases)`) : JSON.stringify(a.view('ops').cases)).includes('55-64'));
};
const main = story();
if (hosted) await main; // one site, so take turns
const rest = [
  (async () => { const t = await tab('/dispatch', 1600, 900, 1.5); await t.until(has('', 'Send to')); const best = () => t.ev(`document.querySelector('.go').textContent`), dry = await best(); await zzz(500); await t.until(`[...document.querySelectorAll('.vs .big')].map(x=>parseInt(x.textContent)).join()==='40,24'`, 7000); await t.shot('dispatch'); await t.ev(`document.querySelector('[data-v=red]').click()`); await zzz(1200); check(`flood re-plans: ${dry} -> ${await best()}`, (await t.ev(`document.querySelectorAll('.zones .closed').length`)) === 4); await t.shot('dispatch-red'); })(),
  (async () => { const t = await tab('/evidence', 1100, 1500); check('evidence renders', await t.until(has('', 'What if we are wrong'))); await t.shot('evidence'); })(),
  (async () => { const t = await tab('/', 1100, 700); await zzz(700); await t.shot('home'); })(),
  (async () => { // real phone size, real service worker, server really gone
    const t = await tab('/crew', 390, 844, 2); await t.until(has('', 'What is wrong')); check('service worker ready', await t.until(`caches.match('/roads.json').then(r=>!!r)`)); await t.shot('phone1'); await t.ev(`document.querySelector('[data-v=trauma]').click()`); await zzz(500); check('no sideways scroll', await t.ev('document.documentElement.scrollWidth<=innerWidth')); await t.shot('phone2');
  })(),
];
await Promise.all(rest);
{ const t = await tab('/crew', 390, 844, 2); await t.until(has('', 'What is wrong')); if (a2) { a2.close(); a2.server.closeAllConnections(); } else await t.net(false); await zzz(500); await t.ev('location.reload()'); check('app reloads with server dead', await t.until(has('', 'What is wrong'))); await t.ev(`document.querySelector('[data-v=stroke]').click()`); check('matches with server dead', await t.until(has('', 'Go and alert'))); if (!hosted) check('says no signal', await t.until(has('', 'No signal'))); await t.shot('phone-dead'); }
await main;
check('no page errors', !errs.length); errs.slice(0, 5).forEach(e => console.log(e));
ch.kill(); process.exit(fails ? 1 : 0);
