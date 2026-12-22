// Event reducer + per-role projections. The server is the only writer; privacy is enforced here,
// before anything leaves the server, not by hiding fields in the browser.
import { needsFor } from './engine.js';
export const MIN_MS = 6000; // demo clock: 1 simulated minute = 6 real seconds
const HOLD_FRESH = 10;

export function seed(city, clin, now) {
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
  return { env: { hour: 18.5, rain: 'dry', zones: {} }, live, cases: {}, rev: 0 };
}
export const releaseHold = (S, c, now) => {
  if (!c.hold) return; const b = S.live[c.hold]?.icu; if (b) { b.v++; b.t = now; } c.hold = null;
};
export function reduce(S, e, now, ctx) {
  const c = e.case && S.cases[e.case]; S.rev++;
  switch (e.type) {
    case 'env': Object.assign(S.env, e.env); return;
    case 'hosp.state': (S.live[e.h] ??= {})[e.key] = { v: Math.max(0, e.v), t: now }; return;
    case 'hosp.fresh': for (const k in S.live[e.h] || {}) S.live[e.h][k].t = now; return;
    case 'case.open':
      if (S.cases[e.case]) return;
      S.cases[e.case] = { id: e.case, token: e.token, cond: e.cond, vent: !!e.vent, critical: !!e.critical, age: e.age, sex: e.sex, vitals: e.vitals || {}, origin: e.origin, opened: now, status: 'open', replies: {}, standby: null, hold: null, legs: [], beat: now };
      return;
  }
  if (!c || c.status === 'closed') return;
  switch (e.type) {
    case 'case.leg': // depart, reroute or divert
      if (c.leg && c.leg.to !== e.to) { releaseHold(S, c, now); c.alertAt = now; }
      if (!c.leg) c.alertAt = now;
      c.leg = { to: e.to, from: e.from, start: e.start ?? now, min: e.min, env: e.env }; c.legs.push(e.to);
      c.standby = e.standby ?? null; c.status = 'enroute'; c.eta = { min: e.min, t: now }; c.beat = now; return;
    case 'case.vitals': Object.assign(c.vitals, e.vitals); return;
    case 'case.beat': c.eta = { min: e.eta, t: now }; c.beat = now; return;
    case 'hosp.reply': {
      if (c.leg?.to !== e.h && c.standby !== e.h) return;
      if (e.ok) {
        const icu = S.live[e.h]?.icu, needs = needsFor(ctx.clin, c);
        if (needs.includes('icu') && c.hold !== e.h && c.leg?.to === e.h) {
          if (icu && icu.v <= 0 && now - icu.t < HOLD_FRESH) { c.replies[e.h] = { ok: false, t: now, why: 'Last ICU bed is already held' }; return; }
          if (icu) { icu.v = Math.max(0, icu.v - 1); icu.t = now; c.hold = e.h; }
        }
        c.replies[e.h] = { ok: true, t: now };
      } else { if (c.hold === e.h) releaseHold(S, c, now); c.replies[e.h] = { ok: false, t: now, why: e.why || 'Cannot take this patient' }; }
      return;
    }
    case 'case.arrive': c.status = 'arrived'; c.eta = { min: 0, t: now }; return;
    case 'case.close': // handover done: keep only what is needed for audit statistics
      S.cases[c.id] = { id: c.id, token: c.token, cond: c.cond, status: 'closed', opened: c.opened, closed: now, legs: c.legs, leg: { to: c.leg?.to }, replies: {}, vitals: {} };
  }
}
export function project(S, role, id, ctx, now) {
  const base = { now, rev: S.rev, clock: { at: Date.now(), now } };
  if (role === 'ops') return { ...base, env: S.env, live: S.live, cases: S.cases };
  if (role === 'hospital') {
    const alerts = [];
    for (const c of Object.values(S.cases)) {
      if (c.status !== 'enroute' && c.status !== 'arrived') continue;
      const r = c.replies[id];
      if (c.leg.to === id) alerts.push({ id: c.id, kind: 'incoming', cond: c.cond, vent: c.vent, critical: c.critical, age: c.age, sex: c.sex, vitals: c.vitals, eta: c.eta, beat: c.beat, alertAt: c.alertAt, status: c.status, reply: r });
      else if (c.standby === id) alerts.push({ id: c.id, kind: 'standby', cond: c.cond, reply: r });
    }
    return { ...base, live: S.live[id] || {}, alerts };
  }
  if (role === 'family') {
    const c = Object.values(S.cases).find(c => c.token && c.token === id);
    if (!c) return { ...base, missing: true };
    const h = ctx.city.hospitals.find(h => h.id === c.leg?.to);
    return { ...base, status: c.status, hospital: h && { name: h.name, area: h.area, at: h.at }, eta: c.eta, ready: !!c.replies[c.leg?.to]?.ok, moved: new Set(c.legs).size > 1 };
  }
  return { ...base, error: 'unknown role' };
}
