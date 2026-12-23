// Does it work, how do we know, and where could we be wrong. The same experiment can be run again right here.
import { app, $, esc, paint, acts, logo } from '../ui.js';
import { net, J } from '../link.js'; import { M, loadCity, PLACES } from '../parts.js';
import { WORLDS, stat, saving } from '../sim.js'; import { seed } from '../state.js';

const NAMES = { nearest: 'Nearest hospital', directory: 'Nearest with the right department', score: 'Tayaar, no hospital reply', tayaar: 'Tayaar with pre-alert reply' };
const CASES = 400, PUBLISHED = 3000; // fresh runs start after the published seeds, so they are cases nobody has seen
export async function evidence() {
  const B = await J('/bench.json'), H = B.worlds.headline, P = H.policies, L = { world: 'headline', rows: [], left: 0 };
  const bars = (get, show, width) => `<div class="bars">${Object.keys(NAMES).map(k => `<span>${NAMES[k]}</span><span class="barline"><i class="${k === 'tayaar' ? 'y' : ''}" style="width:${width(get(k))}%"></i><b>${show(get(k))}</b></span>`).join('')}</div>`;
  const REAL = { Roads: 'roads', 'Hospital locations': 'hospitalLocations', 'Hospital departments': 'hospitalCapabilities', 'Beds and staff': 'liveReadiness', Traffic: 'traffic', 'Flood zones': 'floodZones' };
  app.innerHTML = `<div class="ev">${logo}<section class="stack"><h1>${Math.round(H.saved.mean)} minutes sooner to a team that can treat you</h1><p>We ran ${H.n.toLocaleString('en-IN')} simulated emergencies on Mumbai's real road network. Every method faced the same patient, traffic and hidden hospital status. Average saving against the nearest hospital: <b>${H.saved.mean} min (95% interval ± ${H.saved.ci95})</b>.</p></section>
    <section class="stack"><h2>Typical minutes to a ready team</h2>${bars(k => P[k].median, Math.round, v => v / P.nearest.median * 72)}<p class="sm mut">Median per method.</p></section>
    <section class="stack"><h2>First hospital was the right one</h2>${bars(k => P[k].firstDoor, v => Math.round(v) + '%', v => v * .8)}</section>
    <section class="stack box" id="run"></section>
    <section class="stack"><h2>What if we are wrong?</h2><p>The headline run is set up against us: true bed availability differs from our assumptions, reports go stale twice as fast as we expect, and a quarter of cases fall on a city-wide surge. The nearest-hospital method also gets a perfect referral after one refusal, which real crews do not.</p><div class="scroll"><table><tr><th>World</th><th>Cases</th><th>Average saving</th><th>Right first time</th><th>Slower than nearest</th></tr>${Object.values(B.worlds).map(w => `<tr><td>${w.label}</td><td>${w.n}</td><td>${w.saved.mean} ± ${w.saved.ci95} min</td><td>${w.policies.tayaar.firstDoor}%</td><td>${w.saved.slower}%</td></tr>`).join('')}</table></div><p><b>In ${H.saved.slower}% of cases Tayaar was slower</b>, mostly because the nearest hospital happened to be free. That is why the crew always has the last word.</p></section>
    <section class="stack" id="sum"></section>
    <section class="stack"><h2>By emergency</h2><div class="scroll"><table><tr><th>Condition</th><th>Cases</th><th>Nearest, average</th><th>Tayaar, average</th></tr>${Object.entries(B.byCondition).map(([k, v]) => `<tr><td>${net.clin.conditions[k].label}</td><td>${v.n}</td><td>${v.nearest.mean} min</td><td><b>${v.tayaar.mean} min</b></td></tr>`).join('')}</table></div></section>
    <section class="stack"><h2>Real and simulated</h2><div class="scroll"><table>${Object.entries(REAL).map(([k, v]) => `<tr><td><b>${k}</b></td><td>${net.city.provenance[v]}</td></tr>`).join('')}</table></div></section></div>`;

  // ---------- run it yourself ----------
  const n = Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 2) - 1)); let workers = [];
  acts.world = v => { if (!L.left) { L.world = v; L.rows = []; draw(); } };
  acts.run = () => {
    if (L.left) return; const start = PUBLISHED + Math.floor(Math.random() * 1e5); Object.assign(L, { rows: [], left: n, start });
    workers = [...Array(n)].map((_, i) => {
      const w = new Worker('/sim.worker.js', { type: 'module' }), end = () => { w.terminate(); L.left--; draw(); };
      w.onmessage = e => { if (!e.data) return end(); L.rows.push(...e.data); draw(); }; w.onerror = () => { L.failed = true; end(); };
      w.postMessage({ world: L.world, from: start + Math.floor(CASES * i / n), to: start + Math.floor(CASES * (i + 1) / n) }); return w;
    }); draw();
  };
  function draw() {
    const old = B.worlds[L.world], done = !L.left && L.rows.length, s = L.rows.length > 20 ? saving(L.rows) : null, get = k => stat(L.rows, k).median;
    const agrees = s && Math.abs(s.mean - old.saved.mean) <= s.ci95 + old.saved.ci95;
    paint($('run'), `<h2>Do not take our word for it</h2><p>Run ${CASES} new emergencies on this device now, with patients the published run never saw.</p>
      <div class="seg wrap">${Object.entries(WORLDS).map(([k, w]) => `<button data-a="world" data-v="${k}" class="${L.world === k ? 'on' : ''}" ${L.left ? 'disabled' : ''}>${w.label}</button>`).join('')}</div>
      <button class="btn go" data-a="run" ${L.left ? 'disabled' : ''}>${L.left ? `${L.rows.length} of ${CASES} done` : done ? `Run another ${CASES}` : `Run ${CASES} new cases`}</button>
      ${s ? `${bars(get, Math.round, v => v / Math.max(...Object.keys(NAMES).map(get)) * 72)}<p role="status"><b>This run: ${s.mean} ± ${s.ci95} min saved on average</b>, slower in ${s.slower}% of cases. Published: ${old.saved.mean} ± ${old.saved.ci95} min, slower in ${old.saved.slower}%.${done ? (agrees ? ' The two agree.' : ' The two do not overlap. That can happen by chance in a small run. Try again.') : ''}</p>` : ''}${L.failed ? '<p class="no">This browser could not run the simulation.</p>' : ''}`);
  }
  draw();

  // ---------- the sum, by hand ----------
  await loadCity(); const S = seed(net.city, net.clin), [place, at] = Object.entries(PLACES)[0], r = M.rank({ origin: at, cond: 'stemi', env: S.env, live: S.live, now: 1000 }), rows = [r.nearest, ...r.list.slice(0, 3)];
  const cost = a => (a.expected - a.eta) / (1 - a.ready.p); // printed with enough digits that a calculator gives the same answer
  paint($('sum'), `<h2>The whole method is one sum</h2><p>Heart attack in ${esc(place.split(',')[0])}, 6:30 pm. Expected minutes = drive + chance it is not ready × cost of being turned away. The cost is 15 minutes lost at the door plus the way to the next best hospital. You can check it with a calculator.</p>
    <div class="scroll"><table><tr><th>Hospital</th><th>Drive</th><th>Not ready</th><th>If turned away</th><th>Expected</th></tr>${rows.map((a, i) => `<tr><td>${esc(a.h.name)}${i ? '' : ' (nearest)'}</td><td>${a.eta.toFixed(2)}</td><td>${((1 - a.ready.p) * 100).toFixed(1)}%</td><td>${cost(a).toFixed(1)}</td><td><b>${a.expected.toFixed(1)} min</b></td></tr>`).join('')}</table></div>`);
}
