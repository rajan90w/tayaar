import * as E from './engine.js'; import { CityMap } from './map.js'; import { reduce, MIN_MS } from './state.js'; import { createLocal } from './local.js';
const app = document.getElementById('app'), q = new URLSearchParams(location.search), page = location.pathname;
const J = u => fetch(u).then(r => r.json());
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mins = m => Math.max(0, Math.round(m)), pc = p => Math.round(p * 100) + '%';
const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
let city, clin, M, G, S, clock = { at: Date.now(), now: 1000 };
const now = () => clock.now + (Date.now() - clock.at) / MIN_MS;
const hosp = id => city.hospitals.find(h => h.id === id);

// Patch the DOM in place, so a refresh never steals a tap or the keyboard focus.
function morph(a, b) {
  for (let i = 0; i < b.childNodes.length; i++) {
    const n = b.childNodes[i], o = a.childNodes[i];
    if (!o) { a.append(n.cloneNode(true)); continue; }
    if (o.nodeType !== n.nodeType || o.nodeName !== n.nodeName) { o.replaceWith(n.cloneNode(true)); continue; }
    if (n.nodeType === 3) { if (o.data !== n.data) o.data = n.data; continue; }
    if (o.dataset?.keep !== undefined) continue;
    for (const { name } of [...o.attributes]) if (!n.hasAttribute(name)) { o.removeAttribute(name); if (name === 'checked') o.checked = false; }
    for (const { name, value } of n.attributes) if (o.getAttribute(name) !== value) { o.setAttribute(name, value); if (name === 'value' && o !== document.activeElement) o.value = value; if (name === 'checked') o.checked = true; }
    morph(o, n);
  }
  while (a.childNodes.length > b.childNodes.length) a.lastChild.remove();
}
const paint = (el, html) => { const t = document.createElement('template'); t.innerHTML = html.replace(/>\s+</g, '><'); morph(el, t.content); };
const acts = {};
app.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && b.type !== 'checkbox' && b.tagName !== 'SELECT' && b.type !== 'range') acts[b.dataset.a]?.(b.dataset.v, b); });
app.addEventListener('change', e => { const b = e.target.closest('[data-a]'); if (b) acts[b.dataset.a]?.(b.type === 'checkbox' ? b.checked : b.value, b); });

// Use the live server when there is one; otherwise the in-browser demo. Remembered so a phone that
// starts with no signal does not mistake a dead zone for static hosting.
let local = null;
async function pickBackend() {
  let mode = sessionStorage.mode || localStorage.mode;
  try { const x = await fetch('/api/view?role=probe', { cache: 'no-store' }); mode = x.ok && (x.headers.get('content-type') || '').includes('json') ? 'server' : 'local'; } catch { }
  localStorage.mode = mode || 'server';
  if (mode === 'local') local = createLocal(...await Promise.all([J('/city.json'), J('/clinical.json')]));
}
// ---------- link to server, with an outbox for dead zones ----------
let es, offline = false, down = false, role, rid, onView = () => {}, box = [];
const useBox = page === '/crew'; if (useBox) try { box = JSON.parse(localStorage.outbox || '[]'); } catch { box = []; }
const lost = () => offline || down;
const saveBox = () => { if (useBox) localStorage.outbox = JSON.stringify(box); };
function take(v) { down = false; clock = { at: Date.now(), now: v.now }; S = v; if (useBox) { for (const e of box) reduce(S, e, now(), { clin }); try { localStorage.last = JSON.stringify(v); } catch { } } onView(); }
function connect(r, id = '') { role = r; rid = id; es?.close(); if (offline) return; if (local) { es = local.stream(r, id, take); return; } es = new EventSource(`/api/stream?role=${r}&id=${encodeURIComponent(id)}`); es.onmessage = e => take(JSON.parse(e.data)); es.onerror = () => { down = true; onView(); }; }
let flushing = false;
async function flush() {
  if (offline || flushing || !box.length) return; flushing = true; const n = box.length;
  try { const ok = local ? (await local.post(box.slice(0, n)), true) : (await fetch('/api/events', { method: 'POST', body: JSON.stringify(box.slice(0, n)) })).ok; if (ok) { box.splice(0, n); saveBox(); } } catch { down = true; } flushing = false;
}
setInterval(flush, 2000);
function post(...ev) { for (const e of ev) { const x = { eid: hex(8), ...e }; box.push(x); if (role === 'ops' && S) reduce(S, x, now(), { clin }); } saveBox(); onView(); return flush(); }

