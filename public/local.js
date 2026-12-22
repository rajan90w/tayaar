// Hosted-demo mode: when there is no Tayaar server (static hosting such as Vercel), run the same
// reducer and the same per-role projections in this browser. Each visitor gets a private demo that
// syncs across their own tabs. On a real server, privacy filtering happens on the server instead.
import { seed, reduce, project, MIN_MS } from './state.js';
const KEY = 'tayaar-demo', bus = new BroadcastChannel(KEY), subs = new Set();
export function createLocal(city, clin) {
  const ctx = { city, clin }, now = d => (Date.now() - d.t0) / MIN_MS + 1000;
  const fresh = () => { const d = { t0: Date.now(), seen: [] }; d.S = seed(city, clin, now(d)); return d; };
  const load = () => { try { const d = JSON.parse(localStorage[KEY]); if (Date.now() - d.t0 < 6 * 3600e3) return d; } catch { } return fresh(); };
  const save = d => { localStorage[KEY] = JSON.stringify(d); };
  const locked = f => navigator.locks ? navigator.locks.request(KEY, f) : f();
  const view = (role, id) => {
    const d = load(); if (!localStorage[KEY]) save(d);
    for (const h of city.hospitals) if (h.feed === 'live') for (const k in d.S.live[h.id]) d.S.live[h.id][k].t = Math.max(d.S.live[h.id][k].t, now(d) - 0.5);
    return project(d.S, role, id, ctx, now(d));
  };
  const tell = () => subs.forEach(f => f()), changed = () => { tell(); bus.postMessage(1); };
  bus.onmessage = tell;
  return {
    view,
    post: l => locked(() => { const d = load(); for (const e of l) if (!d.seen.includes(e.eid)) { d.seen.push(e.eid); reduce(d.S, e, now(d), ctx); } d.seen = d.seen.slice(-500); save(d); }).then(changed),
    reset: () => locked(() => save(fresh())).then(changed),
    stream(role, id, cb) { const f = () => cb(view(role, id)); subs.add(f); const t = setInterval(f, 5000); setTimeout(f); return { close() { subs.delete(f); clearInterval(t); } }; },
  };
}
