import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import * as E from '../public/engine.js';
const J = p => JSON.parse(fs.readFileSync(new URL('../public/' + p, import.meta.url)));
const g = E.buildGraph(J('city/mumbai/roads.json')), city = J('city/mumbai/city.json'), clin = J('clinical.json'), M = E.createMatcher(g, city, clin);
const env = { hour: 18.5, rain: 'dry', zones: {} }, kurla = [19.0745, 72.8860], H = id => city.hospitals.find(h => h.id === id);
const all = (v, t = 0) => Object.fromEntries(city.hospitals.map(h => [h.id, Object.fromEntries(h.caps.map(k => [k, { v, t }]))]));
test('never recommends a hospital that lacks the capability', () => {
  for (const cond in clin.conditions) for (const a of M.rank({ origin: kurla, cond, env }).list) for (const k of clin.conditions[cond].needs) assert.ok(H(a.id).caps.includes(k));
});
test('with everything ready, the quickest capable hospital wins', () => {
  const r = M.rank({ origin: kurla, cond: 'stemi', env, live: all(1) });
  assert.equal(r.list[0].id, [...r.list].sort((a, b) => a.eta - b.eta)[0].id);
});
test('a full hospital drops below a slightly farther ready one', () => {
  const live = all(1), first = M.rank({ origin: kurla, cond: 'stemi', env, live }).list[0].id;
  live[first].icu = { v: 0, t: 0 };
  assert.notEqual(M.rank({ origin: kurla, cond: 'stemi', env, live }).list[0].id, first);
});
test('no feed means the base rate, and stale reports fade towards it', () => {
  const h = H('KEM'), prior = clin.resources.icu.prior.public, b = age => E.belief(clin, h, { icu: { v: 3, t: 0 } }, 'icu', age).p;
  assert.equal(E.belief(clin, h, undefined, 'icu', 0).p, prior);
  assert.ok(b(0) > b(60) && b(60) > b(300) && Math.abs(b(3000) - prior) < 1e-6);
});
test('peak hour is slower than night; a closed zone is avoided', () => {
  const s = E.snap(g, kurla); assert.ok(M.eta(s, 'KEM', env) > 1.5 * M.eta(s, 'KEM', { ...env, hour: 3 }));
  const wet = { ...env, zones: { hindmata: 'closed' } }, z = city.floodZones.find(z => z.id === 'hindmata'), a = E.snap(g, [19.0185, 72.8445]);
  const inside = e => M.route(a, 'JJ', e).line.filter(p => E.metres(p, z.at) < z.r * .8).length;
  assert.ok(M.eta(a, 'JJ', wet) > M.eta(a, 'JJ', env)); assert.ok(inside(wet) <= inside(env));
});
test('no airway or pulse always goes to the closest emergency department', () => {
  const r = M.rank({ origin: kurla, cond: 'stemi', critical: true, env }); assert.equal(r.stabilise.id, r.nearest.id);
  assert.ok(city.hospitals.every(h => M.eta(r.src, h.id, env) >= r.nearest.eta));
});
test('small gains do not interrupt the crew', () => {
  assert.equal(E.shouldDivert({ id: 'A', expected: 20 }, { id: 'B', expected: 17 }), false);
  assert.equal(E.shouldDivert({ id: 'A', expected: 40 }, { id: 'B', expected: 17 }), true);
});
test('route time equals ETA and full ranking is fast', () => {
  const s = E.snap(g, kurla); assert.ok(Math.abs(M.route(s, 'LILA', env).at.at(-1) - M.eta(s, 'LILA', env)) < 1e-6);
  const t = performance.now(); M.rank({ origin: [19.12, 72.9], cond: 'trauma', env: { ...env, hour: 9 } }); assert.ok(performance.now() - t < 1000);
});
test('SMS fallback fits one message and carries no identity', () => {
  const s = E.toSMS(clin, { id: 'T-4821', cond: 'obs', age: '25-34', sex: 'F', vent: true, vitals: { hr: 128, bp: '80/50', spo2: 91, gcs: 14 }, name: 'SECRET' }, 23.4);
  assert.ok(s.length <= 160 && /^[\x20-\x7e]+$/.test(s) && !s.includes('SECRET')); assert.ok(s.endsWith('2 FULL'), s);
});
test('a second city needs only data: same engine on a toy city', () => {
  const raw = { names: ['', 'Ring Rd'], nodes: [1300000, 7700000, 1301000, 7700000, 1302000, 7700000], edges: [[0, 1, 1100, 2, 1, 0], [1, 2, 1100, 2, 1, 0]] };
  const c = { traffic: Array(24).fill(1), corridors: [], floodZones: [], hospitals: [{ id: 'X', at: [13.01, 77], type: 'public', caps: ['icu', 'vent'] }, { id: 'Y', at: [13.02, 77], type: 'private', caps: ['icu', 'vent'] }] };
  const m = E.createMatcher(E.buildGraph(raw), c, clin);
  const r = m.rank({ origin: [13, 77], cond: 'resp', env: { hour: 1, rain: 'dry', zones: {} }, live: { X: { icu: { v: 0, t: 0 } }, Y: { icu: { v: 2, t: 0 }, vent: { v: 1, t: 0 } } } });
  assert.equal(r.nearest.id, 'X'); assert.equal(r.list[0].id, 'Y');
});
test('a refusal always comes with another hospital, wherever the ambulance is', () => {
  for (const cond in clin.conditions) for (const at of [kurla, [19.018, 72.84], [19.183, 72.973], [19.23, 72.85]]) {
    const first = M.rank({ origin: at, cond, env, live: all(1) }).list[0].id;
    const a = E.advise(M.rank({ origin: at, cond, env, live: all(1), replies: { [first]: 'no' }, keep: first }), first, 'no');
    assert.ok(a && a.best.id !== first, `${cond} at ${at}`);
  }
});
test('a crew on a good plan is left alone', () => {
  const r = M.rank({ origin: kurla, cond: 'stemi', env, live: all(1) }), to = r.list[0].id;
  assert.equal(E.advise(M.rank({ origin: kurla, cond: 'stemi', env, live: all(1), keep: to }), to), null);
});
test('one free bed is offered to one ambulance only', () => {
  const live = all(4), first = M.rank({ origin: kurla, cond: 'resp', env, live }).list[0].id; live[first].icu.v = 1;
  assert.equal(M.rank({ origin: kurla, cond: 'resp', env, live }).list[0].id, first);
  assert.notEqual(M.rank({ origin: kurla, cond: 'resp', env, live, ahead: { [first]: { icu: 1, vent: 1, er: 1 } } }).list[0].id, first);
});
test('a hospital that keeps saying no is trusted less, and one that says yes more', () => {
  const h = H('KEM'), p = seen => E.belief(clin, h, undefined, 'icu', 0, 0, seen).p, start = clin.resources.icu.prior.public;
  assert.equal(p(), start); assert.equal(p({ y: 0, n: 0 }), start);
  assert.ok(p({ y: 0, n: 4 }) < start - .1 && p({ y: 4, n: 0 }) > start + .1);
});
test('no pulse: closest door first, then where to go once stable', () => {
  const r = M.rank({ origin: kurla, cond: 'stemi', critical: true, env, live: all(1) });
  assert.equal(r.stabilise.id, 'KURLA'); assert.ok(H(r.then.id).caps.includes('cath') && r.then.eta > 0);
  const no = M.rank({ origin: kurla, cond: 'stemi', critical: true, env, live: all(1), replies: { KURLA: 'no' } });
  assert.notEqual(no.stabilise.id, 'KURLA'); assert.equal(E.advise(no, 'KURLA', 'no').best.id, no.stabilise.id);
});
test('a patient whose heart stops on the way is sent to the closest door, but only when that saves real time', () => {
  const at = p => ({ origin: p, cond: 'stemi', env, live: all(1) }), far = 'NANAV'; // driving from Kurla to Vile Parle
  const r = M.rank({ ...at(kurla), critical: true, keep: far }), a = E.advise(r, far);
  assert.equal(a.why, 'critical'); assert.equal(a.best.id, 'KURLA'); assert.ok(a.saves >= E.DIVERT_GAIN && Math.abs(r.keepEta - M.eta(r.src, far, env)) < 1e-9);
  assert.equal(E.advise(M.rank({ ...at(H(far).at), critical: true, keep: far }), far), null); // already there
});
test('major incident: nobody is sent to a bed that is spoken for, and it beats filling the nearest', () => {
  const live = all(2), patients = [...Array(6).fill({ cond: 'trauma' }), ...Array(5).fill({ cond: 'yellow' }), ...Array(5).fill({ cond: 'green' })], q = { origin: [19.086, 72.908], env, live, patients };
  const plan = M.spread(q), pile = M.pileUp(q), icu = {}; for (const p of plan) if (p.cond === 'trauma') icu[p.to] = (icu[p.to] || 0) + 1;
  assert.equal(plan.length, 16); assert.ok(Math.max(...Object.values(icu)) <= 2, JSON.stringify(icu)); assert.equal(new Set(pile.map(p => p.to)).size, 1);
  const mean = l => l.reduce((a, b) => a + b.expected, 0) / l.length; assert.ok(mean(plan) < mean(pile), `${mean(plan)} vs ${mean(pile)}`);
});
test('patients turned away together are not all sent to the same door', () => {
  const live = all(1), origin = [19.0860, 72.9080], no = M.rank({ origin, cond: 'trauma', env, live }).list[0].id;
  const patients = Array.from({ length: 4 }, (_, i) => ({ id: 'T-' + i, origin, cond: 'trauma', replies: { [no]: 'no' }, keep: no })), alone = E.advise(M.rank({ ...patients[0], env, live }), no, 'no').best.id;
  const to = M.spread({ patients, env, live }).map(p => p.to);
  assert.equal(to[0], alone);                                   // the first gets what they would have got alone
  assert.equal(new Set(to).size, 4); assert.ok(!to.includes(no)); // one bed each: four doors, never the one that refused
});
test('places off the map are recognised', () => { assert.ok(M.covers(kurla)); assert.ok(!M.covers([18.52, 73.85])); });
test('the longest possible alert still fits one SMS', () => {
  for (const cond in clin.conditions) assert.ok(E.toSMS(clin, { id: 'T-7K4Q9', cond, age: '25-34', sex: 'F', vent: true, critical: true, vitals: { hr: 128, bp: '180/110', spo2: 100, gcs: 15 } }, 123).endsWith('2 FULL'), cond);
});
test('readings are marked from the point where NEWS2 gives two points', () => {
  const marks = (k, l) => l.map(v => E.flag(k, v)); assert.deepEqual(marks('hr', [40, 41, 110, 111]), ['low', '', '', 'high']); assert.deepEqual(marks('bp', ['100/60', '101/60', '219/90', '220/90']), ['low', '', '', 'high']);
  assert.deepEqual(marks('spo2', [93, 94]), ['low', '']); assert.deepEqual(marks('gcs', [14, 15]), ['low', '']); assert.deepEqual(marks('hr', ['', undefined, '?']), ['', '', '']);
});