// ---------- shared pieces ----------
const need = p => {
  const r = clin.resources[p.key], f = Math.round(p.fresh * 100), up = p.v > 0;
  const say = p.age === null ? 'no feed, usual odds ' + pc(p.p) : `${up ? (['icu', 'vent'].includes(p.key) ? p.v + ' free' : 'ready') : 'not available'}, ${p.age < 2 ? 'just now' : mins(p.age) + ' min ago'}`;
  return `<div class="need"><span>${r.label}</span><span class="sm ${p.age === null ? 'mut' : up ? 'ok' : 'no'}">${say}</span><div class="cert" title="Solid: reported. Hatched: estimate."><i class="${up ? 'f' : 'x'}" style="width:${f}%"></i><i class="g" style="width:${Math.round((100 - f) * p.p)}%"></i></div></div>`;
};
const rain = { dry: {}, heavy: { hindmata: 'slow', kurla: 'slow', milan: 'slow', kings: 'slow', andheri: 'slow' }, red: { hindmata: 'closed', kurla: 'closed', milan: 'closed', andheri: 'closed', kings: 'slow', dadar: 'slow', sion: 'slow', chembur: 'slow', malad: 'slow' } };
const clockText = h => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round(h % 1 * 60)).padStart(2, '0')}`;
const logo = `<a class="logo" href="/"><img src="/icon.svg" alt="">Tayaar</a>`;
const PLACES = { 'Kurla, near LBS Marg': [19.0745, 72.8860], 'Ghatkopar East': [19.0860, 72.9080], 'Dadar West': [19.0180, 72.8400], 'Andheri East': [19.1150, 72.8600], 'Govandi': [19.0550, 72.9150], 'Mulund West': [19.1720, 72.9500], 'Borivali West': [19.2300, 72.8500], 'Vashi': [19.0750, 72.9980] };
const legEvent = (c, to, from, standby) => { const env = structuredClone(S.env), r = M.route(E.snap(G, from), to, env); return { type: 'case.leg', case: c, to, from, standby, env, min: r.min, start: now() }; };
const routes = new Map();
const legRoute = l => { const k = JSON.stringify([l.from, l.to, l.env]); if (!routes.has(k)) routes.set(k, M.route(E.snap(G, l.from), l.to, l.env)); return routes.get(k); };
const demoPatient = { stemi: { age: '55-64', sex: 'M', vitals: { hr: 112, bp: '94/60', spo2: 93, gcs: 15 } }, stroke: { age: '65-74', sex: 'F', vitals: { hr: 88, bp: '186/104', spo2: 96, gcs: 12 } }, trauma: { age: '25-34', sex: 'M', vitals: { hr: 128, bp: '86/50', spo2: 92, gcs: 11 } }, obs: { age: '25-34', sex: 'F', vitals: { hr: 132, bp: '80/48', spo2: 95, gcs: 14 } }, resp: { age: '45-54', sex: 'F', vitals: { hr: 118, bp: '130/80', spo2: 82, gcs: 13 } } };
const why = (r, b) => { const n = r.nearest; if (!n || n.id === b.id) return 'It is also the closest hospital.'; const miss = n.missing.map(k => { const l = clin.resources[k].label; return /^[A-Z]{2}/.test(l) ? l : l[0].toLowerCase() + l.slice(1); }); return `${hosp(n.id).name} is closer (${mins(n.eta)} min) but ${miss.length ? 'has no ' + miss.join(' or ') : `is only ${pc(n.ready.p)} likely to be ready`}.`; };

// ---------- dispatch ----------
async function dispatch() {
  await loadCity(); const L = { cond: 'stemi', vent: false, critical: false, origin: PLACES['Kurla, near LBS Marg'] };
  app.innerHTML = `<div class="disp"><aside class="stack" id="l"></aside><div class="map" id="m"><div class="hint">Tap the map to place the patient. Scroll to zoom.</div></div><aside class="stack" id="r"></aside></div>`;
  const map = new CityMap(document.getElementById('m'), G, city, { onPick: p => { L.origin = p; draw(true); } });
  acts.cond = v => { L.cond = v; draw(true); }; acts.vent = v => { L.vent = v; draw(true); }; acts.crit = v => { L.critical = v; draw(true); };
  acts.hour = v => post({ type: 'env', env: { hour: +v } }); acts.rain = v => post({ type: 'env', env: { rain: v, zones: rain[v] } });
  acts.zone = v => { const o = ['open', 'slow', 'closed'], z = S.env.zones[v] || 'open'; post({ type: 'env', env: { zones: { ...S.env.zones, [v]: o[(o.indexOf(z) + 1) % 3] } } }); };
  acts.send = v => { const id = 'T-' + (1000 + Math.floor(Math.random() * 9000)); post({ type: 'case.open', case: id, token: hex(12), cond: L.cond, vent: L.vent, critical: L.critical, origin: L.origin, ...demoPatient[L.cond] }, legEvent(id, v, L.origin, L.last.list.find(a => a.id !== v)?.id)); };
  let sig = '';
  const draw = refit => {
    if (!S) return; const e = S.env, cs = Object.values(S.cases).filter(c => c.status !== 'closed');
    const r = L.last = M.rank({ origin: L.origin, cond: L.cond, vent: L.vent, critical: L.critical, env: e, live: S.live, now: now() }), b = L.critical ? r.stabilise : r.list[0], n = r.nearest;
    paint(document.getElementById('l'), `${logo}<div><h3>What is wrong?</h3></div><div class="conds">${Object.entries(clin.conditions).map(([k, c]) => `<button data-a="cond" data-v="${k}" class="${L.cond === k ? 'on' : ''}">${c.label}</button>`).join('')}</div>
      <label class="chk"><input type="checkbox" data-a="vent" ${L.vent ? 'checked' : ''}>Needs a ventilator</label><label class="chk"><input type="checkbox" data-a="crit" ${L.critical ? 'checked' : ''}>No pulse or blocked airway</label>
      <h3>City right now</h3><label><div class="row sp"><span>Time of day</span><b>${clockText(e.hour)}</b></div><input type="range" min="0" max="23.5" step="0.5" value="${e.hour}" data-a="hour" aria-label="Time of day"></label>
      <div class="seg">${[['dry', 'Dry'], ['heavy', 'Heavy rain'], ['red', 'Red alert']].map(([k, t]) => `<button data-a="rain" data-v="${k}" class="${e.rain === k ? 'on' : ''}">${t}</button>`).join('')}</div>
      <div class="zones">${city.floodZones.map(z => `<button data-a="zone" data-v="${z.id}" class="${e.zones[z.id] || ''}">${z.name}${{ slow: ' slow', closed: ' closed' }[e.zones[z.id]] || ''}</button>`).join('')}</div>`);
    paint(document.getElementById('r'), `<div class="vs"><div><div class="mut b">Nearest</div><div class="big">${mins(n.expected)}<small> min</small></div><div>${esc(n.h.name)}</div></div><div class="best"><div class="mut b">${L.critical ? 'Go now' : 'Tayaar'}</div><div class="big">${mins(L.critical ? b.eta : b.expected)}<small> min</small></div><div>${esc(b.h.name)}</div></div></div>
      <p class="sm mut">${L.critical ? 'Safety rule: with no pulse or airway, the closest emergency department stabilises first.' : 'Expected minutes until the patient reaches a team that can treat them, counting the risk of being turned away.'}</p>
      ${L.critical ? '' : `<p>${esc(why(r, b))}</p><div class="stack">${b.ready.parts.map(need).join('')}</div>`}
      <button class="btn go" data-a="send" data-v="${b.id}">Send to ${esc(b.h.name)}</button>
      <div><h3>Other options</h3>${r.list.filter(a => a.id !== b.id).slice(0, 4).map(a => `<button class="opt" data-a="send" data-v="${a.id}"><b>${esc(a.h.name)}</b><b>${mins(a.expected)} min</b><span class="sm mut">${mins(a.eta)} min drive</span><span class="sm mut">${pc(a.ready.p)} ready</span></button>`).join('')}</div>
      ${cs.length ? `<div><h3>On the road</h3>${cs.map(c => `<div class="opt"><b>${c.id}, ${clin.conditions[c.cond].label}</b><b>${c.status === 'arrived' ? 'Arrived' : mins(c.leg ? c.leg.start + c.leg.min - now() : 0) + ' min'}</b><span class="sm mut">${esc(hosp(c.leg?.to)?.name)}</span><a class="sm" href="/hospital?id=${c.leg?.to}" target="_blank">Hospital view</a></div>`).join('')}</div>` : ''}
      <p class="sim">Roads and hospital locations are real (OpenStreetMap). Bed and staff status is simulated.</p>`);
    const s = JSON.stringify([L.origin, b.id, n.id, e]); let o = {};
    if (s !== sig) { sig = s; const rt = M.route(r.src, b.id, e), gh = n.id !== b.id ? M.route(r.src, n.id, e).line : null; o = { route: rt.line, ghost: gh }; map.fit([...rt.line, ...(gh || [])]); }
    const marks = {}; for (const a of r.list) marks[a.id] = { col: a.ready.p > .6 ? '#4cc790' : a.ready.p > .25 ? '#c9b26a' : '#ff7a63' }; marks[n.id] = { big: 1, col: '#c9c0aa', label: 'Nearest: ' + n.h.name }; marks[b.id] = { big: 1, col: '#f6b917', label: b.h.name };
    const c = cs.filter(c => c.status === 'enroute').at(-1); map.set({ ...o, origin: L.origin, marks, zones: e.zones, amb: c?.leg ? E.along(legRoute(c.leg), Math.max(0, now() - c.leg.start)) : null });
  };
  onView = () => draw(); connect('ops'); setInterval(draw, 1000);
}

// ---------- ambulance crew ----------
async function crew() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');
  await loadCity(); const L = { step: 'pick', place: Object.keys(PLACES)[0], vent: false, critical: false, id: sessionStorage.caseId || null, dismissed: null };
  if (!S && localStorage.last) try { S = JSON.parse(localStorage.last); } catch { }
  app.innerHTML = `<div class="crew"><header class="row sp" id="h"></header><div id="n"></div><div class="map" id="m" data-keep></div><main id="b"></main></div>`;
  const map = new CityMap(document.getElementById('m'), G, city), mapEl = document.getElementById('m'); let sig = '';
  const C = () => S?.cases[L.id];
  const where = () => { const c = C(); return c?.leg ? E.along(legRoute(c.leg), Math.max(0, now() - c.leg.start)) : PLACES[L.place]; };
  const rankNow = () => { const c = C(); return M.rank({ origin: where(), cond: c?.cond || L.cond, vent: c ? c.vent : L.vent, critical: c ? c.critical : L.critical, env: S.env, live: S.live, replies: Object.fromEntries(Object.entries(c?.replies || {}).map(([k, v]) => [k, v.ok ? 'yes' : 'no'])), now: now() }); };
  acts.cond = v => { L.cond = v; L.step = 'choose'; draw(); }; acts.back = () => { L.step = 'pick'; draw(); }; acts.place = v => { L.place = v; draw(); }; acts.vent = v => { L.vent = v; draw(); }; acts.crit = v => { L.critical = v; draw(); };
  acts.go = v => { L.id = 'T-' + (1000 + Math.floor(Math.random() * 9000)); sessionStorage.caseId = L.id; L.step = 'pick'; L.dismissed = null; post({ type: 'case.open', case: L.id, token: hex(12), cond: L.cond, vent: L.vent, critical: L.critical, origin: PLACES[L.place], ...demoPatient[L.cond] }, legEvent(L.id, v, PLACES[L.place], rankNow().list.find(a => a.id !== v)?.id)); };
  acts.divert = v => post(legEvent(L.id, v, where(), rankNow().list.find(a => a.id !== v && !a.ready.declined)?.id)); acts.stay = v => { L.dismissed = v; draw(); };
  acts.vit = (v, el) => post({ type: 'case.vitals', case: L.id, vitals: { [el.dataset.k]: v.slice(0, 8) } });
  acts.arrive = () => post({ type: 'case.arrive', case: L.id }); acts.close = () => { post({ type: 'case.close', case: L.id }); L.id = null; delete sessionStorage.caseId; draw(); };
  acts.off = () => { offline = !offline; if (offline) es?.close(); else { connect('ops'); flush(); } draw(); };
  addEventListener('message', e => { if (e.origin === location.origin && e.data?.crew) { const { crew: a, v } = e.data; if (a === 'best') { const r = rankNow(); acts[C() ? 'divert' : 'go'](r.list[0].id); } else acts[a]?.(v); } });
  const draw = () => {
    if (!S) return; const c = C(), off = lost(), hd = document.getElementById('h'), nt = document.getElementById('n'), b = document.getElementById('b');
    paint(hd, `${logo}<button class="btn sm" data-a="off">${offline ? 'Restore signal' : 'Simulate no signal'}</button>`);
    paint(nt, off ? `<div class="net off">No signal. Matching and maps still work on this device.${box.length ? ` ${box.length} update${box.length > 1 ? 's' : ''} waiting to send.` : ''}</div>` : '');
    if (!c || c.status === 'closed') {
      if (L.step === 'pick') { mapEl.style.display = 'none'; return paint(b, `<h1>What is wrong with the patient?</h1><div class="conds">${Object.entries(clin.conditions).map(([k, x]) => `<button data-a="cond" data-v="${k}">${x.label}</button>`).join('')}</div><label class="chk"><input type="checkbox" data-a="vent" ${L.vent ? 'checked' : ''}>Needs a ventilator</label><label class="chk"><input type="checkbox" data-a="crit" ${L.critical ? 'checked' : ''}>No pulse or blocked airway</label><label class="sm mut">Demo location (GPS in real use)<select class="btn" style="width:100%;margin-top:4px" data-a="place">${Object.keys(PLACES).map(p => `<option ${p === L.place ? 'selected' : ''}>${p}</option>`).join('')}</select></label>`); }
      const r = rankNow(), x = L.critical ? r.stabilise : r.list[0], rt = M.route(r.src, x.id, S.env); mapEl.style.display = '';
      const s = 'c' + x.id + L.place + JSON.stringify(S.env); if (s !== sig) { sig = s; map.size(); map.fit(rt.line); } map.set({ route: rt.line, amb: PLACES[L.place], marks: { [x.id]: { big: 1, col: '#f6b917' } }, zones: S.env.zones });
      return paint(b, `<div><p class="mut b">${clin.conditions[L.cond].label}: go to</p><h1>${esc(x.h.name)}</h1><p class="mut">${esc(x.h.area)}${rt.roads.length ? ', via ' + esc(rt.roads.slice(0, 2).join(' and ')) : ''}</p></div>
        <div class="row" style="gap:28px"><div><div class="big">${mins(x.eta)}<small> min</small></div><span class="mut">drive</span></div>${L.critical ? '' : `<div><div class="big">${pc(x.ready.p)}</div><span class="mut">likely ready</span></div>`}</div>
        <button class="btn go" data-a="go" data-v="${x.id}">Go and alert the hospital</button><p>${L.critical ? 'Closest emergency department first: no pulse or airway cannot wait.' : esc(why(r, x))}</p>
        ${L.critical ? '' : x.ready.parts.map(need).join('')}<div><h3>Your call: other options</h3>${r.list.filter(a => a.id !== x.id).slice(0, 3).map(a => `<button class="opt" data-a="go" data-v="${a.id}"><b>${esc(a.h.name)}</b><b>${mins(a.eta)} min</b><span class="sm mut">${esc(a.h.area)}</span><span class="sm mut">${pc(a.ready.p)} ready</span></button>`).join('')}</div><button class="btn" data-a="back">Change condition</button>`);
    }
    mapEl.style.display = ''; const h = hosp(c.leg.to), rt = legRoute(c.leg), left = Math.max(0, c.leg.start + c.leg.min - now()), rep = c.replies[c.leg.to], pos = where();
    const s = c.leg.to + c.leg.start; if (s !== sig) { sig = s; map.size(); map.fit(rt.line); } map.set({ route: rt.line, amb: pos, marks: { [h.id]: { big: 1, col: '#f6b917' } }, zones: S.env.zones });
    if (c.status === 'arrived') return paint(b, `<h1>Arrived at ${esc(h.name)}</h1><p>Hand over the patient, then close the case. Patient details are erased when you do.</p><button class="btn go" data-a="close">Handover done</button>`);
    const r = c.critical ? null : rankNow(), cur = r?.list.find(a => a.id === c.leg.to), best = r?.list[0], div = cur && !cur.ready.confirmed && E.shouldDivert(cur, best) && L.dismissed !== c.leg.to + best.id;
    const wait = now() - c.alertAt;
    paint(b, `${div ? `<div class="alert"><h2>${rep && !rep.ok ? esc(h.name) + ' cannot take this patient' : 'A better option has opened'}</h2><p>Go to <b>${esc(best.h.name)}</b>, ${mins(best.eta)} min from here. Saves about ${mins(cur.expected - best.expected)} min.</p><button class="btn" data-a="divert" data-v="${best.id}">Change to ${esc(best.h.name)}</button><button data-a="stay" data-v="${c.leg.to + best.id}">Keep going to ${esc(h.name)}</button></div>` : ''}
      <div class="row sp"><div><p class="mut b">${c.id}, ${clin.conditions[c.cond].label}</p><h1>${esc(h.name)}</h1></div><div class="big">${mins(left)}<small> min</small></div></div>
      <p class="b ${rep ? (rep.ok ? 'ok' : 'no') : ''}">${rep ? (rep.ok ? 'Hospital confirmed: team is getting ready' : 'Hospital said no: ' + esc(rep.why)) : off ? 'Waiting for signal to hear from the hospital' : wait > 1.5 ? 'No reply yet. Keep driving, dispatch is calling them.' : 'Alert sent. Keep driving while they reply.'}</p>
      ${off ? `<div><p class="b">Send by SMS instead</p><div class="sms">${esc(E.toSMS(clin, c, left))}</div></div>` : ''}
      <div class="vit">${[['hr', 'Pulse'], ['bp', 'BP'], ['spo2', 'SpO2'], ['gcs', 'GCS']].map(([k, t]) => `<label>${t}<input data-a="vit" data-k="${k}" value="${esc(c.vitals[k])}" inputmode="${k === 'bp' ? 'text' : 'numeric'}"></label>`).join('')}</div>
      <button class="btn go" data-a="arrive">Arrived</button><a class="btn" style="text-align:center;text-decoration:none" target="_blank" href="/family?t=${c.token}">Open the family's link</a>`);
  };
  onView = draw; connect('ops'); setInterval(draw, 1000);
  setInterval(() => { const c = C(); if (c?.status === 'enroute' && !lost()) post({ type: 'case.beat', case: c.id, eta: Math.max(0, c.leg.start + c.leg.min - now()) }); }, 3000);
}

