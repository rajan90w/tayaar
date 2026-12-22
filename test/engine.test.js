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
