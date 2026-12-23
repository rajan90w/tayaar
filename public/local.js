// Hosted-demo mode: when there is no Tayaar server (static hosting such as Vercel), run the same
// rules and the same per-role views in this browser. Each visitor gets a private demo that syncs
// between their own tabs. On a real server, privacy filtering happens on the server instead.
import { seed, clean, reduce, project, sweep, clockNow } from './state.js';
const KEY = 'tayaar-demo', SHAPE = 2, KEEP = 6 * 3600e3, subs = new Set();

export function createLocal(city, clin) {
  const ctx = { city, clin }, now = d => clockNow(d.S.clock);
  const fresh = () => ({ shape: SHAPE, at: Date.now(), swept: 0, S: seed(city, clin), done: [] });
  const load = () => { try { const d = JSON.parse(localStorage[KEY]); if (d.shape === SHAPE && Date.now() - d.at < KEEP) return d; } catch { /* first visit */ } const d = fresh(); save(d); return d; };
  const save = d => { d.at = Date.now(); localStorage[KEY] = JSON.stringify(d); };
  const locked = async f => navigator.locks ? navigator.locks.request(KEY, f) : f(); // one tab writes at a time
  const view = (role, id) => { const d = load(); return project(d.S, role, id, ctx, now(d)); };
  const tell = () => subs.forEach(f => f());
  addEventListener('storage', e => { if (e.key === KEY) tell(); }); // another tab wrote. This arrives together with the data, unlike a message between tabs, which can be early
  setInterval(() => locked(() => { const d = load(); if (Date.now() - d.swept < 4500) return; d.swept = Date.now(); sweep(d.S, now(d), ctx); save(d); tell(); }), 5000);
  // What we write takes a moment to reach the other tabs, so the next one in line may still save an older copy over
  // it. Look again a little later: what got through is skipped, what was lost goes in again. f says if it wrote.
  const sure = async f => { await locked(f); tell(); for (const ms of [80, 400, 1500]) setTimeout(async () => { if (await locked(f)) tell(); }, ms); };
  const apply = l => {
    const d = load(); let any = false; for (const raw of l) { const e = clean(raw, ctx); if (!e || d.done.includes(e.eid)) continue; d.done.push(e.eid); reduce(d.S, e, now(d), ctx); any = true; }
    if (any) { d.done = d.done.slice(-500); save(d); } return any;
  };
  return {
    view, last: l => { apply(l); tell(); }, // for a page that is closing and cannot wait for its turn
    post: l => { let era; return sure(() => { const { wiped = 0 } = load().S; era ??= wiped; return wiped === era && apply(l); }); }, // nothing comes back after a reset
    reset: () => { const at = Date.now(); return sure(() => { if (load().S.wiped >= at) return false; const d = fresh(); d.S.wiped = at; save(d); return true; }); },
    stream(role, id, cb) { const f = () => cb(view(role, id)); subs.add(f); setTimeout(f); return { close() { subs.delete(f); } }; },
  };
}