// ---------- receiving hospital ----------
async function hospital() {
  [city, clin] = await Promise.all([J('/city.json'), J('/clinical.json')]); document.body.className = 'paper';
  const id = hosp(q.get('id')) ? q.get('id') : 'LILA', h = hosp(id), done = {};
  acts.pick = v => location.search = '?id=' + v; acts.yes = v => post({ type: 'hosp.reply', case: v, h: id, ok: true }); acts.no = v => post({ type: 'hosp.reply', case: v, h: id, ok: false, why: 'No capacity right now' });
  acts.set = v => { const [k, n] = v.split(':'); post({ type: 'hosp.state', h: id, key: k, v: +n }); }; acts.fresh = () => post({ type: 'hosp.fresh', h: id }); acts.prep = (v, el) => { done[el.dataset.k] = v; draw(); };
  const draw = () => {
    if (!S) return; const inc = S.alerts.filter(a => a.kind === 'incoming'), sb = S.alerts.filter(a => a.kind === 'standby'), t = now();
    paint(app, `<div class="hosp"><header class="row sp" style="flex-wrap:wrap"><div class="row">${logo}<h2>${esc(h.name)}, ${esc(h.area)}</h2></div><select class="btn" data-a="pick" aria-label="Hospital">${city.hospitals.map(x => `<option value="${x.id}" ${x.id === id ? 'selected' : ''}>${esc(x.name)}, ${esc(x.area)}</option>`).join('')}</select></header>
      ${inc.length ? '' : `<div class="card"><h2>No ambulance on the way</h2><p class="mut">New patients appear here the moment a crew sets off.</p></div>`}
      ${inc.map(a => { const c = clin.conditions[a.cond], left = a.status === 'arrived' ? 0 : a.eta.min - (t - a.eta.t), gap = (t - a.beat) * MIN_MS / 1000, v = a.vitals; return `<section class="card ${a.reply ? '' : 'new'}"><div class="row sp"><div><h1>${c.label}</h1><p class="mut">${a.id}, ${esc(a.age)} ${a.sex === 'F' ? 'woman' : 'man'}${a.vent ? ', needs ventilator' : ''}${gap > 12 && a.status !== 'arrived' ? '. <b class="no">Ambulance has no signal, arrival time is estimated</b>' : ''}</p></div><div class="big">${a.status === 'arrived' ? 'Here' : mins(left) + '<small> min</small>'}</div></div>
        <div class="facts">${[['Pulse', v.hr], ['BP', v.bp], ['SpO2', v.spo2], ['GCS', v.gcs]].map(([k, x]) => `<div>${k}<b>${esc(x ?? '?')}</b></div>`).join('')}</div>
        ${a.reply ? (a.reply.ok ? `<p class="b ok">Accepted. One ICU bed is held for this patient.</p><ul class="prep">${c.prep.map((p, i) => `<li><label><input type="checkbox" data-a="prep" data-k="${a.id + i}" ${done[a.id + i] ? 'checked' : ''}>${p}</label></li>`).join('')}</ul><button class="btn n" data-a="no" data-v="${a.id}">We can no longer take them</button>` : `<p class="b no">Declined: ${esc(a.reply.why)}. The crew has been told.</p>`) : `<div class="row"><button class="btn y" style="flex:2" data-a="yes" data-v="${a.id}">We are ready</button><button class="btn n" style="flex:1" data-a="no" data-v="${a.id}">Cannot take them</button></div>`}</section>`; }).join('')}
      ${sb.length ? `<div class="card"><h3>You are the backup</h3>${sb.map(a => `<p>${a.id}, ${clin.conditions[a.cond].label}. Going to another hospital first. Nothing to do yet.</p>`).join('')}</div>` : ''}
      <section class="card"><div class="row sp" style="flex-wrap:wrap"><h2>What you have right now</h2><button class="btn" data-a="fresh">Still correct</button></div><div class="res">${h.caps.map(k => { const s = S.live[k], cnt = k === 'icu' || k === 'vent', n = s?.v; return `<div><div class="b">${clin.resources[k].label}</div><div class="row sp"><span class="${!s ? 'mut' : n > 0 ? 'ok' : 'no'}">${!s ? 'Not reported' : (cnt ? n + ' free' : n ? 'Ready' : 'Not available') + `<br><span class="sm mut">${t - s.t < 2 ? 'just now' : mins(t - s.t) + ' min ago'}</span>`}</span><span class="tog">${cnt ? `<button data-a="set" data-v="${k}:${Math.max(0, (n || 0) - 1)}" aria-label="One fewer">−</button><button data-a="set" data-v="${k}:${(n || 0) + 1}" aria-label="One more">+</button>` : `<button style="padding:0 12px;font-size:15px" data-a="set" data-v="${k}:${n ? 0 : 1}">${n ? 'Mark busy' : 'Mark ready'}</button>`}</span></div></div>`; }).join('')}</div><p class="sim">Simulated data. This prototype is not connected to ${esc(h.name)}.</p></section></div>`);
  };
  onView = draw; connect('hospital', id); setInterval(draw, 1000);
}

