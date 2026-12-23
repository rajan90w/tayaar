// The shared state: which events are allowed, what each one does, and what each role may see.
// The server (or the in-browser demo) is the only writer. Privacy is enforced here, before anything
// leaves, not by hiding fields in the browser.
import { needsFor, toSMS } from './engine.js';

export const SPEED = 10;      // demo clock: ten times real time, so 1 simulated minute is 6 real seconds
const HOLD_FRESH = 10;        // min a bed count is trusted when two ambulances want the last bed
const COUNTED = ['icu', 'vent']; // held one by one for a patient
const STAND_DOWN = 15;        // min a hospital keeps seeing "no longer coming to you"
const FORGET = 240;           // min without a sign of life before a trip is closed and its details erased

// ---------- clock ----------
// Everything is timed in simulated minutes. rate = simulated minutes per real millisecond, 0 = paused.
export const clockNow = (c, ms = Date.now()) => c.now + (ms - c.at) * c.rate;
const clockAt = (now, speed) => ({ at: Date.now(), now, rate: speed / 60000 });

export function seed(city, clin, now = 1000, speed = SPEED) {
  let s = 20260; const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const live = {};
  for (const h of city.hospitals) {
    live[h.id] = {};
    if (h.feed === 'none') continue;
    const age = h.feed === 'live' ? 1 : 15 + Math.round(R() * 100);
    for (const k of h.caps) {
      const up = R() < clin.resources[k].prior[h.type] + 0.12;
      live[h.id][k] = { v: up ? (k === 'icu' || k === 'vent' ? 1 + Math.floor(R() * 4) : 1) : 0, t: now - age };
    }
  }
  return { env: { hour: 18.5, rain: 'dry', zones: {} }, live, seen: {}, sms: {}, cases: {}, rev: 0, clock: clockAt(now, speed) };
}

