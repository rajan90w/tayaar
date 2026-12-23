// The ambulance crew's phone. One tap to a hospital, and everything keeps working without signal.
import { app, $, esc, mins, pc, paint, acts, icon, logo, newId, hex, query, copy, stayAwake } from '../ui.js';
import { net, connect, post, flush, lost, setOffline, now, hosp, dev, realTime, publicOrigin } from '../link.js';
import { G, M, base, loadCity, PLACES, AGES, VITALS, demoPatient, conditions, prepList, legEvent, legRoute, position, left, replies, need, why, nearestName } from '../parts.js';
import { snap, advise, toSMS } from '../engine.js'; import { CityMap, TONE } from '../map.js';
import { LANGS, pickLang, talk, voiceOf } from '../i18n.js'; import { framed, soundOn, setSound, chime, speak } from '../sound.js'; import { qr } from '../qr.js';

const QUIET = 3;   // simulated minutes without a reply before we say so
const BEAT = 3000; // ms between "we are still coming, this is our arrival time"

export async function crew() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => { });
  await loadCity();
  const first = Object.keys(PLACES)[0];
  const L = { step: 'pick', cond: null, vent: false, critical: false, place: first, fix: null, note: '', kept: null, panel: null, trip: null, lang: pickLang(query.get('lang') || localStorage.lang) };
  let t = talk(L.lang), drawn = ''; const said = new Set();
  app.innerHTML = '<div class="crew"><header class="row" id="h"></header><div id="n"></div><div id="a" role="alert"></div><div class="map" id="m" data-keep></div><main id="b"></main></div>';
  const mapEl = $('m'), map = new CityMap(mapEl, G, net.city, base);

  // ---------- where we are and what we know ----------
  const trip = () => Object.values(net.S?.cases || {}).find(c => c.status !== 'closed');
  const tracked = () => L.fix && realTime();                    // a field trial follows the phone; the demo drives the route by itself
  const where = () => { const c = trip(); return tracked() ? L.fix : c ? position(c) : L.place === 'gps' && L.fix ? L.fix : PLACES[L.place] || PLACES[first]; };
  const eta = c => tracked() ? M.eta(snap(G, L.fix), c.leg.to, net.S.env) : left(c);
  const rank = () => { const c = trip(), { env, live, seen, ahead } = net.S; return M.rank({ origin: where(), cond: c?.cond || L.cond, vent: c ? c.vent : L.vent, critical: c ? c.critical : L.critical, env, live, seen, ahead, replies: replies(c), keep: c?.leg?.to, now: now() }); };
  const backup = (r, to) => r.list.find(a => a.id !== to && !a.ready.declined)?.id;
  const say = (key, text, tune) => { if (said.has(key)) return; said.add(key); if (tune) chime(tune); speak(text, voiceOf(L.lang)); }; // each piece of news once

  // ---------- taps ----------
  const redraw = () => draw();
  acts.cond = v => { L.cond = v; L.step = 'choose'; L.note = ''; draw(); scrollTo(0, 0); };
  acts.back = () => { L.step = 'pick'; draw(); }; acts.vent = v => { L.vent = v; draw(); }; acts.crit = v => { L.critical = v; draw(); };
  acts.place = v => { L.place = v; L.note = ''; if (v === 'gps') locate(); draw(); };
  acts.lang = v => { L.lang = localStorage.lang = pickLang(v); t = talk(L.lang); document.documentElement.lang = L.lang; draw(); };
  acts.sound = () => { setSound(!soundOn()); draw(); }; acts.off = () => { setOffline(!net.offline); };
  acts.go = to => {
    const id = newId('T', net.S.cases), r = rank(), from = where();
    Object.assign(L, { step: 'pick', kept: null, panel: null, note: '' });
    say('go' + id, t('sayGo', { h: hosp(to).name, m: mins(M.eta(r.src, to, net.S.env)) }));
    post({ type: 'case.open', case: id, dev, token: hex(12), cond: L.cond, vent: L.vent, critical: L.critical, origin: from, ...(realTime() ? {} : demoPatient(L.cond, L.critical)) }, { ...legEvent(id, to, from, backup(r, to), net.S.env), dev });
    L.vent = L.critical = false; scrollTo(0, 0);
  };
  acts.take = id => post({ type: 'case.take', case: id, dev });
  acts.divert = to => { L.kept = null; const c = trip(); post({ ...legEvent(c.id, to, where(), backup(rank(), to), net.S.env), dev }); say('to' + to, t('sayGo', { h: hosp(to).name, m: mins(left(c)) })); };
  acts.stay = v => { L.kept = v; draw(); };
  acts.onward = to => { const c = trip(); post({ type: 'case.stable', case: c.id, dev }); acts.divert(to); };
  const update = o => post({ type: 'case.vitals', case: trip().id, dev, vitals: {}, ...o });
  acts.vit = (v, el) => update({ vitals: { [el.dataset.k]: v.trim() } }); acts.age = v => update({ age: v }); acts.sex = v => update({ sex: v });
  acts.nowvent = v => update({ vent: v }); acts.nowcrit = v => update({ critical: v });
  acts.arrive = () => { post({ type: 'case.arrive', case: trip().id, dev }); scrollTo(0, 0); };
  acts.close = () => { const c = trip(); L.trip = null; L.note = c.status === 'arrived' ? 'finished' : ''; L.panel = null; post({ type: 'case.close', case: c.id, dev }); scrollTo(0, 0); };
  acts.panel = v => { L.panel = L.panel === v ? null : v; draw(); };
  acts.share = async url => {
    if (navigator.share) return navigator.share({ title: 'Tayaar', url }).catch(() => { }); // they may close the share sheet
    if (await copy(url)) { L.copied = true; draw(); setTimeout(() => { L.copied = false; draw(); }, 2000); }
  };
  addEventListener('message', e => { // the guided demo presses our buttons for us
    if (e.origin !== location.origin || !e.data?.crew) return; const { crew: a, v } = e.data, c = trip();
    if (a !== 'best') return acts[a]?.(v);
    const r = rank(), next = c && advise(r, c.leg.to, replies(c)[c.leg.to]); acts[c ? 'divert' : 'go'](next?.best.id || (r.stabilise || r.list[0]).id);
  });

  // ---------- real position ----------
  const canLocate = isSecureContext && 'geolocation' in navigator; let watch = null;
  function locate() {
    L.note = 'finding'; if (watch !== null) navigator.geolocation.clearWatch(watch);
    watch = navigator.geolocation.watchPosition(p => {
      const at = [p.coords.latitude, p.coords.longitude];
      if (M.covers(at)) { L.fix = at; if (L.note === 'finding') L.note = 'near'; } else if (!L.fix) { L.note = 'outside'; L.place = first; }
      draw();
    }, () => { if (!L.fix) { L.note = 'nogps'; L.place = first; draw(); } }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 });
  }

  // ---------- drawing ----------
  const bar = () => paint($('h'), `${logo}<select class="tiny" data-a="lang" aria-label="${t('language')}">${LANGS.map(([k, n]) => `<option value="${k}" ${k === L.lang ? 'selected' : ''}>${n}</option>`).join('')}</select>
    ${framed ? '' : `<button class="round" data-a="sound" aria-label="${t(soundOn() ? 'soundOff' : 'soundOn')}">${icon(soundOn() ? 'sound' : 'mute')}</button>`}${realTime() ? '' : `<button class="tiny ${net.offline ? 'warn' : ''}" data-a="off">${icon(net.offline ? 'signal' : 'nosignal', 18)}${t(net.offline ? 'restore' : 'cut')}</button>`}`);
  const show = (key, line, o) => { mapEl.hidden = false; if (drawn !== key) { drawn = key; map.size(); map.fit(line); } map.set({ route: line, zones: net.S.env.zones, ...o }); };

  function pick() {
    mapEl.hidden = true; drawn = '';
    const jobs = net.S.jobs || [], places = Object.keys(PLACES);
    paint($('b'), `${L.note === 'finished' || L.note === 'ended' ? `<p class="note">${icon('check')}${t(L.note)}</p>` : ''}
      ${jobs.map(j => `<div class="job"><div><p class="b">${t('job')}</p><p>${t(j.cond)}, ${esc(hosp(j.to).name)}</p></div><button class="btn" data-a="take" data-v="${j.id}">${t('take')}</button></div>`).join('')}
      <h1>${t('ask')}</h1><div class="conds">${conditions().map(([k]) => `<button data-a="cond" data-v="${k}"><b>${t(k)}</b><span>${t(k + '_')}</span></button>`).join('')}</div>
      <div class="two">${chk('vent', 'vent', L.vent)}${chk('crit', 'crit', L.critical)}</div>
      <label class="field">${t('where')}<select data-a="place">${canLocate ? `<option value="gps" ${L.place === 'gps' ? 'selected' : ''}>${t('gps')}</option>` : ''}${places.map(p => `<option value="${p}" ${p === L.place ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
      ${['finding', 'near', 'outside', 'nogps'].includes(L.note) ? `<p class="sm" role="status">${t(L.note, { p: L.fix ? nearestName(L.fix) : '' })}</p>` : ''}<p class="sim">${t('sim')}</p>`);
  }
  const chk = (a, word, on) => `<label class="chk"><input type="checkbox" data-a="${a}" ${on ? 'checked' : ''}><span>${t(word)}</span></label>`;

  function choose() {
    const r = rank(), x = r.stabilise || r.list[0], rt = M.route(r.src, x.id, net.S.env);
    show('c' + x.id + where() + JSON.stringify(net.S.env), rt.line, { ambs: [{ at: where() }], marks: { [x.id]: { big: 1, col: TONE.pick, label: x.h.name } } });
    const option = a => `<button class="opt" data-a="go" data-v="${a.id}"><b>${esc(a.h.name)}</b><b>${mins(a.eta)} ${t('min')}</b><span class="sm mut">${esc(a.h.area)}</span><span class="sm mut">${t('ready', { p: pc(a.ready.p) })}</span></button>`;
    paint($('b'), `<div><p class="mut b">${t('goto', { c: t(L.cond) })}</p><h1>${esc(x.h.name)}</h1><p class="mut">${esc(x.h.area)}${rt.roads.length ? ', ' + t('via', { r: esc(rt.roads.slice(0, 2).join(', ')) }) : ''}</p></div>
      <div class="row figures"><div><div class="big">${mins(x.eta)}<small> ${t('min')}</small></div><span class="mut">${t('drive')}</span></div>${r.stabilise ? '' : `<div><div class="big">${pc(x.ready.p)}</div><span class="mut">${t('likely')}</span></div>`}</div>
      <button class="btn go" data-a="go" data-v="${x.id}">${t('go')}</button>
      <p>${r.stabilise ? t('closest') + (r.then ? ' ' + t('then', { h: esc(r.then.h.name), m: mins(r.then.eta) }) : '') : esc(why(r, x, t))}</p>
      ${r.stabilise ? '' : x.ready.parts.map(p => need(p, t)).join('')}
      <div><h3>${t('others')}</h3>${r.list.filter(a => a.id !== x.id).slice(0, 3).map(option).join('')}</div><button class="btn" data-a="back">${t('back')}</button>`);
  }

  function alertBox(c, r) { // the only thing that may interrupt a driver
    const now = advise(r, c.leg.to, replies(c)[c.leg.to]), h = hosp(c.leg.to).name; if (!now) return '';
    const { why: w, best, saves } = now, key = c.leg.to + best.id + w; if (L.kept === key) return '';
    const head = t(w, { h }), go = t('change', { h: best.h.name, m: mins(best.eta) });
    say('a' + key, head + '. ' + go, w === 'better' ? 'good' : 'alert');
    const reason = w === 'refused' ? c.replies[c.leg.to]?.why : '';
    return `<div class="alert"><h2>${esc(head)}</h2><p>${reason ? esc(reason) + '. ' : ''}${esc(go)}${saves >= 1 ? ' ' + t('saves', { m: mins(saves) }) : ''}</p><button class="btn" data-a="divert" data-v="${best.id}">${esc(t('changeTo', { h: best.h.name }))}</button><button class="quiet" data-a="stay" data-v="${key}">${esc(t('keep', { h }))}</button></div>`;
  }
  function drive(c) {
    const h = hosp(c.leg.to), min = eta(c), r = rank(), rep = c.replies[h.id], off = lost(), list = prepList(c), done = list.filter((_, i) => c.prep[i]).length;
    show(c.id + h.id + c.leg.start, legRoute(c.leg).line, { ambs: [{ at: where }], marks: { [h.id]: { big: 1, col: TONE.pick, label: h.name } } });
    paint($('a'), alertBox(c, r)); if (rep?.ok) say('yes' + h.id + rep.t, t('yes'), 'good');
    const status = rep ? t(rep.ok ? 'yes' : 'no', { w: rep.why }) : off ? t('waitsig') : now() - c.alertAt > QUIET ? t('quiet') : t('sent');
    paint($('b'), `<div class="row sp top"><div><p class="mut b">${c.id}, ${t(c.cond)}</p><h1>${esc(h.name)}</h1></div><div class="big">${mins(min)}<small> ${t('min')}</small></div></div>
      <p class="b ${rep ? (rep.ok ? 'ok' : 'no') : ''}">${esc(status)}</p>
      ${rep?.ok ? `<div class="ticks"><p class="sm mut">${t('prep', { n: done, m: list.length })}</p><ul>${list.map((p, i) => `<li class="${c.prep[i] ? 'ok' : 'mut'}">${icon(c.prep[i] ? 'check' : 'wait', 17)}${p}</li>`).join('')}</ul></div>` : ''}
      ${off && !rep ? `<div><p class="b">${t('sms')}</p><a class="sms" href="sms:?&body=${encodeURIComponent(toSMS(net.clin, c, min))}">${esc(toSMS(net.clin, c, min))}</a></div>` : ''}
      <button class="btn go" data-a="arrive">${t('arrived')}</button>${min < .5 ? `<p class="b">${t('due')}</p>` : ''}
      <div class="vit">${VITALS.map(([k, name]) => `<label>${k === 'hr' ? t('pulse') : name}<input data-a="vit" data-k="${k}" value="${esc(c.vitals[k])}" maxlength="7" autocomplete="off" inputmode="${k === 'bp' ? 'text' : 'numeric'}"></label>`).join('')}
        <label>${t('age')}<select data-a="age">${['', ...AGES].map(a => `<option value="${a}" ${(c.age || '') === a ? 'selected' : ''}>${a || '?'}</option>`).join('')}</select></label>
        <label>${t('sex')}<select data-a="sex">${[['', '?'], ...['M', 'F', 'X'].map(s => [s, t(s)])].map(([k, n]) => `<option value="${k}" ${(c.sex || '') === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div>
      <div><p class="sm mut">${t('worse')}</p><div class="two">${chk('nowvent', 'vent', c.vent)}${chk('nowcrit', 'crit', c.critical)}</div></div>
      <div class="two"><button class="btn" data-a="panel" data-v="family">${t('family')}</button><button class="btn" data-a="panel" data-v="cancel">${t('cancel')}</button></div>${panel(c, h)}`);
  }
  function panel(c, h) {
    if (L.panel === 'cancel') return `<div class="box"><p class="b">${esc(t('cancelSure', { h: h.name }))}</p><div class="two"><button class="btn n" data-a="close">${t('cancelYes')}</button><button class="btn" data-a="panel" data-v="cancel">${t('cancelNo')}</button></div></div>`;
    if (L.panel !== 'family') return '';
    const url = `${publicOrigin()}/family?t=${c.token}&lang=${L.lang}`;
    return `<div class="box"><p>${t('familyHelp')}${net.local ? ' ' + t('sameDevice') : ''}</p>${net.local ? '' : `${qr(url, t('family'))}<button class="btn" data-a="share" data-v="${url}">${t(L.copied ? 'copied' : 'share')}</button>`}<a class="btn" target="_blank" href="/family?t=${c.token}&lang=${L.lang}">${t('open')}</a></div>`;
  }
  function arrivedAt(c) {
    mapEl.hidden = true; drawn = ''; const h = hosp(c.leg.to), next = c.critical ? rank().then : null;
    paint($('b'), `<h1>${esc(t('at', { h: h.name }))}</h1>${next ? `<div class="box"><p>${esc(t('next', { h: h.name, n: next.h.name, m: mins(next.eta) }))}</p><button class="btn go" data-a="onward" data-v="${next.id}">${esc(t('stable', { n: next.h.name }))}</button></div>` : ''}
      <p>${t('hand')}</p><button class="btn ${next ? '' : 'go'}" data-a="close">${t('handed')}</button>`);
  }
  function draw() {
    if (!net.S) return; const c = trip();
    if (L.trip && !c) { if (!L.note && net.S.wiped === L.wiped) L.note = 'ended'; L.trip = L.panel = null; L.step = 'pick'; } if (c) { L.trip = c.id; L.note = ''; L.wiped = net.S.wiped; }
    bar(); paint($('n'), lost() ? `<div class="net off" role="status">${icon('nosignal')}<span>${t('nosignal')}${net.box.length ? ' ' + t('queued', { n: net.box.length }) : ''}</span></div>` : '');
    stayAwake(c?.status === 'enroute'); if (c?.status !== 'enroute') paint($('a'), '');
    c?.status === 'enroute' ? drive(c) : c?.status === 'arrived' ? arrivedAt(c) : L.step === 'choose' ? choose() : pick();
  }
  document.documentElement.lang = L.lang;
  connect('crew', dev, redraw, { outbox: true }); setInterval(redraw, 1000); flush();
  setInterval(() => { const c = trip(); if (c?.status === 'enroute' && !lost()) post({ type: 'case.beat', case: c.id, dev, eta: eta(c) }); }, BEAT);
}
