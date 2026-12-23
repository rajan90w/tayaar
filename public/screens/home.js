// The front door: what this is, shown as a race between two ambulances that leave the same patient.
import { app, $, esc, mins, paint, logo } from '../ui.js';
import { net, J, publicOrigin } from '../link.js'; import { G, M, base, loadCity, PLACES, lower } from '../parts.js';
import { TURNAROUND, along } from '../engine.js'; import { seed } from '../state.js'; import { CityMap, TONE } from '../map.js'; import { qr } from '../qr.js';

const PACE = 190, REST = 4000; // ms per simulated minute, and how long the result stays before the race starts again
export async function home() {
  const secure = net.info?.secure, url = publicOrigin() + '/crew';
  app.innerHTML = `<div class="home"><section class="hero"><div class="stack">${logo}<h1>The hospital that is ready, not the nearest</h1><p class="lead">तयार (tayaar) means ready. Tayaar tells an ambulance crew which hospital can treat this patient now, and tells that hospital who is coming.</p>
      <div class="row wrap">${secure ? '' : '<a class="btn go fit" href="/demo">Watch the guided demo</a>'}<a class="btn" href="/dispatch">Control room</a></div>
      <div class="row wrap links"><a href="/crew">Ambulance crew</a><a href="/hospital">Hospital desk</a><a href="/phone">Duty phone</a><a href="/evidence">Evidence</a></div></div>
      <div class="race"><div class="map" id="m"></div><div class="lanes" id="lanes"></div></div></section>
    <section class="facts3" id="facts"></section>
    <section class="row try">${secure ? '' : `${qr(url, 'Code that opens the crew app on a phone')}<div><h2>Hold the crew app in your hand</h2><p>${net.local ? 'Scan this, pick an emergency, then switch your phone to flight mode. It keeps working.' : 'Scan this on the same Wi-Fi, pick an emergency, and watch the ambulance appear in the control room.'}</p></div>`}</section>
    <p class="sim">Prototype for Singularity 2.0, PS-01. Roads and hospital locations are real (OpenStreetMap). Bed and staff status is simulated. Not for clinical use.</p></div>`;
  J('/bench.json').then(b => { const h = b.worlds.headline, p = h.policies; paint($('facts'), [[h.saved.mean + ' min', `saved on average against the nearest hospital, in ${h.n.toLocaleString('en-IN')} simulated emergencies`], [`${Math.round(p.tayaar.firstDoor)}%`, `reached the right hospital first. Going to the nearest: ${Math.round(p.nearest.firstDoor)}%`], [`${Math.round(h.saved.slower)}%`, 'were slower with Tayaar. We show those too']].map(([n, t]) => `<div><div class="big">${n}</div><p>${t}</p></div>`).join('')); });

  // The same case and the same sum as the control room shows when it opens.
  await loadCity(); const S = seed(net.city, net.clin), [place, at] = Object.entries(PLACES)[0], env = S.env, r = M.rank({ origin: at, cond: 'stemi', env, live: S.live, now: 1000 }), n = r.nearest, b = r.list[0];
  const next = M.rank({ node: M.hospitals.find(h => h.id === n.id).node, cond: 'stemi', env, live: S.live, now: 1000, skip: [n.id] }).list[0], one = M.route(r.src, n.id, env), two = M.route(M.hospitals.find(h => h.id === n.id).node, next.id, env), mine = M.route(r.src, b.id, env);
  const on = n.expected - n.eta - TURNAROUND, risk = b.expected - b.eta, lacks = lower(net.clin.resources[n.missing[0]]?.label || 'free bed').split(' +')[0];
  const map = new CityMap($('m'), G, net.city, base); map.fit([...one.line, ...two.line, ...mine.line], 1.3);
  const grey = t => t < n.eta ? along(one, t) : t < n.eta + TURNAROUND ? n.h.at : along(two, (t - n.eta - TURNAROUND) / on * two.min), gold = t => along(mine, t / b.expected * mine.min);
  const bar = (list, total) => `<div class="lane">${list.map(([m, cls, text]) => `<i class="${cls}" style="flex-grow:${m}"><span>${text}</span></i>`).join('')}<i class="rest" style="flex-grow:${Math.max(0, n.expected - total)}"></i></div>`;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches; let from = performance.now();
  const clock = () => { if (still) return n.expected; const t = (performance.now() - from) / PACE; if (t * PACE > n.expected * PACE + REST) from = performance.now(); return Math.min(t, n.expected); };
  function draw() {
    if (!$('lanes')) return; const t = clock(), cut = (m0, m) => Math.max(0, Math.min(m, t - m0));
    const seg = (m0, m, cls, text) => [cut(m0, m), cls, cut(m0, m) > m * .6 ? text : ''];
    paint($('lanes'), `<div class="row sp"><span>Nearest first</span><b>${mins(t)} min</b></div>${bar([seg(0, n.eta, 'drive', 'drive'), seg(n.eta, TURNAROUND, 'lost', `no ${lacks}, turned away`), seg(n.eta + TURNAROUND, on, 'drive', 'moved again')], t)}
      <div class="row sp"><span>Tayaar</span><b class="gold">${mins(Math.min(t, b.expected))} min</b></div>${bar([seg(0, b.eta, 'gold', 'straight to a ready team'), seg(b.eta, risk, 'risk', '')], Math.min(t, b.expected))}
      <p class="sm mut">Heart attack in ${esc(place.split(',')[0])}, 6:30 pm. Expected minutes to a team that can treat it, counting the risk of being turned away.</p>`);
    map.set({ ghost: t < n.eta + TURNAROUND ? one.line : two.line, route: mine.line, origin: { at, label: 'Patient' }, marks: { [n.id]: { big: 1, col: TONE.near, label: n.h.name }, [b.id]: { big: 1, col: TONE.pick, label: b.h.name }, ...(next.id !== b.id && t > n.eta + TURNAROUND && { [next.id]: { big: 1, col: TONE.near, label: next.h.name } }) }, ambs: [{ at: () => grey(clock()), faint: true }, { at: () => gold(Math.min(clock(), b.expected)) }] });
  }
  draw(); if (!still) setInterval(draw, 100);
}