// ---------- which events are allowed ----------
// Returns a copy holding only the fields we know, or null. Anything else someone sends, such as a
// name or a phone number, is dropped here and never reaches the log.
export function clean(e, { city, clin }) {
  if (!e || typeof e !== 'object' || !match(/^[\w-]{1,64}$/, e.eid)) return null;
  const hosp = id => city.hospitals.find(h => h.id === id), res = k => typeof k === 'string' && Object.hasOwn(clin.resources, k);
  const point = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && Math.abs(p[0] - city.center[0]) < 1 && Math.abs(p[1] - city.center[1]) < 1;
  const base = { eid: e.eid, type: e.type }, ok = (test, more) => test ? { ...base, ...more } : null;
  const mine = { case: e.case, ...(match(/^[\w-]{4,64}$/, e.dev) && { dev: e.dev }) }, isCase = match(/^[A-Z]-[A-Z0-9]{1,10}$/, e.case);
  const person = { ...(match(/^[\w +-]{0,10}$/, e.age) && { age: e.age }), ...(['M', 'F', 'X'].includes(e.sex) && { sex: e.sex }) };
  switch (e.type) {
    case 'env': return ok(e.env && typeof e.env === 'object', { env: cleanEnv(e.env, city) });
    case 'clock': return ok(between(e.speed, 0, 600), { speed: e.speed });
    case 'hosp.state': return ok(hosp(e.h) && (hosp(e.h).caps.includes(e.key) || e.key === 'er') && between(e.v, 0, 99), { h: e.h, key: e.key, v: Math.floor(e.v) });
    case 'hosp.fresh': return ok(hosp(e.h), { h: e.h });
    case 'hosp.reply': return ok(isCase && hosp(e.h) && typeof e.ok === 'boolean', { ...mine, h: e.h, ok: e.ok, ...(res(e.key) && { key: e.key }), ...(typeof e.why === 'string' && { why: e.why.slice(0, 80) }) });
    case 'hosp.prep': return ok(isCase && hosp(e.h) && Number.isInteger(e.i) && between(e.i, 0, 9) && typeof e.on === 'boolean', { ...mine, h: e.h, i: e.i, on: e.on });
    case 'sms.in': return ok(hosp(e.h) && typeof e.text === 'string', { h: e.h, text: String(e.text).slice(0, 160) });
    case 'case.open': return ok(isCase && match(/^[\w-]{4,64}$/, e.token) && Object.hasOwn(clin.conditions, String(e.cond)) && point(e.origin),
      { ...mine, ...person, token: e.token, cond: e.cond, vent: !!e.vent, critical: !!e.critical, origin: e.origin, vitals: cleanVitals(e.vitals), ...(match(/^I-[A-Z0-9]{1,10}$/, e.inc) && { inc: e.inc }) });
    case 'case.take': return ok(isCase && mine.dev, mine);
    case 'case.leg': return ok(isCase && hosp(e.to) && point(e.from) && between(e.min, 0, 1000), { ...mine, to: e.to, from: e.from, min: e.min, ...(Number.isFinite(e.start) && { start: e.start }), standby: hosp(e.standby) ? e.standby : null, env: cleanEnv(e.env, city) });
    case 'case.vitals': return ok(isCase, { ...mine, ...person, vitals: cleanVitals(e.vitals), ...(typeof e.vent === 'boolean' && { vent: e.vent }), ...(typeof e.critical === 'boolean' && { critical: e.critical }) });
    case 'case.beat': return ok(isCase && between(e.eta, 0, 1000), { ...mine, eta: e.eta });
    case 'case.stable': case 'case.arrive': case 'case.close': return ok(isCase, mine);
  }
  return null;
}
export const TYPES = ['env', 'clock', 'hosp.state', 'hosp.fresh', 'hosp.reply', 'hosp.prep', 'sms.in', 'case.open', 'case.take', 'case.leg', 'case.vitals', 'case.beat', 'case.stable', 'case.arrive', 'case.close'];
const match = (re, v) => typeof v === 'string' && re.test(v), between = (v, lo, hi) => Number.isFinite(v) && v >= lo && v <= hi;
function cleanEnv(env, city) {
  const o = {};
  if (between(env?.hour, 0, 24)) o.hour = env.hour;
  if (['dry', 'heavy', 'red'].includes(env?.rain)) o.rain = env.rain;
  if (env?.zones && typeof env.zones === 'object') o.zones = Object.fromEntries(city.floodZones.filter(z => ['open', 'slow', 'closed'].includes(env.zones[z.id])).map(z => [z.id, env.zones[z.id]]));
  return o;
}
function cleanVitals(v) {
  const o = {};
  for (const k of ['hr', 'bp', 'spo2', 'gcs']) if (between(v?.[k], 0, 400) || match(/^[\d./]{0,7}$/, v?.[k])) o[k] = v[k];
  return o;
}

// ---------- what each event does ----------
export function reduce(S, e, now, ctx) {
  S.rev++;
  switch (e.type) {
    case 'env': Object.assign(S.env, e.env); return;
    case 'clock': S.clock = clockAt(now, e.speed); return;
    case 'hosp.state': report(S, e.h, e.key, e.v, now); return;
    case 'hosp.fresh': for (const k in S.live[e.h]) S.live[e.h][k].t = now; return;
    case 'sms.in': readSMS(S, e, now, ctx); return;
    case 'case.open':
      if (S.cases[e.case]) return;
      S.cases[e.case] = { id: e.case, dev: e.dev ?? null, token: e.token, inc: e.inc, cond: e.cond, vent: !!e.vent, critical: !!e.critical, age: e.age, sex: e.sex, vitals: e.vitals || {}, origin: e.origin, opened: now, status: 'open', replies: {}, prep: {}, standby: null, hold: null, legs: [], beat: now };
      return;
  }
  const c = S.cases[e.case];
  if (!c || c.status === 'closed' || (c.dev && e.dev && c.dev !== e.dev)) return; // another crew's phone cannot touch this trip
  switch (e.type) {
    case 'case.take': c.dev ??= e.dev; c.beat = now; return;
    case 'case.leg': { // depart, change hospital, or move on after stabilising
      const moved = c.leg?.to !== e.to;
      if (moved) {
        if (c.leg) leave(S, c, now, ctx);
        c.alertAt = now; c.prep = {}; c.legs.push(e.to);
      }
      c.leg = { to: e.to, from: e.from, start: e.start ?? now, min: e.min, env: { ...S.env, ...e.env } };
      c.standby = e.standby ?? null; c.status = 'enroute'; c.arrivedAt = null; c.eta = { min: e.min, t: now }; c.beat = now;
      if (moved) text(S, e.to, c, toSMS(ctx.clin, c, e.min), now);
      return;
    }
    case 'case.vitals': // a patient can also get worse on the way, and the hospital must see that
      Object.assign(c.vitals, e.vitals); if (e.age !== undefined) c.age = e.age; if (e.sex) c.sex = e.sex;
      for (const k of ['vent', 'critical']) if (e[k] !== undefined && e[k] !== c[k]) { c[k] = e[k]; c.changed = now; }
      return;
    case 'case.beat': c.eta = { min: e.eta, t: now }; c.beat = now; return;
    case 'case.stable': c.critical = false; return;
    case 'hosp.reply': reply(S, c, e, now, ctx); return;
    case 'hosp.prep': if (c.leg?.to === e.h) c.prep[e.i] = e.on; return;
    case 'case.arrive': c.status = 'arrived'; c.arrivedAt = now; c.eta = { min: 0, t: now }; c.beat = now; return;
    case 'case.close': close(S, c, now, ctx); return;
  }
}

