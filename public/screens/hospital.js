// The emergency desk. A patient arrives here first as a card with two big buttons.
import { app, esc, mins, paint, acts, icon, logo, plural, stayAwake } from '../ui.js';
import { net, connect, post, lost, now, hosp, full, ours, realSeconds } from '../link.js';
import { VITALS, prepList } from '../parts.js'; import { needsFor, flag } from '../engine.js';
import { framed, soundOn, soundBlocked, flipSound, chime } from '../sound.js';

const SILENT = 12;             // real seconds without a sign of the ambulance before we say its signal is gone
const AGAIN = 10000, RINGS = 6; // the alarm repeats until somebody answers, but not for ever

export async function hospital() {
  document.body.className = 'paper';
  const id = ours('desk'), h = hosp(id), asking = new Set(), rung = {}, seen = {}; let started = false;
  const answer = (v, o) => { asking.delete(v); post({ type: 'hosp.reply', case: v, h: id, ...o }); };
  acts.pick = v => { location.search = '?id=' + v; }; acts.sound = () => { flipSound(); draw(); };
  acts.yes = v => answer(v, { ok: true }); acts.ask = v => { asking.has(v) ? asking.delete(v) : asking.add(v); draw(); };
  acts.no = v => { const [c, key] = v.split(':'); answer(c, { ok: false, key }); };
  acts.prep = (on, el) => post({ type: 'hosp.prep', case: el.dataset.c, h: id, i: +el.dataset.i, on });
  acts.set = v => { const [key, n] = v.split(':'); post({ type: 'hosp.state', h: id, key, v: +n }); }; acts.fresh = () => post({ type: 'hosp.fresh', h: id });

  // Ring for a new patient, for one who got worse, and again while nobody has answered.
  function ring(list) {
    for (const a of list) {
      const r = rung[a.id] ??= { n: 0, at: 0 }; if (a.changed && a.changed !== seen[a.id]) { seen[a.id] = a.changed; if (started) chime('alert'); }
      if (a.reply || a.status === 'arrived' || r.n >= RINGS || Date.now() - r.at < AGAIN) continue; r.n++; r.at = Date.now(); if (started || r.n > 1) chime('alert');
    }
    started = true;
  }

  function vitals(a) {
    return `<div class="facts">${VITALS.map(([k, name]) => { const v = a.vitals[k], f = flag(k, v); return `<div class="${f && 'bad'}">${name}<b>${esc(v || v === 0 ? v : '?')}</b>${f ? `<span>${f === 'low' ? 'Low' : 'High'}</span>` : ''}</div>`; }).join('')}</div>`;
  }
  function reasons(a) {
    const l = [...needsFor(net.clin, a).filter(k => h.caps.includes(k)), 'er'];
    return `<div class="box"><p class="b">Why not? The crew and the control room see this at once.</p><div class="reasons">${l.map(k => `<button class="btn n" data-a="no" data-v="${a.id}:${k}">${net.clin.resources[k].no}</button>`).join('')}<button class="btn" data-a="ask" data-v="${a.id}">Go back</button></div></div>`;
  }
  function card(a) {
    const c = net.clin.conditions[a.cond], t = now(), here = a.status === 'arrived', gone = a.phone && !here && realSeconds(t - a.beat) > SILENT, who = [a.age, { M: 'man', F: 'woman' }[a.sex]].filter(Boolean).join(' ');
    const held = a.held.map(k => ({ icu: 'One ICU bed', vent: 'a ventilator' }[k])).join(' and ').replace(/^a /, 'A ');
    return `<section class="card ${a.reply || here ? '' : 'new'}" data-key="${a.id}"><div class="row sp top"><div><h1>${a.critical ? `<span class="no">${net.clin.critical.label}</span>, ` : ''}${a.critical ? c.label.toLowerCase() : c.label}</h1><p class="mut">${[a.id, esc(who), a.vent && 'needs ventilator'].filter(Boolean).join(', ')}</p>${gone ? '<p class="b no">Ambulance has no signal, arrival time is estimated</p>' : ''}${a.changed ? `<p class="b no">Patient got worse ${t - a.changed < 1 ? 'just now' : mins(t - a.changed) + ' min ago'}</p>` : ''}</div><div class="big">${here ? 'Here' : mins(a.eta.min - (t - a.eta.t)) + '<small> min</small>'}</div></div>
      ${vitals(a)}
      ${asking.has(a.id) ? reasons(a) : a.reply ? (a.reply.ok ? `<p class="b ok">Accepted.${held ? ` ${held} ${a.held.length > 1 ? 'are' : 'is'} held for this patient.` : ''}</p>
        <ul class="prep">${prepList(a).map((p, i) => `<li><label><input type="checkbox" data-a="prep" data-c="${a.id}" data-i="${i}" ${a.prep[i] ? 'checked' : ''}>${p}</label></li>`).join('')}</ul>${here ? '' : `<button class="btn n" data-a="ask" data-v="${a.id}">We can no longer take them</button>`}`
        : `<p class="b no">Declined: ${esc(a.reply.why)}. The crew has been told.</p>${here ? '' : `<button class="btn" data-a="yes" data-v="${a.id}">Undo: we can take them</button>`}`)
      : here ? '<p>The ambulance is at your door.</p>' : `<div class="row answer"><button class="btn y" data-a="yes" data-v="${a.id}">We are ready</button><button class="btn n" data-a="ask" data-v="${a.id}">Cannot take them</button></div>`}</section>`;
  }
  function stock(k) {
    const r = net.clin.resources[k], s = net.S.live[k], n = s?.v, t = now(), counted = !r.serves, er = k === 'er', up = er ? !s : n > 0;
    const state = er ? (up ? 'Open' : 'Full') : !s ? 'Not reported' : counted ? n + ' free' : n ? 'Ready' : 'Not available';
    const button = (v, text, label) => `<button data-a="set" data-v="${k}:${v}" aria-label="${r.label}: ${label}">${text}</button>`;
    return `<div><div class="b">${r.label}</div><div class="row sp"><span class="${!s && !er ? 'mut' : up ? 'ok' : 'no'}">${state}${s ? `<br><span class="sm mut">${t - s.t < 2 ? 'just now' : mins(t - s.t) + ' min ago'}</span>` : ''}</span><span class="tog">${counted ? button(Math.max(0, (n || 0) - 1), icon('minus', 18), 'one fewer') + button((n || 0) + 1, icon('plus', 18), 'one more') : button(up ? 0 : 1, er ? (up ? 'Mark full' : 'Mark open') : up ? 'Mark busy' : 'Mark ready', er ? (up ? 'mark full' : 'mark open') : up ? 'mark busy' : 'mark ready')}</span></div></div>`;
  }
  function draw() {
    if (!net.S) return; const all = net.S.alerts, of = k => all.filter(a => a.kind === k), inc = of('incoming').sort((a, b) => !!a.reply - !!b.reply || a.eta.min + a.eta.t - b.eta.min - b.eta.t), waiting = inc.filter(a => !a.reply && a.status === 'enroute').length;
    ring(inc); document.title = `${waiting ? `(${waiting}) ` : ''}${h.name}, Tayaar`;
    const pick = net.info?.secure ? `<h2>${esc(full(h))}</h2>` : `<select class="title" data-a="pick" aria-label="Hospital">${net.city.hospitals.map(x => `<option value="${x.id}" ${x.id === id ? 'selected' : ''}>${esc(full(x))}</option>`).join('')}</select>`;
    paint(app, `<div class="hosp"><header class="row sp ${framed ? '' : 'wrap'}"><div class="row">${logo}${pick}</div>${framed ? `<button class="round" data-a="sound" aria-label="Alarm ${soundOn() ? 'on' : 'off'}">${icon(soundOn() ? 'sound' : 'mute')}</button>` : `<button class="btn ${soundBlocked() ? 'warn' : ''}" data-a="sound">${icon(soundOn() ? 'sound' : 'mute')}${soundBlocked() ? 'Tap to allow the alarm' : soundOn() ? 'Alarm on' : 'Alarm off'}</button>`}</header>
      ${lost() ? `<p class="net off" role="status">${icon('nosignal')}No connection. Trying again. Your taps are kept.</p>` : ''}
      ${inc.length ? '' : '<div class="card"><h2>No ambulance on the way</h2><p class="mut">New patients appear here the moment a crew sets off.</p></div>'}
      ${inc.map(card).join('')}
      ${of('gone').map(a => `<div class="card slim" data-key="g${a.id}"><p><b>Stand down: ${a.id} is no longer coming to you.</b> ${net.clin.conditions[a.cond].label}. Thank you for being ready.</p></div>`).join('')}
      ${of('standby').length ? `<div class="card slim" data-key="standby"><h3>You are the backup for ${plural(of('standby').length, 'patient')}</h3><p>${of('standby').map(a => `${a.id}, ${net.clin.conditions[a.cond].label.toLowerCase()}`).join('. ')}. Going to another hospital first. Nothing to do yet.</p></div>` : ''}
      <section class="card" data-key="stock"><div class="row sp wrap"><h2>What you have right now</h2><button class="btn" data-a="fresh">Still correct</button></div><div class="res">${['er', ...h.caps].map(stock).join('')}</div><p class="sim">Simulated data. This prototype is not connected to ${esc(h.name)}.</p></section></div>`);
  }
  stayAwake(true); connect('hospital', id, draw); setInterval(draw, 1000);
}
