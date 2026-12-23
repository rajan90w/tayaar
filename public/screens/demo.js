// One emergency, three screens side by side, told in eight steps. Everything on them is the real app.
import { app, $, esc, mins, paint, acts, icon, logo } from '../ui.js';
import { net, post, look, reset, farewell, hosp, publicOrigin } from '../link.js'; import { M, loadCity, RAIN } from '../parts.js';
import { qr } from '../qr.js';

const FLOW = 10, FLOWS = 7000;      // the story clock runs at ten times real time for this long, then waits for the presenter
const AUTO = 7000, FINISH = 4500;   // ms per step in "Play all", and for the drive to the door at the end
const FREE = ['AHI', 'ZEN', 'SOMAIYA', 'RAHEJA'], JUDGE = 'ZEN';
const STAGE = ['crew', 'crew', 'hos', 'crew', 'crew', 'fam', 'hos', 'crew']; // where to look in each step; on a phone the screens are stacked
export async function demo() {
  if (net.info?.secure) { app.innerHTML = `<div class="ev">${logo}<h1>The guided demo needs the open mode</h1><p>Sign-in is on, and the demo wipes everything when it starts. Run <b>npm start</b> instead.</p></div>`; return; }
  await loadCity(); let i = -1, auto = null, busy = false, timer = null, desk = '', end = null, told = null, own = FLOW; // own: the speed this city runs at when no story is being told
  const say = m => $('crew').contentWindow.postMessage(m, location.origin), wait = ms => new Promise(r => setTimeout(r, ms));
  const current = async () => Object.values((await look()).cases).filter(c => c.status !== 'closed').sort((a, b) => b.opened - a.opened)[0];
  const until = async (test, ms = 5000) => { for (const t = Date.now(); Date.now() - t < ms; await wait(120)) { const c = await current(); if (test(c)) return c; } return current(); };
  const speed = v => post({ type: 'clock', speed: v });
  const flow = async (ms = FLOWS) => { clearTimeout(timer); await speed(FLOW); timer = setTimeout(() => speed(0), ms); }; // then the ambulance waits, however long the talk takes
  async function show(c) { // point the hospital and family screens at the trip
    if (!c?.leg) return; const u = '/hospital?id=' + c.leg.to; if (desk !== u) { desk = u; $('hos').src = u; } const f = $('fam'), t = '/family?t=' + c.token; if (f.dataset.t !== t) { f.dataset.t = t; f.src = t; }
  }
  const answer = async ok => { const c = await current(); if (!c?.leg || c.replies[c.leg.to]?.ok === ok) return; await post({ type: 'hosp.reply', case: c.id, h: c.leg.to, ok, ...(ok ? {} : { key: 'cath', why: 'Cath lab just became busy' }) }); };

  // The cath team at work: the crew sees each item on the shared checklist as it is ticked.
  const tick = async list => { for (const i of list) { await wait(850); const c = await current(); if (c?.replies[c.leg?.to]?.ok) await post({ type: 'hosp.prep', case: c.id, h: c.leg.to, i, on: true }); } };

  const steps = [
    ['Kurla, 6:30 pm, heavy rain. A 58-year-old man has crushing chest pain.', async () => {
      clearTimeout(timer); end = null; await reset(); const { live, rate } = await look(); own = Math.round(rate * 60000) || FLOW;
      await post({ type: 'env', env: { hour: 18.5, rain: 'heavy', zones: RAIN.heavy } }, ...FREE.filter(h => live[h]).flatMap(h => ['cath', 'icu'].map(k => ({ type: 'hosp.state', h, key: k, v: k === 'icu' ? 2 : 1 }))), { type: 'clock', speed: 0 });
      if ($('fam').dataset.t) { $('fam').dataset.t = ''; $('fam').src = '/family'; } say({ crew: 'back' });
    }],
    ['One tap. Tayaar picks the hospital that is ready, not the closest one.', async () => say({ crew: 'cond', v: 'stemi' })],
    ['The crew leaves at once. The hospital and the family know within a second.', async () => {
      const v = await look(), r = M.rank({ origin: [19.0745, 72.886], cond: 'stemi', env: v.env, live: v.live, now: v.now }); told = { name: r.nearest.h.name, min: r.nearest.expected };
      await flow(); say({ crew: 'best' }); await show(await until(c => c?.leg));
    }],
    ['The signal drops in an underpass. Matching still runs on the phone, and SMS takes over.', async () => { await flow(); say({ crew: 'off' }); }],
    ['Signal is back. The hospital\'s cath lab has just become busy, so they decline.', async () => { await flow(); say({ crew: 'off' }); await wait(900); await answer(false); }],
    ['Tayaar re-plans from where the ambulance is now. The crew accepts with one tap.', async () => { await flow(); const was = (await current())?.leg?.to; say({ crew: 'best' }); await show(await until(c => c?.leg && c.leg.to !== was)); }],
    ['The new hospital says yes. A bed is held and the cath team starts preparing.', async () => { await flow(); await answer(true); tick([2, 0]); }],
    ['The patient arrives to a waiting team. At handover, clinical details are erased.', async () => {
      clearTimeout(timer); const v = await look(), c = await current(); if (!c?.leg) return; const left = Math.max(0, c.leg.start + c.leg.min - v.now);
      await speed(Math.min(600, Math.max(FLOW, left * 60000 / FINISH))); tick([1]); await wait(FINISH); say({ crew: 'arrive' }); const a = await until(x => x?.status === 'arrived'); await speed(own);
      if (a?.arrivedAt) end = { took: a.arrivedAt - a.opened, to: hosp(a.leg.to).name, notice: a.okAt?.[a.leg.to] != null ? a.arrivedAt - a.okAt[a.leg.to] : null, no: a.legs.length - 1 };
    }],
  ];
  app.innerHTML = `<div class="demo"><nav></nav><div class="panes"><div class="pane"><span>Ambulance crew</span><iframe id="crew" title="Ambulance crew" src="/crew"></iframe></div><div class="pane"><span>Receiving hospital</span><iframe id="hos" title="Receiving hospital" src="/hospital?id=AHI"></iframe></div><div class="pane"><span>Family</span><iframe id="fam" title="Family" src="/family"></iframe></div></div><div id="end"></div><dialog id="judge" aria-label="Hand over a phone"></dialog></div>`;
  const nav = app.querySelector('nav');
  function draw() {
    paint(nav, `${logo}<p aria-live="polite">${i < 0 ? 'One emergency, three screens. Press Start.' : esc(steps[i][0])}</p>${net.local ? '' : `<button class="round" data-a="judge" aria-label="Hand a phone to someone" title="Hand a phone to someone">${icon('phone')}</button>`}<button class="btn" data-a="auto">${auto ? 'Pause' : 'Play all'}</button><button class="btn go fit" data-a="next">${i < 0 ? 'Start' : i === steps.length - 1 ? 'Start again' : `Next (${i + 1} of ${steps.length})`}</button>`);
    paint($('end'), end && i === steps.length - 1 ? `<div class="ending"><div><div class="mut b">This patient, with one refusal on the way</div><div class="big">${mins(end.took)}<small> min</small></div><p>from the call to ${esc(end.to)}</p></div><div><div class="mut b">Nearest hospital first</div><div class="big">${mins(told.min)}<small> min</small></div><p>expected. ${esc(told.name)} has no cath lab</p></div><div><div class="mut b">The team knew</div><div class="big">${end.notice === null ? '0' : mins(end.notice)}<small> min</small></div><p>before the ambulance reached the door</p></div><a class="btn" href="/evidence">See 3,000 cases</a></div>` : '');
  }
  const stage = el => { el.style.scrollMarginTop = nav.offsetHeight + 6 + 'px'; el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }; // just below the bar that stays on top
  async function go(to, act = true) {
    busy = true; i = to; draw(); if (innerWidth <= 1000) stage($(STAGE[i]).parentElement); try { if (act) await steps[i][1](); } finally { busy = false; if (auto && i === steps.length - 1) { clearInterval(auto); auto = null; } draw(); } if (again) { again = false; go((i + 1) % steps.length); }
  }
  let again = false, pressed = 0; // a press while a step is still finishing is remembered; an accidental double click is not
  acts.next = () => { const quick = Date.now() - pressed < 300; pressed = Date.now(); if (quick) return; if (busy) again = true; else go((i + 1) % steps.length); };
  acts.auto = () => { if (auto) { clearInterval(auto); auto = null; } else { if (i === steps.length - 1) i = -1; acts.next(); auto = setInterval(() => { if (!busy) acts.next(); }, AUTO); } draw(); };
  acts.judge = () => { const url = `${publicOrigin()}/hospital?id=${JUDGE}`; paint($('judge'), `<div class="row sp"><h2>You are the nurse</h2><button class="round" data-a="judgeClose" aria-label="Close">${icon('cross')}</button></div>${qr(url, 'Code that opens the hospital desk')}<p>Scan this on the same Wi-Fi. When the ambulance is sent to ${esc(hosp(JUDGE).name)}, your phone rings. Tap "We are ready" and the story goes on.</p><p class="sms">${esc(url)}</p>`); $('judge').showModal(); };
  acts.judgeClose = () => $('judge').close();
  // Somebody may answer on a real phone before the script does. Then the story simply moves on.
  setInterval(async () => { if (busy || i !== 5) return; const c = await current(); if (c?.leg && c.replies[c.leg.to]?.ok && !busy && i === 5) { go(6, false); tick([2, 0]); } }, 700);
  addEventListener('keydown', e => { if (e.key === 'ArrowRight' && !e.repeat) acts.next(); }); // clickers send this key
  addEventListener('pagehide', () => { clearTimeout(timer); if (i >= 0) farewell({ type: 'clock', speed: own }); }); // never leave the city standing still for the other screens
  draw();
}