function report(S, h, key, v, now) {
  const l = S.live[h] ??= {};
  if (key === 'er' && v > 0) delete l.er; else l[key] = { v: Math.max(0, v), t: now }; // the ward is open unless someone says it is not
}
// Every answer teaches us this hospital's real odds. n = 1 to add, -1 to take back.
function learn(S, h, key, ok, n) {
  const s = (S.seen[h] ??= {})[key] ??= { y: 0, n: 0 };
  s[ok ? 'y' : 'n'] = Math.max(0, s[ok ? 'y' : 'n'] + n);
}
function release(S, c, now) {
  if (!c.hold) return;
  for (const k of c.hold.keys) { const b = S.live[c.hold.h]?.[k]; if (b) { b.v++; b.t = now; } }
  c.hold = null;
}
// Undo everything a hospital's last answer did, so a mistaken tap can be corrected.
function takeBack(S, c, h, now) {
  const r = c.replies[h]; if (!r) return;
  if (r.ok) { if (c.hold?.h === h) release(S, c, now); for (const k of r.taught) learn(S, h, k, true, -1); }
  else if (r.key) {
    learn(S, h, r.key, false, -1);
    if (S.live[h]?.[r.key]?.v === 0) { if (r.was) S.live[h][r.key] = r.was; else delete S.live[h][r.key]; } // unless they have reported something newer
  }
  delete c.replies[h];
}
// What this patient needs that this hospital has. They differ when a dying patient goes to the closest door.
const needsAt = (ctx, c, h) => { const caps = ctx.city.hospitals.find(x => x.id === h).caps; return needsFor(ctx.clin, c).filter(k => caps.includes(k)); };
function reply(S, c, e, now, ctx) {
  if (c.leg?.to !== e.h) return;                               // only the hospital we are driving to can answer
  takeBack(S, c, e.h, now);
  const needs = needsAt(ctx, c, e.h), l = S.live[e.h] ??= {};
  if (e.ok) {
    const hold = COUNTED.filter(k => needs.includes(k) && l[k]);
    // A count of zero only overrules a nurse's yes when another ambulance is holding that very bed.
    const heldByOther = k => Object.values(S.cases).some(o => o !== c && o.hold?.h === e.h && o.hold.keys.includes(k));
    const gone = hold.find(k => l[k].v <= 0 && now - l[k].t < HOLD_FRESH && heldByOther(k));
    if (gone) { c.replies[e.h] = { ok: false, t: now, held: gone, why: gone === 'icu' ? 'Last ICU bed is already held' : 'Last ventilator is already held' }; return; }
    const keys = hold.filter(k => l[k].v > 0); for (const k of keys) { l[k].v--; l[k].t = now; }
    c.hold = { h: e.h, keys };
    if (l.er) delete l.er;                                      // saying yes also means the ward is open
    for (const k of needs) learn(S, e.h, k, true, 1);
    c.replies[e.h] = { ok: true, t: now, taught: needs };
    c.okAt ??= {}; c.okAt[e.h] = now;
  } else {
    // A refusal is news for every other ambulance too, not only for this one.
    const key = e.key || (needs.includes('icu') ? 'icu' : 'er'), was = l[key] ? { ...l[key] } : null;
    report(S, e.h, key, 0, now); learn(S, e.h, key, false, 1);
    c.replies[e.h] = { ok: false, t: now, key, was, why: e.why || ctx.clin.resources[key].no };
  }
}
// The ambulance is going somewhere else: free the bed and tell the team to stand down.
function leave(S, c, now, ctx) {
  const h = c.leg.to, r = c.replies[h];
  if (r?.ok) { release(S, c, now); delete c.replies[h]; }       // coming back later needs a new yes
  if (c.status === 'enroute' && r?.ok !== false) { c.gone = { ...c.gone, [h]: now }; text(S, h, c, `TAYAAR ${c.id} is no longer coming to you. Please stand down. Thank you.`, now); }
}
function close(S, c, now, ctx) { // handover done: keep only what is needed for statistics
  for (const h in S.sms) S.sms[h] = S.sms[h].filter(m => m.case !== c.id);
  if (c.status === 'enroute') leave(S, c, now, ctx);           // cancelled on the way: free the bed, tell the team
  S.cases[c.id] = { id: c.id, token: c.token, inc: c.inc, cond: c.cond, gone: c.gone, status: 'closed', opened: c.opened, closed: now, done: c.status === 'arrived', notice: c.arrivedAt != null && c.okAt?.[c.leg?.to] != null ? c.arrivedAt - c.okAt[c.leg.to] : null, legs: c.legs, leg: { to: c.leg?.to }, replies: {}, vitals: {} };
}

