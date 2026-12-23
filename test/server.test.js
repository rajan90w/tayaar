import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import http from 'node:http'; import net from 'node:net'; import os from 'node:os'; import path from 'node:path';
import { createApp, sortLan } from '../server/server.js'; import { createSMS } from '../server/sms.js';
let n = 0; const ev = (a, type, o = {}) => a.accept({ eid: 'e' + ++n, type, ...o });
function trip(a, id = 'T-1', to = 'LILA', standby = 'HOLYF') {
  ev(a, 'case.open', { case: id, token: 'tok' + id, cond: 'stemi', age: '55-64', sex: 'M', vitals: { hr: 110, bp: '90/60' }, origin: [19.0745, 72.886] });
  ev(a, 'case.leg', { case: id, to, standby, from: [19.0745, 72.886], min: 20, env: {} });
}
const app = () => { const a = createApp(); return a; };
test('each role sees only what it needs', () => {
  const a = app(); trip(a); const s = x => JSON.stringify(x);
  const main = a.view('hospital', 'LILA').alerts[0]; assert.equal(main.vitals.hr, 110); assert.ok(!s(main).includes('origin') && !s(main).includes('tokT-1'));
  const sb = a.view('hospital', 'HOLYF').alerts[0]; assert.equal(sb.kind, 'standby'); assert.ok(!sb.vitals && !sb.age);
  assert.equal(a.view('hospital', 'KEM').alerts.length, 0);
  const f = a.view('family', 'tokT-1'); assert.equal(f.hospital.name, 'Lilavati Hospital'); assert.ok(!/stemi|vitals|origin|110/.test(s(f)));
  assert.ok(a.view('family', 'guess').missing); assert.ok(a.view('nobody', '').error); a.close();
});
test('the last ICU bed cannot be promised twice, and a diversion frees it', () => {
  const a = app(); ev(a, 'hosp.state', { h: 'LILA', key: 'icu', v: 1 }); trip(a, 'T-1'); trip(a, 'T-2');
  ev(a, 'hosp.reply', { case: 'T-1', h: 'LILA', ok: true }); ev(a, 'hosp.reply', { case: 'T-2', h: 'LILA', ok: true });
  const v = () => a.view('ops'); assert.equal(v().cases['T-1'].replies.LILA.ok, true); assert.equal(v().cases['T-2'].replies.LILA.ok, false); assert.equal(v().live.LILA.icu.v, 0);
  ev(a, 'case.leg', { case: 'T-1', to: 'HOLYF', from: [19.06, 72.85], min: 9, env: {} }); assert.equal(v().live.LILA.icu.v, 1); a.close();
});
test('events replayed after an outage are applied once', () => {
  const a = app(); trip(a); const e = { eid: 'same', type: 'case.vitals', case: 'T-1', vitals: { hr: 99 } };
  assert.equal(a.accept(e), true); assert.equal(a.accept(e), false); a.close();
});
test('clinical data is erased from state and disk at handover', () => {
  const a = app(); trip(a); ev(a, 'case.arrive', { case: 'T-1' }); ev(a, 'case.close', { case: 'T-1' });
  assert.ok(a.rows().filter(r => r.case_id === 'T-1').every(r => r.body === '{}')); assert.ok(!JSON.stringify(a.view('ops').cases).includes('55-64')); a.close();
});
test('http: bad input is rejected and files outside public are not served', async () => {
  const a = app(); await new Promise(r => a.server.listen(0, r)); const b = `http://localhost:${a.server.address().port}`;
  assert.equal((await fetch(b + '/api/events', { method: 'POST', body: '{oops' })).status, 400);
  assert.equal((await (await fetch(b + '/api/events', { method: 'POST', body: '[{"type":"drop"},null]' })).json()).accepted, 0);
  assert.equal((await fetch(b + '/..%2fserver/server.js')).status, 404); assert.equal((await fetch(b + '/crew')).status, 200); assert.equal((await fetch(b + '/crew/')).status, 200); a.close();
});
const on = async o => { const a = createApp(o); await new Promise(r => a.server.listen(0, r)); const p = a.server.address().port; return { ...a, p, b: `http://localhost:${p}` }; };
const send = (b, body, more = {}) => fetch(b + '/api/events', { method: 'POST', body: JSON.stringify(body), ...more });
test('no single request can take the server down', async () => {
  const a = await on(), raw = s => new Promise(r => { const c = net.connect(a.p, 'localhost', () => c.write(s)); c.on('data', () => { r(); c.destroy(); }); c.on('error', r); c.on('close', r); });
  await Promise.all(['GET // HTTP/1.1\r\nHost: x\r\n\r\n', 'GET /%zz HTTP/1.1\r\nHost: x\r\n\r\n', 'GET /api/live HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n', 'nonsense\r\n\r\n'].map(raw));
  for (const bad of [{ eid: 'q1', type: 'case.open', case: 'A' }, { eid: 'q2', type: 'case.open', case: { a: 1 } }, { eid: 'q3', type: 'hosp.state', h: '__proto__', key: 'toString', v: 1 }, { eid: 'q4', type: 'env' }, [[[]]], 'x', 7]) assert.equal((await (await send(a.b, bad)).json()).accepted, 0);
  assert.equal((await fetch(a.b + '/api/view?role=hospital&id=__proto__')).status, 200); assert.equal((await fetch(a.b + '/')).status, 200); assert.equal({}.toString(), '[object Object]'); a.close();
});
test('live updates arrive by themselves', async () => {
  const a = await on(), sock = new WebSocket(`ws://localhost:${a.p}/api/live?role=hospital&id=LILA`), got = []; let hit; const next = () => new Promise(r => hit = r); sock.onmessage = m => { got.push(JSON.parse(m.data)); hit?.(); };
  await next(); assert.equal(got[0].alerts.length, 0); const n = next(); trip(a); await send(a.b, []); await n; assert.equal(got.at(-1).alerts[0].id, 'T-1'); sock.close(); a.close();
});
test('a restart in the middle of a trip loses nothing, and erased details are gone from the file', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tayaar-')), db = path.join(dir, 't.db'); let a = createApp({ db }); trip(a); ev(a, 'case.vitals', { case: 'T-1', vitals: { bp: '91/57' } }); a.close();
  assert.ok(fs.readFileSync(db).includes('91/57')); a = createApp({ db }); assert.equal(a.view('hospital', 'LILA').alerts[0].vitals.bp, '91/57');
  ev(a, 'case.arrive', { case: 'T-1' }); ev(a, 'case.close', { case: 'T-1' }); assert.ok(!fs.readFileSync(db).includes('91/57')); a.close(); assert.ok(!fs.readFileSync(db).includes('55-64')); fs.rmSync(dir, { recursive: true });
});
test('sign-in: each link opens one role, and nothing opens without one', async () => {
  const a = await on({ secret: 'test' }), key = a.auth.keyFor, login = (who, k) => fetch(a.b + '/api/login', { method: 'POST', body: JSON.stringify({ who, key: k }) });
  const see = (role, id, cookie) => fetch(`${a.b}/api/view?role=${role}&id=${id}`, { headers: cookie ? { cookie } : {} }).then(r => r.status);
  assert.equal(await see('ops', ''), 401); assert.equal(await see('hospital', 'LILA'), 401); assert.equal(await see('family', 'x'), 200); assert.equal((await send(a.b, { eid: 'z', type: 'hosp.fresh', h: 'LILA' })).status, 401);
  assert.equal((await login('hospital:LILA', key('hospital:KEM'))).status, 401);
  const cookie = (await login('hospital:LILA', key('hospital:LILA'))).headers.get('set-cookie').split(';')[0], as = { headers: { cookie } };
  assert.equal(await see('hospital', 'LILA', cookie), 200); assert.equal(await see('hospital', 'KEM', cookie), 401); assert.equal(await see('ops', '', cookie), 401); assert.equal(await see('ops', '', cookie.slice(0, -3) + 'abc'), 401);
  const n = async e => (await (await send(a.b, e, as)).json()).accepted;
  assert.equal(await n({ eid: 'h1', type: 'hosp.fresh', h: 'LILA' }), 1); assert.equal(await n({ eid: 'h2', type: 'hosp.fresh', h: 'KEM' }), 0); assert.equal(await n({ eid: 'h3', type: 'env', env: { hour: 3 } }), 0);
  assert.equal((await fetch(a.b + '/api/links', as)).status, 401); assert.equal((await fetch(a.b + '/api/reset', { method: 'POST', ...as })).status, 403);
  let last; for (let i = 0; i < 12; i++) last = (await login('ops', 'WRONG')).status; assert.equal(last, 429); a.close();
});
test('text messages go out through a gateway, and replies come back in', async () => {
  const sent = [], gate = http.createServer((q, r) => { let b = ''; q.on('data', d => b += d); q.on('end', () => { sent.push({ auth: q.headers.authorization, ...JSON.parse(b) }); r.end('{}'); }); }); await new Promise(r => gate.listen(0, r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tayaar-')), book = path.join(dir, 'phones.json'); fs.writeFileSync(book, '{"SHAT":"+91 00000 12345"}');
  const a = await on({ sms: createSMS({ SMS_BOOK: book, SMS_URL: `http://localhost:${gate.address().port}`, SMS_AUTH: 'Bearer t', SMS_KEY: 'k1' }) }); trip(a, 'T-1', 'SHAT');
  for (let i = 0; i < 50 && !sent.length; i++) await new Promise(r => setTimeout(r, 20));
  assert.equal(sent[0].to, '+91 00000 12345'); assert.equal(sent[0].auth, 'Bearer t'); assert.match(sent[0].text, /^TAYAAR T-1 STEMI/);
  const back = (key, body, type) => fetch(`${a.b}/api/sms?key=${key}`, { method: 'POST', body, headers: { 'content-type': type } });
  assert.equal((await back('wrong', '{}', 'application/json')).status, 403); assert.equal(a.view('ops').cases['T-1'].replies.SHAT, undefined);
  await back('k1', 'From=%2B910000012345&Body=1&MessageSid=SM1', 'application/x-www-form-urlencoded'); assert.equal(a.view('ops').cases['T-1'].replies.SHAT.ok, true);
  await back('k1', JSON.stringify({ from: '0000012345', text: '2' }), 'application/json'); assert.equal(a.view('ops').cases['T-1'].replies.SHAT.ok, false);
  for (let i = 0; i < 50 && sent.length < 3; i++) await new Promise(r => setTimeout(r, 20));
  assert.match(sent[1].text, /marked READY/); assert.match(sent[2].text, /marked FULL/); a.close(); gate.close(); fs.rmSync(dir, { recursive: true });
});
test('QR codes get the Wi-Fi address, not the one of a VPN', () => {
  const ip = address => [{ family: 'IPv4', internal: false, address }]; assert.deepEqual(sortLan({ lo0: [{ family: 'IPv4', internal: true, address: '127.0.0.1' }], utun4: ip('100.64.0.2'), en1: ip('169.254.7.7'), en0: ip('192.168.1.20') }), ['192.168.1.20', '100.64.0.2', '169.254.7.7']);
});