// ---------- family ----------
const T = {
  en: { go: 'On the way to', min: 'minutes away', ready: 'The hospital is expecting them.', wait: 'The hospital has been told.', here: 'They have reached', bring: 'Bring an ID card, current medicines and old reports.', moved: 'The hospital changed because this one is ready sooner.', map: 'Directions', soon: 'Updates start when the ambulance leaves.', none: 'This link has ended or is not valid.' },
  hi: { go: 'रास्ते में हैं', min: 'मिनट बाकी', ready: 'अस्पताल तैयार है और इंतज़ार कर रहा है।', wait: 'अस्पताल को सूचना दे दी गई है।', here: 'पहुँच गए हैं', bring: 'पहचान पत्र, चल रही दवाइयाँ और पुरानी रिपोर्ट साथ लाएँ।', moved: 'अस्पताल बदला गया है क्योंकि यहाँ इलाज जल्दी शुरू होगा।', map: 'रास्ता देखें', soon: 'एम्बुलेंस के निकलते ही जानकारी यहाँ दिखेगी।', none: 'यह लिंक अब मान्य नहीं है।' },
  mr: { go: 'वाटेवर आहेत', min: 'मिनिटे बाकी', ready: 'रुग्णालय तयार आहे आणि वाट पाहत आहे.', wait: 'रुग्णालयाला कळवले आहे.', here: 'पोहोचले आहेत', bring: 'ओळखपत्र, चालू औषधे आणि जुने रिपोर्ट सोबत आणा.', moved: 'रुग्णालय बदलले आहे कारण येथे उपचार लवकर सुरू होतील.', map: 'रस्ता पहा', soon: 'रुग्णवाहिका निघताच माहिती येथे दिसेल.', none: 'ही लिंक आता वैध नाही.' }
};
function family() {
  document.body.className = 'paper'; let lang = q.get('lang') || 'en', first = null; acts.lang = v => { lang = v; draw(); };
  const draw = () => {
    if (!S) return; const t = T[lang], left = S.eta ? Math.max(0, S.eta.min - (now() - S.eta.t)) : 0; if (S.eta && (first === null || left > first)) first = left;
    document.documentElement.lang = lang; const arr = S.status === 'arrived' || S.status === 'closed';
    paint(app, `<div class="fam"><div class="seg">${[['en', 'English'], ['hi', 'हिन्दी'], ['mr', 'मराठी']].map(([k, n]) => `<button data-a="lang" data-v="${k}" class="${lang === k ? 'on' : ''}">${n}</button>`).join('')}</div>
      ${S.missing || !S.hospital ? `<h1>${q.get('t') ? t.none : t.soon}</h1>` : `<div><p class="mut b">${arr ? t.here : t.go}</p><h1>${esc(S.hospital.name)}</h1><p>${esc(S.hospital.area)}</p></div>${arr ? '' : `<div><div class="big">${mins(left)}</div><p class="b">${t.min}</p></div><div class="track"><i style="width:${first ? Math.round((1 - left / first) * 100) : 0}%"></i></div><p class="b ${S.ready ? 'ok' : ''}">${S.ready ? t.ready : t.wait}</p>${S.moved ? `<p>${t.moved}</p>` : ''}`}<p>${t.bring}</p><a class="btn go" style="text-align:center;text-decoration:none;display:grid;place-items:center" target="_blank" rel="noreferrer" href="https://www.openstreetmap.org/directions?to=${S.hospital.at.join('%2C')}">${t.map}</a>`}</div>`);
  };
  onView = draw; connect('family', q.get('t') || ''); setInterval(draw, 1000);
}