// ---------- hospitals without the app: the same alert as a text message ----------
function text(S, h, c, body, now, me = false) {
  if (!S.sms) return;                                           // a crew phone does not hold other people's messages
  const l = S.sms[h] ??= []; l.push({ me, text: body, t: now, case: c?.id }); if (l.length > 14) l.shift();
}
export function parseReply(s) {
  const t = s.toUpperCase(), id = /\bT-[A-Z0-9]{1,10}\b/.exec(t)?.[0], rest = id ? t.replace(id, ' ') : t;
  const yes = /(^|\W)(1|READY|YES|HAAN|HO)(\W|$)/.test(rest), no = /(^|\W)(2|FULL|NO|NAHI)(\W|$)/.test(rest);
  return { id, ok: yes === no ? null : yes };
}
function readSMS(S, e, now, ctx) {
  const { id, ok } = parseReply(e.text), say = (m, c) => text(S, e.h, c, m, now);
  const coming = Object.values(S.cases).filter(c => c.status === 'enroute' && c.leg.to === e.h), open = coming.filter(c => !c.replies[e.h]);
  const c = id ? coming.find(c => c.id === id) : open.length === 1 ? open[0] : open.length ? null : coming.at(-1);
  text(S, e.h, c, e.text, now, true);
  if (!coming.length || (id && !c)) return say('TAYAAR: no such ambulance is on its way to you.');
  if (ok === null) return say('TAYAAR: reply 1 if you are ready, 2 if you are full.', c);
  if (!c) return say(`TAYAAR: ${open.length} ambulances are waiting. Add the number, like: ${open[0].id} 1`);
  reply(S, c, { h: e.h, ok }, now, ctx);
  const r = c.replies[e.h];
  say(r.ok ? `TAYAAR ${c.id}: marked READY. Thank you, please prepare.` : ok ? `TAYAAR ${c.id}: ${r.why}. Marked FULL, the crew is being told.` : `TAYAAR ${c.id}: marked FULL. The crew is being sent elsewhere.`, c);
}

