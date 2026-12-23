// The control room: one emergency at a time, or twenty at once. Every ambulance and every answer on one map.
import { app, $, esc, mins, pc, paint, acts, icon, logo, newId, hex, plural, clockText } from '../ui.js';
import { net, connect, post, lost, now, hosp, full, ours, paused, realTime, reset, J, publicOrigin } from '../link.js';
import { G, M, base, loadCity, PLACES, RAIN, demoPatient, conditions, prepList, legEvent, legRoute, position, left, replies, need, why, tone, lower } from '../parts.js';
import { snap, advise } from '../engine.js'; import { ahead } from '../state.js'; import { CityMap, TONE } from '../map.js'; import { qr } from '../qr.js';

const QUIET = 3;             // simulated minutes without a reply before somebody should pick up the phone
const REPLAN = 5000;         // ms an incident plan or a suggestion for a trip stays on screen before it is worked out again
const TRIAGE = [['red', 'trauma', 'Critical', '#ff7a63'], ['yellow', 'yellow', 'Serious', '#f6b917'], ['green', 'green', 'Minor', '#4cc790']];

export async function dispatch() {
  await loadCity(); const FIRST = Object.keys(PLACES)[0], CROWD = PLACES[net.city.start?.incident] ? net.city.start.incident : FIRST; // where one patient, and where many, are to begin with
  const L = { mode: 'one', cond: 'stemi', vent: false, critical: false, place: FIRST, at: PLACES[FIRST], hint: '', counts: { red: 4, yellow: 6, green: 10 }, inc: null, auto: true, sel: null, sure: null, link: null, best: null };
  app.innerHTML = '<div class="disp"><aside class="stack" id="l"></aside><div class="map" id="m"><div class="hint" id="hint"></div></div><aside class="stack" id="r"></aside></div><dialog id="link" aria-label="Link a phone"></dialog>';
  const map = new CityMap($('m'), G, net.city, base, { onPick: p => { if (!M.covers(p)) { L.hint = 'No road there. Tap closer to a street.'; return draw(); } Object.assign(L, { at: p, place: '', hint: '', sel: null, inc: null }); draw(); } });
  const S = () => net.S, trips = () => Object.values(S().cases).filter(c => c.leg?.from && c.status !== 'closed');
  const facts = c => ({ env: S().env, live: S().live, seen: S().seen, ahead: ahead(S(), net.clin, c?.id), now: now() });
  let shown = '', tips = {}, plan = { sig: '' }, away = { sig: '', by: {} };

  // ---------- taps ----------
  const set = o => { Object.assign(L, { sel: null, sure: null }, o); draw(); };
  acts.mode = v => set({ mode: v, inc: null, ...(L.place === FIRST || L.place === CROWD ? { place: v === 'many' ? CROWD : FIRST, at: PLACES[v === 'many' ? CROWD : FIRST] } : {}) });
  acts.cond = v => set({ cond: v }); acts.vent = v => set({ vent: v }); acts.crit = v => set({ critical: v }); acts.place = v => v && set({ place: v, at: PLACES[v] });
  acts.count = v => { const [k, d] = v.split(':'); set({ counts: { ...L.counts, [k]: Math.min(20, Math.max(0, L.counts[k] + +d)) }, inc: null }); };
  acts.auto = v => { L.auto = v; draw(); };
  acts.hour = v => { L.drag = null; post({ type: 'env', env: { hour: +v } }); }; acts.hourLive = v => { L.drag = +v; $('hour').textContent = clockText(+v); };
  acts.rain = v => post({ type: 'env', env: { rain: v, zones: RAIN[v] } });
  acts.zone = v => { const o = ['open', 'slow', 'closed'], z = S().env.zones[v] || 'open'; post({ type: 'env', env: { zones: { ...S().env.zones, [v]: o[(o.indexOf(z) + 1) % 3] } } }); };
  acts.speed = v => post({ type: 'clock', speed: +v });
  acts.reset = async () => { if (L.sure !== 'reset') { L.sure = 'reset'; return draw(); } await reset(); shown = ''; tips = {}; set({ inc: null }); };
  acts.send = to => {
    const id = newId('T', S().cases), rest = L.best.list.find(a => a.id !== to)?.id;
    post({ type: 'case.open', case: id, token: hex(12), cond: L.cond, vent: L.vent, critical: L.critical, origin: L.at, ...(realTime() ? {} : demoPatient(L.cond, L.critical)) }, legEvent(id, to, L.at, rest, S().env));
    set({ sel: id, vent: false, critical: false });
  };
  acts.sel = v => set({ sel: L.sel === v ? null : v }); acts.fresh = () => set({ inc: null });
  const move = (id, to, next) => legEvent(id, to, position(S().cases[id]), next, S().env);
  acts.move = v => { const [id, to] = v.split(':'), next = away.by[id]?.to === to ? away.by[id].backup : tips[id]?.next; delete tips[id]; post(move(id, to, next)); draw(); };
  acts.moveAll = () => post(...Object.values(away.by).filter(p => { const c = S().cases[p.id]; return c?.inc === L.inc && c.leg.to !== p.to; }).map(p => move(p.id, p.to, p.backup)));
  acts.cancel = id => { if (L.sure !== id) { L.sure = id; return draw(); } post({ type: 'case.close', case: id }); set({}); };
  acts.sendAll = () => {
    const inc = newId('I'), taken = { ...S().cases }, at = L.at;
    post(...plan.spread.flatMap(p => { const id = newId('T', taken); taken[id] = 1; return [{ type: 'case.open', case: id, token: hex(12), inc, cond: p.cond, origin: at, vitals: {} }, legEvent(id, p.to, at, p.backup, S().env)]; }));
    set({ inc });
  };
  acts.link = async v => { L.links ??= net.local ? { crew: '/crew', hospitals: {} } : await J('/api/links'); L.link = { kind: 'crew', h: ours('desk'), ...L.link, ...(v && { kind: v }) }; draw(); $('link').showModal(); };
  acts.linkKind = v => { L.link.kind = v; draw(); }; acts.linkHosp = v => { L.link.h = v; draw(); }; acts.linkClose = () => $('link').close();
  $('link').addEventListener('click', e => { if (e.target === $('link')) $('link').close(); }); // a tap outside closes it

  // ---------- left: what happened, and what the city is like ----------
  const chk = (a, text, on) => `<label class="chk"><input type="checkbox" data-a="${a}" ${on ? 'checked' : ''}><span>${text}</span></label>`;
  const seg = (a, list, on) => `<div class="seg">${list.map(([k, text]) => `<button data-a="${a}" data-v="${k}" class="${on === k ? 'on' : ''}" aria-pressed="${on === k}">${text}</button>`).join('')}</div>`;
  function leftSide(e) {
    const one = `<div class="conds tight">${conditions().map(([k, c]) => `<button data-a="cond" data-v="${k}" class="${L.cond === k ? 'on' : ''}" aria-pressed="${L.cond === k}">${c.label}</button>`).join('')}</div><div class="two">${chk('vent', 'Needs a ventilator', L.vent)}${chk('crit', 'No pulse or airway', L.critical)}</div>`;
    const many = `<div class="steps">${TRIAGE.map(([k, , name, col]) => `<div class="row sp"><span class="row"><i class="dot" style="background:${col}"></i>${name}</span><span class="tog"><button data-a="count" data-v="${k}:-1" aria-label="Fewer ${name.toLowerCase()}">${icon('minus', 18)}</button><b>${L.counts[k]}</b><button data-a="count" data-v="${k}:1" aria-label="More ${name.toLowerCase()}">${icon('plus', 18)}</button></span></div>`).join('')}</div>${chk('auto', 'Let simulated hospitals answer by themselves', L.auto)}`;
    paint($('l'), `<div class="row sp">${logo}<button class="btn small" data-a="link" data-v="crew">${icon('phone', 18)}Link a phone</button></div>
      ${lost() ? `<p class="net off" role="status">${icon('nosignal')}No connection. Trying again.</p>` : ''}
      ${seg('mode', [['one', 'One patient'], ['many', 'Major incident']], L.mode)}${L.mode === 'one' ? one : many}
      <label class="field">Where<select data-a="place"><option value="" ${L.place ? '' : 'selected'}>Point on the map</option>${Object.keys(PLACES).map(p => `<option value="${p}" ${p === L.place ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
      <h3>City right now</h3><label><span class="row sp"><span>Time of day</span><b id="hour">${clockText(L.drag ?? e.hour)}</b></span><input type="range" min="0" max="23.5" step="0.5" value="${e.hour}" data-a="hour" data-live="hourLive" aria-label="Time of day"></label>
      ${seg('rain', [['dry', 'Dry'], ['heavy', 'Heavy rain'], ['red', 'Red alert']], e.rain)}
      <div class="zones" role="group" aria-label="Flooded spots">${net.city.floodZones.map(z => `<button data-a="zone" data-v="${z.id}" class="${e.zones[z.id] || ''}">${z.name}${{ slow: ' slow', closed: ' closed' }[e.zones[z.id]] || ''}</button>`).join('')}</div>
      ${realTime() ? '' : `<div class="row sp"><span class="sm mut">Demo clock</span><div class="seg small">${[[0, 'Pause'], [10, '10x'], [60, '60x']].map(([v, text]) => { const on = v ? !paused() && Math.abs(S().rate * 60000 - v) < 1 : paused(); return `<button data-a="speed" data-v="${v}" class="${on ? 'on' : ''}" aria-pressed="${on}">${text}</button>`; }).join('')}</div>${net.info?.secure ? '' : `<button class="quiet sm" data-a="reset">${L.sure === 'reset' ? 'Tap again to wipe' : 'Reset'}</button>`}</div>`}`);
  }

  // ---------- right: one patient ----------
  function suggest(r, b) {
    const n = r.nearest, go = L.critical;
    return `<div class="vs"><div><div class="mut b">Nearest</div><div class="big">${mins(go ? n.eta : n.expected)}<small> min</small></div><div>${esc(n.h.name)}</div></div><div class="best"><div class="mut b">${go ? 'Go now' : 'Tayaar'}</div><div class="big">${mins(go ? b.eta : b.expected)}<small> min</small></div><div>${esc(b.h.name)}</div></div></div>
      ${go ? `<p>Safety rule: with no pulse or airway, the closest emergency department stabilises first.${r.then ? ` Then on to ${esc(r.then.h.name)}, ${mins(r.then.eta)} min from there.` : ''}</p>` : `<p>${esc(why(r, b))}</p>`}
      <button class="btn go" data-a="send" data-v="${b.id}">Send to ${esc(b.h.name)}</button>
      ${go ? '' : `<div class="stack">${b.ready.parts.map(p => need(p)).join('')}</div>`}
      <p class="sm mut">${go ? 'Minutes of driving.' : `Expected minutes until the patient reaches a team that can treat them: ${mins(b.eta)} min drive, plus the risk of being turned away.`}</p>
      <div><h3>Other options</h3>${r.list.filter(a => a.id !== b.id).slice(0, 4).map(a => `<button class="opt" data-a="send" data-v="${a.id}"><b>${esc(a.h.name)}</b><b>${mins(a.expected)} min</b><span class="sm mut">${mins(a.eta)} min drive</span><span class="sm mut">${pc(a.ready.p)} ready</span></button>`).join('')}</div>`;
  }

  // ---------- right: major incident ----------
  function replan() { // twenty patients, ranked one after another, so only when something changed
    const patients = TRIAGE.flatMap(([k, cond]) => Array(L.counts[k]).fill({ cond })), sig = JSON.stringify([L.at, L.counts, S().env, Object.keys(S().cases).length]);
    if (plan.sig === sig && Date.now() - plan.t < REPLAN) return; const q = { patients, origin: L.at, ...facts() };
    plan = { sig, t: Date.now(), n: patients.length, spread: M.spread(q), pile: M.pileUp(q) };
  }
  const mean = l => l.length ? l.reduce((a, p) => a + p.expected, 0) / l.length : 0;
  const groups = l => { const by = new Map(); for (const p of l) { const g = by.get(p.to) || by.set(p.to, []).get(p.to); g.push(p); } return [...by]; };
  const dots = l => TRIAGE.map(([, cond, , col]) => l.filter(p => p.cond === cond).map(() => `<i class="dot" style="background:${col}"></i>`).join('')).join('');
  const inWords = l => TRIAGE.map(([, cond, name]) => [l.filter(p => p.cond === cond).length, name]).filter(x => x[0]).map(([n, name]) => `${n} ${name.toLowerCase()}`).join(', ');
  function incidentPlan() {
    if (!plan.n) return '<p>Add at least one patient on the left.</p>'; const near = hosp(plan.pile[0].to), by = groups(plan.spread);
    return `<div class="vs"><div><div class="mut b">All to the nearest</div><div class="big">${mins(mean(plan.pile))}<small> min</small></div><div>${plan.n} at ${esc(near.name)}</div></div><div class="best"><div class="mut b">Tayaar</div><div class="big">${mins(mean(plan.spread))}<small> min</small></div><div>${plural(by.length, 'hospital')}</div></div></div>
      <table class="mini"><tr><th>Average wait for a ready team</th><th>Nearest</th><th>Tayaar</th></tr>${TRIAGE.filter(([k]) => L.counts[k]).map(([, cond, name, col]) => `<tr><td><i class="dot" style="background:${col}"></i> ${name}</td><td>${mins(mean(plan.pile.filter(p => p.cond === cond)))} min</td><td><b>${mins(mean(plan.spread.filter(p => p.cond === cond)))} min</b></td></tr>`).join('')}</table>
      <button class="btn go" data-a="sendAll">Send ${plan.n > 1 ? `all ${plan.n}` : 'the patient'}</button>
      <div><h3>Who goes where</h3>${by.map(([h, l]) => `<div class="opt still"><b>${esc(hosp(h).name)}</b><b>${mins(l[0].eta)} min</b><span class="dots" aria-hidden="true">${dots(l)}</span><span class="sm mut">${inWords(l)}</span></div>`).join('')}</div>
      <p class="sm mut">Most urgent first. Each patient counts every one sent before them, so no bed is promised twice.</p>`;
  }
  function incidentCard() {
    const all = Object.values(S().cases).filter(c => c.inc === L.inc), road = all.filter(c => c.status === 'enroute'), yes = road.filter(c => c.replies[c.leg.to]?.ok), no = road.filter(c => c.replies[c.leg.to]?.ok === false);
    return `<div class="card dark"><p class="mut b">Incident ${L.inc}</p><h2>${plural(all.length, 'patient')}, ${plural(new Set(all.map(c => c.leg.to)).size, 'hospital')}</h2><div class="tally"><div><b>${road.length}</b>on the road</div><div><b class="ok">${yes.length}</b>confirmed</div><div><b class="${no.length ? 'no' : ''}">${no.length}</b>refused</div><div><b>${all.length - road.length}</b>arrived</div></div>
      ${no.length ? `<button class="btn go" data-a="moveAll">Find ${no.length > 1 ? `new hospitals for these ${no.length}` : 'a new hospital'}</button>` : ''}<button class="btn" data-a="fresh">Plan another incident</button></div>`;
  }
  // Stand-ins for the people at the other hospitals, so a drill can be run alone. Off in the switch on the left.
  function answerForThem() {
    if (!L.inc || !L.auto || lost()) return; const out = [], spoke = new Set(); // one answer per hospital at a time, so the next one knows about it
    for (const c of trips()) {
      if (c.inc !== L.inc || c.status !== 'enroute' || c.replies[c.leg.to] || spoke.has(c.leg.to)) continue;
      const dice = [...c.id + c.leg.to].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) % 9973, 7) / 9973; if (now() - c.alertAt < .6 + dice * 2.5) continue;
      const ready = M.rank({ node: snap(G, hosp(c.leg.to).at), cond: c.cond, vent: c.vent, keep: c.leg.to, ...facts(c), ahead: {} }).list.find(a => a.id === c.leg.to)?.ready, ok = (dice * 37) % 1 < (ready?.p ?? 1);
      const weak = ready?.parts.reduce((a, b) => b.p < a.p ? b : a, { p: 1 }).key; // refuse for the thing they are most likely to be out of
      spoke.add(c.leg.to); out.push({ type: 'hosp.reply', case: c.id, h: c.leg.to, ok, ...(!ok && weak && { key: weak }) });
    }
    if (out.length) post(...out);
  }

  // ---------- right: ambulances on the road ----------
  // Everyone who was turned away is planned together, most urgent first. Each one counts those before them, so they are not all sent to one door.
  const urgent = c => c.critical ? 0 : 1 + Math.max(0, TRIAGE.findIndex(([, cond]) => cond === c.cond));
  function turnedAway(cs) {
    const sig = JSON.stringify(cs.map(c => [c.id, c.leg.to, c.replies[c.leg.to]?.ok, c.critical, c.vent])); if (sig === away.sig && Date.now() - away.t < REPLAN) return;
    const no = cs.filter(c => c.status === 'enroute' && c.replies[c.leg.to]?.ok === false).sort((a, b) => urgent(a) - urgent(b) || left(a) - left(b));
    const patients = no.map(c => ({ id: c.id, origin: position(c), cond: c.cond, vent: c.vent, critical: c.critical, replies: replies(c), keep: c.leg.to }));
    away = { sig, t: Date.now(), by: Object.fromEntries(M.spread({ patients, ...facts() }).map(p => [p.id, p])) };
  }
  function tip(c) { // is there a better plan for this trip? Worked out for two trips a second at most.
    const p = away.by[c.id]; if (p) return p.to === c.leg.to ? null : { why: 'refused', best: { id: p.to, h: hosp(p.to), eta: p.eta } };
    const rep = c.replies[c.leg.to], sig = c.leg.to + (rep ? rep.ok + '' + rep.t : '') + c.critical + c.vent, old = tips[c.id];
    if (old && old.sig === sig && (rep?.ok || Date.now() - old.t < REPLAN * 2)) return old.tip;
    if (tip.budget-- <= 0) return old?.tip;
    const r = M.rank({ origin: position(c), cond: c.cond, vent: c.vent, critical: c.critical, replies: replies(c), keep: c.leg.to, ...facts(c) }), a = advise(r, c.leg.to, rep && (rep.ok ? 'yes' : 'no'));
    tips[c.id] = { sig, t: Date.now(), tip: a, next: a && r.list.find(x => x.id !== a.best.id && !x.ready.declined)?.id }; return a;
  }
  function status(c) {
    const r = c.replies[c.leg.to]; if (c.status === 'arrived') return ['ok', 'Arrived']; if (r) return r.ok ? ['ok', 'Ready'] : ['no', r.why];
    return now() - c.alertAt > QUIET ? ['no', 'No answer, call them'] : ['mut', 'Waiting for an answer'];
  }
  function advice(c) {
    const a = c.status === 'enroute' && tip(c); if (!a) return '';
    return `<div class="tip"><p>${{ refused: `${esc(hosp(c.leg.to).name)} cannot take them.`, better: 'A better option has opened.', cannot: `${esc(hosp(c.leg.to).name)} does not have what they need.`, critical: 'No pulse: the closest door comes first.' }[a.why]}${c.dev ? ' The crew sees this too.' : ''}</p><button class="btn" data-a="move" data-v="${c.id}:${a.best.id}">Send to ${esc(a.best.h.name)}, ${mins(a.best.eta)}&nbsp;min</button></div>`;
  }
  function row(c) {
    const [cls, text] = status(c);
    return `<div class="trip" data-key="${c.id}"><button class="opt" data-a="sel" data-v="${c.id}"><b>${esc(hosp(c.leg.to).name)}</b><b>${c.status === 'arrived' ? '' : mins(left(c)) + ' min'}</b><span class="sm mut">${c.id}, ${net.clin.conditions[c.cond].label}</span><span class="sm ${cls}">${esc(text)}</span></button>${advice(c)}</div>`;
  }
  function tripCard(c) {
    const [cls, text] = status(c), h = hosp(c.leg.to), list = prepList(c), gone = c.status === 'arrived';
    return `<div class="card dark"><div class="row sp top"><div><p class="mut b">${c.id}, ${c.critical ? 'no pulse or airway, ' : ''}${lower(net.clin.conditions[c.cond].label)}</p><h2>${esc(h.name)}</h2></div><div class="big">${gone ? 'Here' : mins(left(c)) + '<small> min</small>'}</div></div>
      <p class="b ${cls}">${esc(text)}</p>${advice(c)}
      ${c.replies[h.id]?.ok ? `<ul class="ticks">${list.map((p, i) => `<li class="${c.prep[i] ? 'ok' : 'mut'}">${icon(c.prep[i] ? 'check' : 'wait', 17)}${p}</li>`).join('')}</ul>` : ''}
      <p class="sm mut">${c.dev ? 'A crew phone is on board.' : 'No crew phone on board yet. The next crew to open the app can take this trip.'}</p>
      <div class="links"><a href="/hospital?id=${h.id}" target="_blank">Hospital desk</a><a href="/phone?id=${h.id}" target="_blank">Duty phone</a><a href="/family?t=${c.token}" target="_blank">Family page</a></div>
      <div class="two"><button class="btn" data-a="sel" data-v="${c.id}">New emergency</button>${gone ? '' : `<button class="btn n" data-a="cancel" data-v="${c.id}">${L.sure === c.id ? 'Tap again to cancel' : 'Cancel trip'}</button>`}</div></div>`;
  }
  function road(cs) {
    const l = cs.filter(c => c.id !== L.sel), rank = c => c.status === 'arrived' ? 9e3 : (c.replies[c.leg.to]?.ok === false ? -9e3 : 0) + left(c); if (!l.length) return '';
    return `<div><h3>On the road</h3>${l.sort((a, b) => rank(a) - rank(b)).map(row).join('')}</div>`;
  }

  // ---------- link a phone ----------
  function linkBox() {
    if (!L.link) return; const { kind, h } = L.link, path = kind === 'crew' ? L.links.crew : `/${kind}?id=${h}${L.links.hospitals[h] || ''}`, url = publicOrigin() + path;
    paint($('link'), `<div class="row sp"><h2>Link a phone</h2><button class="round" data-a="linkClose" aria-label="Close">${icon('cross')}</button></div>
      <div class="seg">${[['crew', 'Ambulance'], ['hospital', 'Hospital desk'], ['phone', 'Duty phone']].map(([k, n]) => `<button data-a="linkKind" data-v="${k}" class="${kind === k ? 'on' : ''}">${n}</button>`).join('')}</div>
      ${kind === 'crew' ? '' : `<label class="field">Hospital<select data-a="linkHosp">${net.city.hospitals.map(x => `<option value="${x.id}" ${x.id === h ? 'selected' : ''}>${esc(full(x))}</option>`).join('')}</select></label>`}
      ${qr(url, 'Code that opens this screen on a phone')}<a class="sms" href="${path}" target="_blank">${esc(url)}</a>
      <p class="sm mut">${net.local ? 'This hosted copy keeps every device separate, so a phone gets its own demo. Run npm start on a laptop to link phones live.' : `Scan it with a phone on the same Wi-Fi or hotspot.${net.info?.secure ? ' The code signs that phone in, so show it only to the person who needs it.' : ''}`}</p>`);
  }

  // ---------- map ----------
  function drawMap(r, b, cs) {
    const e = S().env, c = S().cases[L.sel], many = L.mode === 'many', o = { route: null, ghost: null, lines: null, zones: e.zones }, marks = {};
    if (c?.leg?.from) { const rt = legRoute(c.leg).line; fit('t' + c.id + c.leg.to, rt); o.route = rt; marks[c.leg.to] = { big: 1, col: TONE.pick, label: hosp(c.leg.to).name }; }
    else if (many) {
      const mine = L.inc ? Object.values(S().cases).filter(x => x.inc === L.inc && x.leg?.from) : [], list = L.inc ? mine.map(x => ({ to: x.leg.to, cond: x.cond, leg: x.leg })) : plan.spread, worst = l => TRIAGE.find(([, cond]) => l.some(p => p.cond === cond))[3];
      o.lines = groups(list).map(([h, l]) => { marks[h] = { big: 1, col: worst(l), label: `${hosp(h).name}: ${l.length}` }; return { colour: worst(l), line: L.inc ? legRoute(l[0].leg).line : M.route(snap(G, L.at), h, e).line }; });
      if (o.lines.length) fit(JSON.stringify(['m', L.at, L.inc, L.counts, [...groups(list)].map(g => g[0])]), o.lines.flatMap(l => l.line));
    } else {
      const n = r.nearest, rt = M.route(r.src, b.id, e).line, ghost = n.id !== b.id ? M.route(r.src, n.id, e).line : null; Object.assign(o, { route: rt, ghost });
      for (const a of r.list) { const k = tone(a.ready.p); marks[a.id] = { col: TONE[k], ring: k !== 'good' }; }
      marks[n.id] = { big: 1, col: TONE.near, label: 'Nearest: ' + n.h.name }; marks[b.id] = { big: 1, col: TONE.pick, label: b.h.name }; fit(JSON.stringify([L.at, b.id, n.id, e]), [...rt, ...(ghost || [])]);
    }
    const road = cs.filter(x => x.status === 'enroute');
    map.set({ ...o, marks, origin: c ? { at: c.origin, label: 'Patient' } : { at: L.at, label: many ? 'Incident' : 'Patient' }, ambs: road.map(x => ({ at: () => position(x), label: road.length < 6 ? x.id : '', faint: !!c && x.id !== c.id })) });
  }
  const fit = (key, pts) => { if (shown !== key) { shown = key; map.fit(pts); } };

  function draw() {
    if (!S()) return; tip.budget = 2; const cs = trips(), sel = cs.find(c => c.id === L.sel); turnedAway(cs); if (!sel && S().cases[L.sel]) L.sel = null; // that trip is over. One we cannot see at all may just be missing from an older update
    let r, b; if (L.mode === 'many') { if (!L.inc) replan(); } else { r = L.best = M.rank({ origin: L.at, cond: L.cond, vent: L.vent, critical: L.critical, ...facts() }); b = r.stabilise || r.list[0]; }
    leftSide(S().env);
    paint($('r'), `${sel ? tripCard(sel) : L.mode === 'one' ? suggest(r, b) : L.inc ? incidentCard() : incidentPlan()}${road(cs)}<p class="sim">Roads and hospital locations are real (OpenStreetMap). Bed and staff status is simulated.</p>`);
    paint($('hint'), L.hint || (sel || L.inc ? 'Tap the map to start another emergency.' : `Tap the map to place the ${L.mode === 'many' ? 'incident' : 'patient'}. Pinch or scroll to zoom.`)); drawMap(r, b, cs); linkBox();
  }
  connect('ops', '', draw); setInterval(() => { answerForThem(); draw(); }, 1000);
}