// ---------- evidence ----------
async function evidence() {
  let B; [B, city, clin] = await Promise.all([J('/bench.json'), J('/city.json'), J('/clinical.json')]); const H = B.worlds.headline, P = H.policies;
  const N = { nearest: 'Nearest hospital', directory: 'Nearest with the right department', score: 'Tayaar, no hospital reply', tayaar: 'Tayaar with pre-alert reply' };
  app.innerHTML = `<div class="ev">${logo}<div class="stack"><h1>${Math.round(H.saved.mean)} minutes sooner to a team that can treat you</h1><p>We ran ${H.n.toLocaleString('en-IN')} simulated emergencies on Mumbai's real road network. Every method faced the same patient, traffic and hidden hospital status. Average saving against the nearest hospital: <b>${H.saved.mean} min (95% interval ± ${H.saved.ci95})</b>.</p></div>
    <div class="stack"><h2>Typical minutes to a ready team</h2><div class="bars">${Object.keys(N).map(k => `<span>${N[k]}</span><span><i class="${k === 'tayaar' ? 'y' : ''}" style="width:${P[k].median / P.nearest.median * 72}%"></i><b>${Math.round(P[k].median)}</b></span>`).join('')}</div><p class="sm mut">Median per method.</p></div>
    <div class="stack"><h2>First hospital was the right one</h2><div class="bars">${Object.keys(N).map(k => `<span>${N[k]}</span><span><i class="${k === 'tayaar' ? 'y' : ''}" style="width:${P[k].firstDoor * .8}%"></i><b>${Math.round(P[k].firstDoor)}%</b></span>`).join('')}</div></div>
    <div class="stack"><h2>By emergency</h2><div class="scroll"><table><tr><th>Condition</th><th>Cases</th><th>Nearest, average</th><th>Tayaar, average</th></tr>${Object.entries(B.byCondition).map(([k, v]) => `<tr><td>${clin.conditions[k].label}</td><td>${v.n}</td><td>${v.nearest.mean} min</td><td><b>${v.tayaar.mean} min</b></td></tr>`).join('')}</table></div></div>
    <div class="stack"><h2>What if we are wrong?</h2><p>The headline run is set up against us: true bed availability differs from our assumptions, reports go stale twice as fast as we expect, and a quarter of cases fall on a city-wide surge. The nearest-hospital method also gets a perfect referral after one refusal, which real crews do not.</p><div class="scroll"><table><tr><th>World</th><th>Cases</th><th>Average saving</th><th>Right first time</th><th>Slower than nearest</th></tr>${Object.values(B.worlds).map(w => `<tr><td>${w.label}</td><td>${w.n}</td><td>${w.saved.mean} ± ${w.saved.ci95} min</td><td>${w.policies.tayaar.firstDoor}%</td><td>${w.saved.slower}%</td></tr>`).join('')}</table></div><p><b>In ${H.saved.slower}% of cases Tayaar was slower</b>, mostly because the nearest hospital happened to be free. That is why the crew always has the last word.</p></div>
    <div class="stack"><h2>Real and simulated</h2><div class="scroll"><table>${Object.entries({ Roads: 'roads', 'Hospital locations': 'hospitalLocations', 'Hospital departments': 'hospitalCapabilities', 'Beds and staff': 'liveReadiness', Traffic: 'traffic', 'Flood zones': 'floodZones' }).map(([k, v]) => `<tr><td><b>${k}</b></td><td>${city.provenance[v]}</td></tr>`).join('')}</table></div></div></div>`;
}

