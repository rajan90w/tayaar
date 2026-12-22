import test from 'node:test'; import assert from 'node:assert/strict'; import { createApp } from '../server/server.js';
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
  assert.equal((await fetch(b + '/..%2fserver/server.js')).status, 404); assert.equal((await fetch(b + '/crew')).status, 200); a.close();
});
