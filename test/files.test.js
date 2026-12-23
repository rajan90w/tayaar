// What must stay true between files: what the phone stores, what the host serves, what the screens say.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import { createHash } from 'node:crypto';
import { PAGES, createApp } from '../server/server.js'; import { WORDS, LANGS } from '../public/i18n.js'; import { matrix } from '../public/qr.js'; import { buildGraph, createMatcher } from '../public/engine.js';
const at = p => new URL('../' + p, import.meta.url), read = p => fs.readFileSync(at(p), 'utf8'), J = p => JSON.parse(read(p));
const vercel = J('vercel.json'), disk = p => vercel.rewrites.find(r => r.source === p)?.destination || p, exists = p => fs.existsSync(at('public' + disk(p)));
const scripts = ['/', '/screens/'].flatMap(d => fs.readdirSync(at('public' + d)).filter(f => f.endsWith('.js')).map(f => d + f));
const imports = p => [...read('public' + p).matchAll(/(?:from|import) '(\.[^']+)'/g)].map(m => new URL(m[1], 'http://x' + p).pathname);
const serve = async () => { const a = createApp(); await new Promise(r => a.server.listen(0, r)); return [a, `http://localhost:${a.server.address().port}`]; };

test('every file the crew app needs is stored on the phone', () => {
  const kept = /const FILES = \[([^\]]+)\]/.exec(read('public/sw.js'))[1].match(/\/[^']+/g), need = new Set(), visit = p => { if (!need.has(p)) { need.add(p); imports(p).forEach(visit); } };
  visit('/app.js'); visit('/screens/crew.js'); for (const [, f] of read('public/style.css').matchAll(/url\((fonts\/[^)]+)\)/g)) need.add('/' + f);
  assert.ok(need.size > 15); assert.deepEqual([...need].filter(p => !kept.includes(p)), []); assert.deepEqual(kept.filter(p => !exists(p)), []);
});
test('no script asks for a file that is not there', () => { for (const f of scripts) for (const p of imports(f)) assert.ok(exists(p), `${f} needs ${p}`); });
test('the hosted copy has the same addresses and the same protection as the server', async () => {
  for (const p of PAGES.slice(1)) assert.equal(disk(p), '/index.html', p); for (const p of ['/city.json', '/roads.json', '/map.json']) assert.ok(disk(p) !== p && exists(p), p);
  assert.equal(J('public' + disk('/api/info')).tayaar, false); // tells the app that there is no server here
  const [a, b] = await serve(), got = (await fetch(b + '/crew')).headers; for (const { key, value } of vercel.headers[0].headers) assert.ok(got.get(key)?.startsWith(value), key); a.close();
});
test('a wrong address shows a page with a way back', async () => {
  const [a, b] = await serve(), page = await fetch(b + '/nothing', { headers: { accept: 'text/html' } }); assert.equal(page.status, 404); assert.match(await page.text(), /href="\/"/);
  assert.equal(await (await fetch(b + '/nothing.js')).text(), 'Not found'); a.close();
});
test('a city is only data: every folder has what the app needs, and it all fits together', () => {
  for (const { name: id } of fs.readdirSync(at('public/city'), { withFileTypes: true }).filter(d => d.isDirectory())) {
    const c = J(`public/city/${id}/city.json`), M = createMatcher(buildGraph(J(`public/city/${id}/roads.json`)), c, J('public/clinical.json')), zones = c.floodZones.map(z => z.id), ids = c.hospitals.map(h => h.id);
    assert.equal(c.id, id); assert.equal(new Set(ids).size, ids.length); assert.ok(Object.keys(c.places).length); for (const [name, p] of Object.entries(c.places)) assert.ok(M.covers(p), name);
    for (const [rain, l] of Object.entries(c.rain || {})) for (const [z, s] of Object.entries(l)) assert.ok(['heavy', 'red'].includes(rain) && zones.includes(z) && ['slow', 'closed'].includes(s), z);
    if (c.start) assert.ok(c.start.incident in c.places && ids.includes(c.start.desk) && ids.includes(c.start.phone));
  }
});
test('icons and pictures named in the page and the app file exist', () => {
  const page = read('public/index.html'), named = [...page.matchAll(/(?:href|src)="(\/[^"]+)"/g), ...page.matchAll(/vercel\.app(\/[^"]+)"/g)].map(m => m[1]), icons = J('public/app.webmanifest').icons.map(i => i.src);
  assert.ok(named.length > 6 && icons.length > 2); for (const p of [...named, ...icons]) assert.ok(exists(p), p);
});
test('every sentence exists in all three languages, with the same blanks to fill in', () => {
  const blanks = s => (s.match(/\{\w+\}/g) || []).sort().join(); for (const [k, l] of Object.entries(WORDS)) { assert.equal(l.length, LANGS.length, k); for (const s of l) { assert.ok(s.trim(), k); assert.equal(blanks(s), blanks(l[0]), k); } }
});
test('screens only use sentences that exist', () => {
  const used = scripts.flatMap(f => [...read('public' + f).matchAll(/\bt\(([^()]*)\)/g)].flatMap(m => [...m[1].matchAll(/'([a-zA-Z]\w*)'/g)].map(k => [f, k[1]]))); assert.ok(used.length > 40); for (const [f, k] of used) assert.ok(k in WORDS, `${f}: ${k}`);
  for (const [k, c] of Object.entries(J('public/clinical.json').conditions)) assert.ok(k in WORDS && (c.incident || k + '_' in WORDS), k);
});
test('QR codes are unchanged since a phone-grade reader (Apple Core Image) read them back', () => {
  const print = t => createHash('sha256').update(matrix(t).map(r => r.map(Number).join('')).join()).digest('hex').slice(0, 16), link = 'http://192.168.1.23:4173/hospital?id=SOMAIYA#k=ABCDEFGHJKLM';
  assert.equal(print(link), '62a4622f2a3ace6e'); assert.equal(print('https://tayaar.vercel.app/family?t=9f8e7d6c5b4a39281706f5e4'), '397148a380099e3c'); assert.equal(print((link + 'x9Zq-_~7Ka'.repeat(9)).slice(0, 123)), '0ec6f5c4c5e07f50');
  assert.throws(() => matrix('x'.repeat(214)), /Too long/);
});