// ---------- guided demo ----------
async function demo() {
  await loadCity(); role = 'none'; let i = -1, auto = null, cur = '';
  const say = m => document.getElementById('crew').contentWindow.postMessage(m, location.origin);
  const ops = async () => local ? local.view('ops') : J('/api/view?role=ops'), last = async () => Object.values((await ops()).cases).at(-1), wait = ms => new Promise(r => setTimeout(r, ms));
  const show = async () => { const c = await last(); if (!c?.leg) return; const u = '/hospital?id=' + c.leg.to; if (cur !== u) { cur = u; document.getElementById('hos').src = u; } const f = document.getElementById('fam'), t = '/family?t=' + c.token; if (f.dataset.t !== t) { f.dataset.t = t; f.src = t; } };
  const reply = async ok => { const c = await last(); await post(...(ok ? [] : [{ type: 'hosp.state', h: c.leg.to, key: 'cath', v: 0 }]), { type: 'hosp.reply', case: c.id, h: c.leg.to, ok, why: ok ? undefined : 'Cath lab just became busy' }); };
  const steps = [
    ['Kurla, 6:30 pm, heavy rain. A 58-year-old man has crushing chest pain.', async () => { await (local ? local.reset() : fetch('/api/reset', { method: 'POST' })); const free = Object.fromEntries(Object.entries((await ops()).live)); await post({ type: 'env', env: { hour: 18.5, rain: 'heavy', zones: rain.heavy } }, ...['AHI', 'ZEN', 'SOMAIYA', 'RAHEJA'].filter(h => free[h]).flatMap(h => ['cath', 'icu'].map(k => ({ type: 'hosp.state', h, key: k, v: k === 'icu' ? 2 : 1 })))); say({ crew: 'back' }); }],
    ['One tap. Tayaar picks the hospital that is ready, not the closest one.', async () => say({ crew: 'cond', v: 'stemi' })],
    ['The crew leaves at once. The hospital and the family know within a second.', async () => { say({ crew: 'best' }); await wait(700); await show(); }],
    ['The signal drops in an underpass. Matching still runs on the phone, and SMS takes over.', async () => say({ crew: 'off' })],
    ['Signal is back. The hospital\'s cath lab has just become busy, so they decline.', async () => { say({ crew: 'off' }); await wait(900); await reply(false); }],
    ['Tayaar re-plans from where the ambulance is now. The crew accepts with one tap.', async () => { say({ crew: 'best' }); await wait(700); await show(); }],
    ['The new hospital says yes. A bed is held and the cath team starts preparing.', async () => reply(true)],
    ['The patient arrives to a waiting team. At handover, clinical details are erased.', async () => say({ crew: 'arrive' })],
  ];
  app.innerHTML = `<div class="demo"><nav></nav><div class="panes"><div class="pane">Ambulance crew<iframe id="crew" title="Crew" src="/crew"></iframe></div><div class="pane">Receiving hospital<iframe id="hos" title="Hospital" src="/hospital?id=AHI"></iframe></div><div class="pane">Family<iframe id="fam" title="Family" src="/family"></iframe></div></div></div>`;
  let busy = false; const nav = app.querySelector('nav');
  const draw = () => paint(nav, `${logo}<p>${i < 0 ? 'One emergency, three screens. Press Start.' : steps[i][0]}</p><button class="btn" data-a="auto">${auto ? 'Pause' : 'Play all'}</button><button class="btn" data-a="next" style="background:var(--yel);color:var(--on)">${i < 0 ? 'Start' : i === steps.length - 1 ? 'Start again' : `Next (${i + 1} of ${steps.length})`}</button>`);
  acts.next = async () => { if (busy) return; busy = true; i = (i + 1) % steps.length; draw(); try { await steps[i][1](); } finally { busy = false; } };
  acts.auto = () => { if (auto) { clearInterval(auto); auto = null; } else { acts.next(); auto = setInterval(() => { if (i === steps.length - 1) { clearInterval(auto); auto = null; draw(); } else acts.next(); }, 7000); } draw(); };
  draw();
}
function home() {
  app.innerHTML = `<div class="ev"><div class="stack">${logo}<h1 style="font-size:46px">The hospital that is ready, not the nearest</h1><p>तयार (tayaar) means ready. Tayaar tells an ambulance crew which hospital can treat this patient now, and tells that hospital who is coming.</p><div class="row" style="flex-wrap:wrap"><a class="btn" style="background:var(--yel);color:var(--on);text-decoration:none" href="/demo">Watch the guided demo</a><a class="btn" style="text-decoration:none" href="/dispatch">Control room</a><a class="btn" style="text-decoration:none" href="/crew">Ambulance crew</a><a class="btn" style="text-decoration:none" href="/hospital">Hospital</a><a class="btn" style="text-decoration:none" href="/evidence">Evidence</a></div><p class="sim">Prototype for Singularity 2.0, PS-01. Bed and staff status is simulated. Not for clinical use.</p></div></div>`;
}
async function loadCity() { let roads; [city, clin, roads] = await Promise.all([J('/city.json'), J('/clinical.json'), J('/roads.json')]); G = E.buildGraph(roads); M = E.createMatcher(G, city, clin); await document.fonts.load('600 14px Mukta').catch(() => { }); }
await pickBackend();
({ '/dispatch': dispatch, '/crew': crew, '/hospital': hospital, '/family': family, '/evidence': evidence, '/demo': demo }[page] || home)();
