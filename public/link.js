// The link between this screen and everyone else: a live server when there is one, otherwise the same
// rules running inside this browser. An outbox keeps every tap made while there is no signal.
import { reduce, clockNow } from './state.js'; import { createLocal } from './local.js'; import { hex, query } from './ui.js';

export const net = { S: null, city: null, clin: null, info: null, local: null, offline: false, down: false, box: [] };
export const lost = () => net.offline || net.down;
export const hosp = id => net.city.hospitals.find(h => h.id === id);
// Which hospital a desk or duty phone belongs to: the one in its address, or this city's example.
export const ours = kind => (hosp(query.get('id')) || hosp(net.city.start?.[kind]) || net.city.hospitals[0]).id;
export const full = h => h.name.includes(h.area) ? h.name : `${h.name}, ${h.area}`;
export const J = u => fetch(u).then(r => r.json());
let clock = { at: Date.now(), now: 1000, rate: 1 / 6000 }, role, rid = '', onView = () => { }, sock, opened = 0, heard = 0, keep = false;
// The guided demo runs in frames. Its phone gets its own memory, so it never mixes with a crew tab next to it.
const store = window.top === window ? localStorage : sessionStorage;
export const dev = store.dev ||= hex(8); // this phone's own id: a trip belongs to the phone that opened it
export const now = () => clockNow(clock);
export const paused = () => clock.rate === 0;
export const realSeconds = m => clock.rate ? m / clock.rate / 1000 : 0;
export const realTime = () => Math.abs(clock.rate * 60000 - 1) < 0.01; // field trial: the clock runs at true speed

const get = (u, ms) => fetch(u, { cache: 'no-store', signal: AbortSignal.timeout?.(ms) });
const inBuilding = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(location.hostname);

// Is there a Tayaar server here, or is this static hosting such as Vercel? The answer is remembered, so
// a phone that starts in a dead zone does not guess, and a slow network cannot hold up the first screen.
export async function boot() {
  let mode = localStorage.mode;
  const rules = Promise.all([J('/city.json'), J('/clinical.json')]);
  try {
    const r = await get('/api/info', mode ? 2000 : 4000), info = r.ok && (r.headers.get('content-type') || '').includes('json') ? await r.json() : null;
    mode = info?.tayaar ? 'server' : 'local'; if (info?.tayaar) net.info = info;
  } catch { mode ||= inBuilding ? 'server' : 'local'; }
  localStorage.mode = mode;
  [net.city, net.clin] = await rules;
  if (mode === 'local') net.local = createLocal(net.city, net.clin);
}
// A private link carries its key after the #, which browsers never send in an address or a log.
export async function signIn(who, key) {
  const r = await fetch('/api/login', { method: 'POST', body: JSON.stringify({ who, key }) });
  if (r.ok) net.info = await (await get('/api/info', 4000)).json();
  return r.ok ? null : (await r.json()).error;
}
export const linkKey = () => /[#&]k=([\w-]+)/.exec(location.hash)?.[1];

function take(v) {
  if (v.error) return;
  net.down = false; clock = { at: Date.now(), now: v.now, rate: v.rate }; net.S = v;
  if (v.cases) for (const e of net.box) reduce(v, e, now(), net); // on top of the news, what we did that the server has not counted yet
  if (keep) remember();
  onView();
}
// The crew phone can be reloaded, or restarted by Android, in the middle of a dead zone.
const remember = () => { try { store.last = JSON.stringify({ ...net.S, now: now(), at: Date.now() }); store.outbox = JSON.stringify(net.box); } catch { /* storage full: carry on from memory */ } };
function recall() {
  try { net.box = JSON.parse(store.outbox || '[]'); } catch { net.box = []; }
  try { const l = JSON.parse(store.last); if (l.cases && Date.now() - l.at < 6 * 3600e3) { net.S = l; clock = { at: l.at, now: l.now, rate: l.rate }; } } catch { /* first run */ }
}
export function connect(r, id, draw, { outbox = false } = {}) {
  role = r; rid = id || ''; onView = draw; keep = outbox; if (outbox && !net.S) recall();
  open(); if (net.S) onView();
}
const q = () => `role=${role}&id=${encodeURIComponent(rid)}`;
function open() {
  sock?.close(); sock = null; if (net.offline || !role) return;
  if (net.local) { sock = net.local.stream(role, rid, take); return; }
  const s = sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/live?${q()}`); opened = heard = Date.now();
  s.onmessage = e => { if (s !== sock) return; heard = Date.now(); take(JSON.parse(e.data)); };
  s.onclose = () => { if (s === sock) { sock = null; if (Date.now() - opened > 3000) check(); } }; // refused at once? then the 2 s timer below asks, instead of hammering the server
}
let checking = false;
async function check() { // closed or gone quiet: ask once over plain HTTP before telling anyone the signal is gone
  if (net.local || net.offline || !role || checking || (sock && Date.now() - heard < 12000)) return; checking = true;
  try {
    const r = await get('/api/view?' + q(), 3000);
    if (r.status === 401) return location.reload(); // signed out: the page then asks to sign in again
    take(await r.json()); if (!net.offline) open();
  } catch { if (!net.offline) { net.down = true; onView(); } }
  checking = false;
}
addEventListener('online', check); addEventListener('offline', () => { if (!net.local) { net.down = true; onView(); } });
export function setOffline(on) { net.offline = on; if (on) { sock?.close(); sock = null; } else { net.down = false; open(); flush(); } onView(); }

let flushing = false;
export async function flush() {
  if (net.offline || flushing || !net.box.length) return; flushing = true; const n = net.box.length, some = net.box.slice(0, n);
  try {
    const ok = net.local ? (await net.local.post(some), true) : (await fetch('/api/events', { method: 'POST', body: JSON.stringify(some), signal: AbortSignal.timeout?.(6000) })).ok;
    if (ok) { net.box.splice(0, n); if (keep) remember(); }
  } catch { net.down = true; onView(); }
  flushing = false; if (net.box.length && !net.down) flush();
}
setInterval(() => { check(); flush(); }, 2000);
// Shown on this screen at once, then sent. Every event has its own id, so sending twice changes nothing.
export function post(...events) {
  for (const e of events) { const x = { eid: hex(8), ...e }; net.box.push(x); if (net.S?.cases) reduce(net.S, x, now(), net); }
  if (keep && net.S) remember(); onView(); return flush();
}
// For a page that is closing: it goes out even though nobody will hear the answer.
export function farewell(e) { const l = [{ eid: hex(8), ...e }]; if (net.local) net.local.last(l); else fetch('/api/events', { method: 'POST', body: JSON.stringify(l), keepalive: true }).catch(() => { }); }
export const reset = () => net.local ? net.local.reset() : fetch('/api/reset', { method: 'POST' });
export const look = () => net.local ? Promise.resolve(net.local.view('ops')) : J('/api/view?role=ops');

// Address other phones can reach: on a laptop, "localhost" means nothing to them.
export const publicOrigin = () => inBuilding && /^(localhost|127\.)/.test(location.hostname) ? net.info?.lan?.[0] || location.origin : location.origin;
export { query };