// ---------- housekeeping, every few seconds ----------
// A trip sent from the control room has no phone on board, so it arrives on schedule by itself.
// Forgotten trips are closed, which erases their details. Returns the ids that were closed.
export function sweep(S, now, ctx) {
  const closed = [];
  for (const h of ctx.city.hospitals) if (h.feed === 'live') for (const k in S.live[h.id]) if (k !== 'er') S.live[h.id][k].t = Math.max(S.live[h.id][k].t, now - 0.5);
  for (const c of Object.values(S.cases)) {
    if (c.status === 'closed') { if (now - c.closed > 1440) delete S.cases[c.id]; continue; }
    if (c.status === 'enroute' && !c.dev && now >= c.leg.start + c.leg.min && !(c.replies[c.leg.to]?.ok === false)) { c.status = 'arrived'; c.arrivedAt = now; c.eta = { min: 0, t: now }; c.beat = now; S.rev++; }
    if ((c.status === 'arrived' && !c.dev && now - c.arrivedAt > 10) || now - c.beat > FORGET) { close(S, c, now, ctx); closed.push(c.id); S.rev++; }
  }
  return closed;
}

// ---------- who sees what ----------
// Patients already on their way to each hospital, by what they will need there.
export function ahead(S, clin, except) {
  const out = {};
  for (const c of Object.values(S.cases)) {
    if (c.id === except || !c.leg || (c.status !== 'enroute' && c.status !== 'arrived') || c.replies[c.leg.to]?.ok === false) continue;
    const l = out[c.leg.to] ??= { er: 0 }; l.er++;
    for (const k of needsFor(clin, c)) if (!(c.hold?.h === c.leg.to && c.hold.keys.includes(k))) l[k] = (l[k] || 0) + 1; // a held bed is already off the count
  }
  return out;
}
export function project(S, role, id, ctx, now) {
  const base = { now, rev: S.rev, rate: S.clock.rate, wiped: S.wiped };
  if (role === 'ops') return { ...base, env: S.env, live: S.live, seen: S.seen, cases: S.cases, sms: S.sms };
  if (role === 'crew') { // one ambulance sees its own patient, and only counts for everyone else
    const all = Object.values(S.cases), own = all.filter(c => id && c.dev === id && c.status !== 'closed');
    return {
      ...base, env: S.env, live: S.live, seen: S.seen, cases: Object.fromEntries(own.map(c => [c.id, c])), ahead: ahead(S, ctx.clin, own[0]?.id),
      jobs: all.filter(c => !c.dev && c.status === 'enroute').slice(-3).map(c => ({ id: c.id, cond: c.cond, critical: c.critical, to: c.leg.to })),
    };
  }
  if (role === 'hospital') {
    const alerts = [];
    for (const c of Object.values(S.cases)) {
      const left = c.gone?.[id] != null && now - c.gone[id] < STAND_DOWN;
      if (c.status === 'open') continue;
      if (c.status === 'closed') { if (left) alerts.push({ id: c.id, kind: 'gone', cond: c.cond }); continue; }
      const r = c.replies[id], seenReply = r && { ok: r.ok, t: r.t, why: r.why, key: r.key };
      if (c.leg.to === id) alerts.push({ id: c.id, kind: 'incoming', cond: c.cond, vent: c.vent, critical: c.critical, age: c.age, sex: c.sex, vitals: c.vitals, eta: c.eta, beat: c.beat, phone: !!c.dev, alertAt: c.alertAt, changed: c.changed, status: c.status, reply: seenReply, prep: c.prep, held: c.hold?.h === id ? c.hold.keys : [] });
      else if (left) alerts.push({ id: c.id, kind: 'gone', cond: c.cond });
      else if (c.standby === id && !c.replies[c.leg.to]?.ok) alerts.push({ id: c.id, kind: 'standby', cond: c.cond });
    }
    return { ...base, live: S.live[id] || {}, seen: S.seen[id] || {}, alerts, sms: S.sms[id] || [] };
  }
  if (role === 'family') {
    const c = Object.values(S.cases).find(c => c.token && c.token === id);
    if (!c) return { ...base, missing: true };
    const h = ctx.city.hospitals.find(h => h.id === c.leg?.to);
    return { ...base, status: c.status === 'closed' && !c.done ? 'ended' : c.status, hospital: h && { name: h.name, area: h.area, at: h.at }, eta: c.eta, ready: !!c.replies[c.leg?.to]?.ok, moved: new Set(c.legs).size > 1 };
  }
  return { ...base, error: 'unknown role' };
}
