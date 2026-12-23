import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { seed, clean, reduce, project, sweep, ahead, parseReply, clockNow } from '../public/state.js';
const J = p => JSON.parse(fs.readFileSync(new URL('../public/' + p, import.meta.url)));
const ctx = { city: J('city/mumbai/city.json'), clin: J('clinical.json') }, kurla = [19.0745, 72.886];
const start = () => { const S = seed(ctx.city, ctx.clin, 1000); let t = 1000; return { S, at: v => (t = v), do: (type, o = {}) => reduce(S, { type, ...o }, t, ctx), see: (role, id) => project(S, role, id, ctx, t) }; };
const trip = (a, id, to, more = {}) => { a.do('case.open', { case: id, token: 'tok-' + id, cond: 'stemi', age: '55-64', sex: 'M', vitals: { hr: 110 }, origin: kurla, ...more }); a.do('case.leg', { case: id, to, from: kurla, min: 20, env: {}, dev: more.dev }); };
const lastSMS = (a, h) => a.S.sms[h].at(-1).text;

test('only known fields get in: a name or phone number is dropped', () => {
  const e = clean({ eid: 'a', type: 'case.open', case: 'T-1', token: 'abcd', cond: 'stemi', origin: kurla, name: 'Someone', phone: '98', vitals: { hr: 90, note: 'x' } }, ctx);
  assert.deepEqual(Object.keys(e.vitals), ['hr']); assert.ok(!('name' in e) && !('phone' in e));
});
test('broken or hostile events are refused', () => {
  const ok = { eid: 'a', type: 'case.open', case: 'T-1', token: 'abcd', cond: 'stemi', origin: kurla };
  assert.ok(clean(ok, ctx));
  for (const bad of [null, 5, {}, { ...ok, eid: 7 }, { ...ok, case: { a: 1 } }, { ...ok, case: '<img src=x>' }, { ...ok, cond: 'nope' }, { ...ok, cond: 'constructor' }, { ...ok, origin: [0, 0] }, { ...ok, origin: null }, { eid: 'a', type: 'hosp.state', h: '__proto__', key: 'icu', v: 1 }, { eid: 'a', type: 'hosp.state', h: 'KEM', key: 'toString', v: 1 }, { eid: 'a', type: 'hosp.state', h: 'KEM', key: 'icu', v: 'many' }, { eid: 'a', type: 'case.leg', case: 'T-1', to: 'NOWHERE', from: kurla, min: 3 }, { eid: 'a', type: 'env' }, { eid: 'a', type: 'nope' }])
    assert.equal(clean(bad, ctx), null, JSON.stringify(bad));
});
test('a refusal is remembered for the next ambulance, and a mistaken tap can be undone', () => {
  const a = start(); a.do('hosp.state', { h: 'AHI', key: 'cath', v: 1 }); trip(a, 'T-1', 'AHI');
  a.do('hosp.reply', { case: 'T-1', h: 'AHI', ok: false, key: 'cath' });
  assert.equal(a.S.live.AHI.cath.v, 0); assert.equal(a.S.seen.AHI.cath.n, 1); assert.equal(a.see('hospital', 'AHI').alerts[0].reply.why, 'Cath lab is busy');
  a.do('hosp.reply', { case: 'T-1', h: 'AHI', ok: true });
  assert.equal(a.S.live.AHI.cath.v, 1); assert.equal(a.S.seen.AHI.cath.n, 0); assert.equal(a.see('hospital', 'AHI').alerts[0].reply.ok, true);
});
test('undoing a refusal never overwrites a newer report', () => {
  const a = start(); a.do('hosp.state', { h: 'AHI', key: 'icu', v: 3 }); trip(a, 'T-1', 'AHI'); a.do('hosp.reply', { case: 'T-1', h: 'AHI', ok: false, key: 'icu' });
  a.do('hosp.state', { h: 'AHI', key: 'icu', v: 1 }); a.do('hosp.reply', { case: 'T-1', h: 'AHI', ok: true }); assert.equal(a.S.live.AHI.icu.v, 0); // 1 reported, 1 held
});
test('leaving a hospital frees its bed and tells it to stand down; coming back needs a new yes', () => {
  const a = start(); a.do('hosp.state', { h: 'LILA', key: 'icu', v: 1 }); trip(a, 'T-1', 'LILA'); a.do('hosp.reply', { case: 'T-1', h: 'LILA', ok: true }); assert.equal(a.S.live.LILA.icu.v, 0);
  a.do('case.leg', { case: 'T-1', to: 'AHI', from: kurla, min: 9, env: {} });
  assert.equal(a.S.live.LILA.icu.v, 1); assert.equal(a.see('hospital', 'LILA').alerts[0].kind, 'gone'); assert.match(lastSMS(a, 'LILA'), /no longer coming/);
  a.do('case.leg', { case: 'T-1', to: 'LILA', from: kurla, min: 9, env: {} }); assert.equal(a.see('hospital', 'LILA').alerts[0].reply, undefined);
});
test('a cancelled trip gives the bed back, a finished one does not', () => {
  for (const [arrive, left] of [[false, 2], [true, 1]]) { const a = start(); a.do('hosp.state', { h: 'LILA', key: 'icu', v: 2 }); trip(a, 'T-1', 'LILA'); a.do('hosp.reply', { case: 'T-1', h: 'LILA', ok: true }); if (arrive) a.do('case.arrive', { case: 'T-1' }); a.do('case.close', { case: 'T-1' }); assert.equal(a.S.live.LILA.icu.v, left); }
});
test('patients on the way are counted once: as ahead of you, or as a held bed', () => {
  const a = start(); a.do('hosp.state', { h: 'LILA', key: 'icu', v: 3 }); trip(a, 'T-1', 'LILA'); trip(a, 'T-2', 'LILA');
  assert.equal(ahead(a.S, ctx.clin).LILA.icu, 2); assert.equal(ahead(a.S, ctx.clin, 'T-1').LILA.icu, 1);
  a.do('hosp.reply', { case: 'T-1', h: 'LILA', ok: true }); const l = ahead(a.S, ctx.clin).LILA; assert.equal(l.icu, 1); assert.equal(l.cath, 2); assert.equal(a.S.live.LILA.icu.v, 2);
});
test('a hospital without the app can answer by text message', () => {
  assert.deepEqual([parseReply('1').ok, parseReply(' 2 ').ok, parseReply('ready').ok, parseReply('T-7K4Q9 2').id, parseReply('T-1002 1').ok, parseReply('ok?').ok, parseReply('1 or 2').ok], [true, false, true, 'T-7K4Q9', true, null, null]);
  const a = start(); trip(a, 'T-1', 'SHAT', { cond: 'obs' }); assert.match(lastSMS(a, 'SHAT'), /^TAYAAR T-1 OBS-HAEM .*Reply 1 READY 2 FULL$/);
  a.do('sms.in', { h: 'SHAT', text: 'hello' }); assert.match(lastSMS(a, 'SHAT'), /reply 1/);
  a.do('sms.in', { h: 'SHAT', text: '1' }); assert.equal(a.S.cases['T-1'].replies.SHAT.ok, true); assert.match(lastSMS(a, 'SHAT'), /marked READY/);
  a.do('sms.in', { h: 'SHAT', text: '2' }); assert.equal(a.S.cases['T-1'].replies.SHAT.ok, false); assert.match(lastSMS(a, 'SHAT'), /marked FULL/);
  trip(a, 'T-2', 'SHAT', { cond: 'obs' }); trip(a, 'T-3', 'SHAT', { cond: 'obs' }); a.do('sms.in', { h: 'SHAT', text: '1' }); assert.match(lastSMS(a, 'SHAT'), /2 ambulances are waiting/); assert.equal(a.S.cases['T-2'].replies.SHAT, undefined);
  a.do('sms.in', { h: 'SHAT', text: 'T-3 1' }); assert.equal(a.S.cases['T-3'].replies.SHAT.ok, true);
  a.do('sms.in', { h: 'KEM', text: '1' }); assert.match(lastSMS(a, 'KEM'), /no such ambulance/);
});
test('text messages about a patient are erased at handover', () => {
  const a = start(); trip(a, 'T-1', 'SHAT'); a.do('sms.in', { h: 'SHAT', text: '1' }); a.do('case.arrive', { case: 'T-1' }); a.do('case.close', { case: 'T-1' });
  assert.equal(a.S.sms.SHAT.length, 0); assert.ok(!JSON.stringify(a.S).includes('55-64'));
});
test('a crew sees its own patient, and only head counts for everyone else', () => {
  const a = start(); trip(a, 'T-1', 'LILA', { dev: 'phone-one' }); trip(a, 'T-2', 'LILA', { dev: 'phone-two', age: '75-84' });
  const v = a.see('crew', 'phone-one'); assert.deepEqual(Object.keys(v.cases), ['T-1']); assert.ok(!JSON.stringify(v).includes('75-84') && !JSON.stringify(v).includes('tok-T-2')); assert.equal(v.ahead.LILA.er, 1);
  a.do('case.close', { case: 'T-1', dev: 'phone-two' }); assert.equal(a.S.cases['T-1'].status, 'enroute');
});
test('a job from the control room goes to the first crew that takes it', () => {
  const a = start(); trip(a, 'T-1', 'LILA'); assert.equal(a.see('crew', 'phone-one').jobs[0].id, 'T-1');
  a.do('case.take', { case: 'T-1', dev: 'phone-one' }); a.do('case.take', { case: 'T-1', dev: 'phone-two' });
  assert.equal(a.S.cases['T-1'].dev, 'phone-one'); assert.equal(a.see('crew', 'phone-two').jobs.length, 0); assert.ok(a.see('crew', 'phone-one').cases['T-1']);
});
test('trips without a phone arrive on schedule; forgotten trips are erased', () => {
  const a = start(); trip(a, 'T-1', 'LILA'); trip(a, 'T-2', 'LILA', { dev: 'phone-two' });
  assert.deepEqual(sweep(a.S, 1019, ctx), []); assert.equal(a.S.cases['T-1'].status, 'enroute');
  sweep(a.S, 1021, ctx); assert.equal(a.S.cases['T-1'].status, 'arrived'); assert.equal(a.S.cases['T-2'].status, 'enroute');
  assert.deepEqual(sweep(a.S, 1032, ctx), ['T-1']); assert.deepEqual(sweep(a.S, 1300, ctx), ['T-2']); assert.ok(!JSON.stringify(a.S).includes('55-64'));
});
test('the preparation checklist is shared, and starts again at the next hospital', () => {
  const a = start(); trip(a, 'T-1', 'LILA'); a.do('hosp.prep', { case: 'T-1', h: 'LILA', i: 0, on: true }); a.do('hosp.prep', { case: 'T-1', h: 'KEM', i: 1, on: true });
  assert.deepEqual(a.S.cases['T-1'].prep, { 0: true }); a.do('case.leg', { case: 'T-1', to: 'AHI', from: kurla, min: 5, env: {} }); assert.deepEqual(a.S.cases['T-1'].prep, {});
});
test('the story clock can be paused and resumed without a jump', () => {
  const S = seed(ctx.city, ctx.clin, 1000), at = S.clock.at; assert.ok(Math.abs(clockNow(S.clock, at + 6000) - 1001) < 1e-9);
  reduce(S, { type: 'clock', speed: 0 }, 1005, ctx); assert.equal(clockNow(S.clock, S.clock.at + 1e6), 1005);
  reduce(S, { type: 'clock', speed: 10 }, 1005, ctx); assert.ok(Math.abs(clockNow(S.clock, S.clock.at + 6000) - 1006) < 1e-9);
});
test('a cancelled trip tells the hospital to stand down, and its family page ends', () => {
  const a = start(); a.do('hosp.state', { h: 'LILA', key: 'icu', v: 1 }); trip(a, 'T-1', 'LILA'); a.do('hosp.reply', { case: 'T-1', h: 'LILA', ok: true }); a.do('case.close', { case: 'T-1' });
  assert.equal(a.S.live.LILA.icu.v, 1); assert.deepEqual(a.see('hospital', 'LILA').alerts.map(x => x.kind), ['gone']); assert.match(lastSMS(a, 'LILA'), /no longer coming/);
  assert.equal(a.S.sms.LILA.length, 1); assert.ok(!JSON.stringify(a.S).includes('55-64')); assert.equal(a.see('family', 'tok-T-1').status, 'ended');
  a.at(1016); assert.equal(a.see('hospital', 'LILA').alerts.length, 0);
});
test('a patient who gets worse on the way: the hospital sees it, with the time', () => {
  const a = start(); trip(a, 'T-1', 'LILA', { cond: 'stroke' }); a.at(1003); a.do('case.vitals', { case: 'T-1', vitals: { gcs: 3 }, critical: true });
  const x = a.see('hospital', 'LILA').alerts[0]; assert.equal(x.critical, true); assert.equal(x.changed, 1003); a.at(1005); a.do('case.vitals', { case: 'T-1', vitals: {}, critical: true }); assert.equal(a.see('hospital', 'LILA').alerts[0].changed, 1003);
  assert.equal(clean({ eid: 'a', type: 'case.vitals', case: 'T-1', critical: 'yes', vent: true }, ctx).critical, undefined);
});
