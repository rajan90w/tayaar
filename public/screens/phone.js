// The duty phone of a hospital that does not have the app: any basic handset, plain text messages.
// The server sends the same texts through a real SMS gateway when one is set up.
import { app, $, esc, paint, acts, logo } from '../ui.js';
import { net, connect, post, lost, now, hosp, full, ours } from '../link.js'; import { chime } from '../sound.js';

const KEYS = [['1', ''], ['2', 'abc'], ['3', 'def'], ['4', 'ghi'], ['5', 'jkl'], ['6', 'mno'], ['7', 'pqrs'], ['8', 'tuv'], ['9', 'wxyz'], ['Clear', ''], ['0', ''], ['Send', '']];
export async function phone() {
  const id = ours('phone'), h = hosp(id); let typed = '', count = null;
  const press = k => {
    if (k === 'Clear') typed = ''; else if (k !== 'Send') typed = (typed + k).slice(0, 20); else if (typed) { post({ type: 'sms.in', h: id, text: typed }); typed = ''; }
    draw();
  };
  acts.key = press; acts.pick = v => { location.search = '?id=' + v; };
  addEventListener('keydown', e => { if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') press('Send'); else if (e.key === 'Backspace') { typed = typed.slice(0, -1); draw(); } });
  app.innerHTML = '<div class="duty"><header class="row sp wrap" id="top"></header><div class="handset"><div class="screen"><div class="row sp sm" id="bar"></div><div class="texts" id="texts" aria-live="polite"></div><div class="typing" id="typing"></div></div><div class="keys" id="keys"></div></div></div>';
  paint($('keys'), KEYS.map(([k, l]) => `<button data-a="key" data-v="${k}"><b>${k}</b><span>${l}</span></button>`).join(''));
  function draw() {
    if (!net.S) return; const l = net.S.sms.slice(-6), n = net.S.sms.filter(m => !m.me).length;
    paint($('top'), `${logo}${net.info?.secure ? `<h2>${esc(h.name)}</h2>` : `<select class="tiny" data-a="pick" aria-label="Hospital">${net.city.hospitals.map(x => `<option value="${x.id}" ${x.id === id ? 'selected' : ''}>${esc(full(x))}</option>`).join('')}</select>`}<p class="mut sm">A hospital without the app gets the same alert as a text message, and answers with one key.</p>`);
    paint($('bar'), `<span>${lost() ? 'No signal' : 'Tayaar SMS'}</span><span>${esc(h.name)}</span>`);
    paint($('texts'), l.length ? l.map(m => `<p class="${m.me ? 'me' : ''}">${esc(m.text)}<span>${now() - m.t < 1 ? 'now' : Math.round(now() - m.t) + ' min ago'}</span></p>`).join('') : '<p class="none">No messages. An alert arrives here when an ambulance is sent to this hospital.</p>');
    paint($('typing'), `<span>${esc(typed) || 'Press 1 if ready, 2 if full'}</span>`);
    if (count !== null && n > count) { chime('alert'); $('texts').scrollTop = 1e6; } count = n;
  }
  connect('hospital', id, () => { draw(); $('texts').scrollTop = 1e6; }); setInterval(draw, 1000);
}
