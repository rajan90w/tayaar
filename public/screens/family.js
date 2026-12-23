// What relatives see: which hospital, how long, and whether it is ready. Never the illness, never the ambulance's position.
import { app, esc, mins, paint, acts, logo, query } from '../ui.js';
import { net, connect, now, lost } from '../link.js'; import { LANGS, pickLang, talk } from '../i18n.js';

export async function family() {
  document.body.className = 'paper'; const token = query.get('t') || ''; let lang = pickLang(query.get('lang')), t = talk(lang), whole = null;
  acts.lang = v => { lang = v; t = talk(lang); draw(); };
  function draw() {
    const S = net.S; if (!S) return; document.documentElement.lang = lang;
    const min = S.eta ? Math.max(0, S.eta.min - (now() - S.eta.t)) : 0, here = S.status === 'arrived' || S.status === 'closed', ended = S.status === 'ended' || (S.missing && token);
    if (S.eta && (whole === null || min > whole)) whole = min;
    const body = ended ? `<h1>${t('fNone')}</h1>` : !S.hospital ? `<h1>${t('fSoon')}</h1>` : `<div><p class="mut b">${t(here ? 'fHere' : 'fGo')}</p><h1>${esc(S.hospital.name)}</h1><p>${esc(S.hospital.area)}</p></div>
      ${here ? '' : `<div role="timer"><div class="big">${mins(min)}</div><p class="b">${t('fMin')}</p></div><div class="track"><i style="width:${whole ? Math.round((1 - min / whole) * 100) : 0}%"></i></div><p class="b ${S.ready ? 'ok' : ''}">${t(S.ready ? 'fReady' : 'fWait')}</p>${S.moved ? `<p>${t('fMoved')}</p>` : ''}`}
      <p>${t('fBring')}</p><a class="btn go" target="_blank" rel="noreferrer" href="https://www.openstreetmap.org/directions?to=${S.hospital.at.join('%2C')}">${t('fMap')}</a>`;
    paint(app, `<div class="fam">${logo}<div class="seg">${LANGS.map(([k, n]) => `<button data-a="lang" data-v="${k}" class="${lang === k ? 'on' : ''}" aria-pressed="${lang === k}">${n}</button>`).join('')}</div>${lost() ? `<p class="net off" role="status">${t('fOff')}</p>` : ''}${body}</div>`);
  }
  connect('family', token, draw); setInterval(draw, 1000);
}
