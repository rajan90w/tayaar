// What several screens share: the loaded city, starting places, and how certainty is drawn.
import { buildGraph, createMatcher, snap, along } from './engine.js';
import { net, J, now, hosp } from './link.js'; import { esc, mins, pc } from './ui.js'; import { talk } from './i18n.js';

export let G, M, base, PLACES, RAIN; // PLACES: where the demo can start. RAIN: which low-lying spots go under in which rain; the control room can change each one by hand
export async function loadCity() {
  const [roads, map] = await Promise.all([J('/roads.json'), J('/map.json').catch(() => null), ...['600 14px', '400 12px'].map(f => document.fonts.load(f + ' Mukta').catch(() => { }))]);
  base = map; G = buildGraph(roads); M = createMatcher(G, net.city, net.clin); PLACES = net.city.places; RAIN = { dry: {}, ...net.city.rain };
}
// Made-up patients, so the demo has something to show. A field trial starts with empty boxes.
const DEMO = {
  stemi: { age: '55-64', sex: 'M', vitals: { hr: 112, bp: '94/60', spo2: 93, gcs: 15 } }, stroke: { age: '65-74', sex: 'F', vitals: { hr: 88, bp: '186/104', spo2: 96, gcs: 12 } },
  trauma: { age: '25-34', sex: 'M', vitals: { hr: 128, bp: '86/50', spo2: 92, gcs: 11 } }, obs: { age: '25-34', sex: 'F', vitals: { hr: 132, bp: '80/48', spo2: 95, gcs: 14 } },
  resp: { age: '45-54', sex: 'F', vitals: { hr: 118, bp: '130/80', spo2: 82, gcs: 13 } }, other: { age: '35-44', sex: 'M', vitals: { hr: 104, bp: '108/70', spo2: 95, gcs: 13 } },
};
export const demoPatient = (cond, critical) => { const d = DEMO[cond] || { vitals: {} }; return critical ? { ...d, vitals: { gcs: 3 } } : d; };
export const AGES = ['0-4', '5-14', '15-24', '25-34', '35-44', '45-54', '55-64', '65-74', '75-84', '85+'];
export const VITALS = [['hr', 'Pulse'], ['bp', 'BP'], ['spo2', 'SpO2'], ['gcs', 'GCS']];

export const conditions = incident => Object.entries(net.clin.conditions).filter(([, c]) => incident || !c.incident);
export const prepList = c => (c.critical ? net.clin.critical : net.clin.conditions[c.cond]).prep;
export const lower = l => /^[A-Z]{2}/.test(l) ? l : l[0].toLowerCase() + l.slice(1);

// ---------- trips ----------
export function legEvent(c, to, from, standby, env) { const e = structuredClone(env), r = M.route(snap(G, from), to, e); return { type: 'case.leg', case: c, to, from, standby, env: e, min: r.min, start: now() }; }
const routes = new Map();
export function legRoute(l) {
  const k = JSON.stringify([l.from, l.to, l.env]);
  if (!routes.has(k)) { if (routes.size > 150) routes.delete(routes.keys().next().value); routes.set(k, M.route(snap(G, l.from), l.to, l.env)); }
  return routes.get(k);
}
export const position = c => c.leg?.from ? along(legRoute(c.leg), Math.max(0, now() - c.leg.start)) : c.origin;
export const left = c => c.status === 'enroute' ? Math.max(0, c.eta.min - (now() - c.eta.t)) : 0;
export const replies = c => Object.fromEntries(Object.entries(c?.replies || {}).map(([h, r]) => [h, r.ok ? 'yes' : 'no']));

// ---------- how sure are we ----------
const english = talk('en');
// Solid bar: somebody told us. Hatched: only the usual odds. It fades from one to the other as a report gets old.
export function need(p, t = english) {
  const r = net.clin.resources[p.key], f = Math.round(p.fresh * 100), up = p.v > 0, counted = !r.serves;
  const say = p.age === null ? t('odds', { p: pc(p.p) }) : `${up ? (counted ? t('free', { n: p.v }) : t('up')) : t('down')}, ${p.age < 2 ? t('now') : t('ago', { m: mins(p.age) })}`;
  return `<div class="need"><span>${r.label}</span><span class="sm ${p.age === null ? 'mut' : up ? 'ok' : 'no'}">${say}${p.ahead ? `<span class="mut">, ${t('coming', { n: p.ahead })}</span>` : ''}</span><div class="cert" title="Solid: reported. Hatched: estimate."><i class="${up ? 'f' : 'x'}" style="width:${f}%"></i><i class="g" style="width:${Math.round((100 - f) * p.p)}%"></i></div></div>`;
}
export function why(r, best, t = english) {
  const n = r.nearest; if (!n || n.id === best.id) return t('also');
  const h = hosp(n.id).name, m = mins(n.eta), x = n.missing.map(k => lower(net.clin.resources[k].label));
  return x.length ? t('lacks', { h, m, x: x.length > 1 ? x.slice(0, -1).join(', ') + t('or') + x.at(-1) : x[0] }) : t('unsure', { h, m, p: pc(n.ready.p) });
}
export const tone = p => p > .6 ? 'good' : p > .25 ? 'maybe' : 'bad';
export const nearestName = p => { let best = '', d = Infinity; for (const [name, lat, lon] of base?.labels || []) { const q = (lat - p[0]) ** 2 + (lon - p[1]) ** 2; if (q < d) { d = q; best = name; } } return best; };
export { esc };
