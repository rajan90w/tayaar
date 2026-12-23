// Uses the whole product in headless Chrome the way people would, and saves screenshots.
//   node tools/e2e.mjs [outDir]                     with its own servers
//   STATIC=1 node tools/e2e.mjs [outDir]            static files only, as on Vercel
//   URL=https://... node tools/e2e.mjs [outDir]     a deployed site
// ONLY=crew,desk runs just those parts. Each part gets its own browser profile and server, so they run side by side.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import http from 'node:http';
import { createApp } from '../server/server.js';
const out = process.argv[2] || 'shots'; fs.mkdirSync(out, { recursive: true });
const hosted = !!(process.env.STATIC || process.env.URL), only = process.env.ONLY?.split(','), pub = new URL('../public', import.meta.url).pathname;
const zzz = ms => new Promise(r => setTimeout(r, ms)), listen = (s, port = 0) => new Promise(r => s.listen(port, () => r(`http://localhost:${s.address().port}`)));

// ---------- something to test against ----------
function staticSite() { // follows vercel.json, so the rewrites and headers are tested too
  const v = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url))), T = { js: 'text/javascript', css: 'text/css', json: 'application/json', webmanifest: 'application/manifest+json', html: 'text/html', svg: 'image/svg+xml', woff2: 'font/woff2' };
  return http.createServer((q, r) => {
    let p = new URL(q.url, 'http://x').pathname; if (p === '/') p = '/index.html'; if (!fs.existsSync(pub + p)) p = v.rewrites.find(x => x.source === p)?.destination || p;
    if (!fs.existsSync(pub + p)) { r.writeHead(404, { 'content-type': 'text/html' }); return fs.createReadStream(pub + '/404.html').pipe(r); }
    r.writeHead(200, { ...Object.fromEntries(v.headers[0].headers.map(h => [h.key, h.value])), 'content-type': T[p.split('.').pop()] || 'text/plain' }); fs.createReadStream(pub + p).pipe(r);
  });
}
async function site(opts) {
  if (process.env.URL) return { url: process.env.URL.replace(/\/$/, ''), close() { } };
  if (hosted) { const s = staticSite(); return { url: await listen(s), close: () => { s.close(); s.closeAllConnections(); } }; }
  const app = createApp(opts); return { app, url: await listen(app.server), close: () => { app.close(); app.server.closeAllConnections(); } };
}

// ---------- a browser ----------
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'tayaar-')), errs = []; let fails = 0, n = 0;
const ch = spawn(process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--remote-debugging-port=0', '--no-first-run', '--autoplay-policy=user-gesture-required', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--user-data-dir=' + prof, 'about:blank']);
const port = await new Promise(r => ch.stderr.on('data', d => { const m = /127\.0\.0\.1:(\d+)/.exec(d); if (m) r(m[1]); }));
async function talk(url, onEvent) {
  const ws = new WebSocket(url), wait = new Map(); await new Promise(r => ws.onopen = r);
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { wait.get(m.id)?.(m); wait.delete(m.id); } else onEvent?.(m); };
  return (method, params = {}) => new Promise(r => { wait.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
}
const main = await talk((await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl);
async function person(name, base) { // one person with their own browser profile; open() is a tab
  const { browserContextId } = (await main('Target.createBrowserContext')).result;
  return async (url, w, h, scale = 1) => {
    const { targetId } = (await main('Target.createTarget', { url: 'about:blank', browserContextId })).result;
    const cmd = await talk(`ws://127.0.0.1:${port}/devtools/page/${targetId}`, m => {
      if (m.method === 'Runtime.exceptionThrown') errs.push(`${name} ${url} ${m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text}`);
      if (m.method === 'Log.entryAdded' && m.params.entry.source === 'security') errs.push(`${name} ${url} ${m.params.entry.text}`);
    });
    for (const d of ['Runtime', 'Page', 'Network', 'Log']) await cmd(d + '.enable');
    await cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: scale, mobile: w < 600 }); await cmd('Page.navigate', { url: base + url });
    const ev = async x => (await cmd('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true })).result?.result?.value;
    const until = async (x, ms = 9000) => { for (const t = Date.now(); Date.now() - t < ms; await zzz(60)) if (await ev(x) === true) return true; return false; };
    const text = (s, frame) => `(${frame ? `document.getElementById('${frame}')?.contentDocument` : 'document'}?.body?.innerText||'').includes(${JSON.stringify(s)})`;
    return {
      cmd, ev, until, sees: (s, ms, frame) => until(text(s, frame), ms), shows: (s, frame) => ev(text(s, frame)),
      tap: async (a, v, frame) => { const q = `(${frame ? `document.getElementById('${frame}').contentDocument` : 'document'}).querySelector('[data-a="${a}"]${v === undefined ? '' : `[data-v="${v}"]`}')`; await until(`!!${q}`); return ev(`${q}.click()`); },
      pick: (a, v) => ev(`{const s=document.querySelector('select[data-a="${a}"]');s.value=${JSON.stringify(v)};s.dispatchEvent(new Event('change',{bubbles:true}))}`),
      type: (sel, v) => ev(`{const s=document.querySelector(${JSON.stringify(sel)});s.focus();s.value=${JSON.stringify(v)};s.dispatchEvent(new Event('change',{bubbles:true}));s.blur()}`),
      shot: async f => fs.writeFileSync(path.join(out, f + '.png'), Buffer.from((await cmd('Page.captureScreenshot')).result.data, 'base64')),
      // Chrome widens innerWidth to fit content that is too wide, so compare with the width we set, and look inside frames too.
      fits: () => ev(`document.documentElement.scrollWidth<=${w}&&[...document.querySelectorAll('iframe')].every(f=>f.contentDocument.documentElement.scrollWidth<=f.clientWidth)`),
      visible: sel => ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return false;const r=e.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth})()`),
      // real mouse events, for the map and for sound, which browsers only allow after a real tap
      drag: async (x, y, dx = 0, dy = 0) => { const go = (type, i = 0) => cmd('Input.dispatchMouseEvent', { type, x: x + dx * i, y: y + dy * i, button: 'left', buttons: 1, clickCount: 1 }); await go('mousePressed'); for (let i = .1; dx && i < 1; i += .1) await go('mouseMoved', i); await go('mouseReleased', 1); },
      press: async sel => { const [x, y] = await ev(`(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`); for (const type of ['mousePressed', 'mouseReleased']) await cmd('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); },
      gps: async (latitude, longitude) => { await main('Browser.grantPermissions', { origin: base, permissions: ['geolocation'], browserContextId }); await cmd('Emulation.setGeolocationOverride', { latitude, longitude, accuracy: 10 }); },
      close: () => main('Target.closeTarget', { targetId }),
    };
  };
}

// ---------- what we try ----------
const soon = async (test, ms = 3000) => { for (const t = Date.now(); Date.now() - t < ms; await zzz(50)) if (test()) return true; return false; };
const PARTS = {
  async demo(open, check) {
    const d = await open('/demo', 1600, 900, 1.5); await d.sees('What is wrong', 9000, 'crew'); const next = async () => { await zzz(350); await d.tap('next'); }; // nobody presses faster; the app ignores accidental double clicks
    await next(); await zzz(500); await next(); check('ranking shown after one tap', await d.sees('Go and alert the hospital', 9000, 'crew')); await zzz(300); await d.shot('demo2');
    const name = () => d.ev(`document.getElementById('crew').contentDocument.querySelector('main h1').textContent`), first = await name();
    await next(); check('hospital alerted', await d.sees('We are ready', 9000, 'hos')); check('family sees destination', await d.sees(first, 9000, 'fam')); check('family page has no diagnosis', !(await d.shows('Heart attack', 'fam'))); await zzz(400); await d.shot('demo3');
    await next(); check('offline: SMS fallback', await d.sees('Send by SMS instead', 9000, 'crew')); await zzz(300); await d.shot('demo4');
    await next(); check('decline triggers diversion', await d.sees('cannot take this patient', 9000, 'crew')); await zzz(500); await d.shot('demo5');
    await next(); check('a new hospital is chosen', await d.until(`document.getElementById('crew').contentDocument.querySelector('main h1').textContent!==${JSON.stringify(first)}`)); console.log(`       ${first} -> ${await name()}`); check('family told of change', await d.sees('The hospital changed', 9000, 'fam'));
    await next(); check('second hospital accepts', await d.sees('ICU bed is held', 9000, 'hos')); check('crew sees the team at work', await d.sees('2 of 4 done', 9000, 'crew')); await d.shot('demo7');
    await next(); check('arrival', await d.sees('Arrived at', 12000, 'crew')); check('closing comparison', await d.sees('Nearest hospital first')); await zzz(400); await d.shot('demo8');
    const [us, near] = await d.ev(`[...document.querySelectorAll('.ending .big')].map(e=>parseInt(e.textContent))`); check(`ending adds up: ${us} min against ${near}`, us > 0 && us < near);
    await d.tap('close', undefined, 'crew'); check('details erased at handover', await d.sees('Patient details are erased', 9000, 'crew') && !(await d.ev(hosted ? `localStorage['tayaar-demo'].includes('55-64')` : `fetch('/api/view?role=ops').then(r=>r.text()).then(t=>t.includes('55-64'))`)));
    await next(); check('the story can be told again', await d.sees('What is wrong', 9000, 'crew') && !(await d.shows('has ended that trip', 'crew'))); await zzz(600);
    await d.ev(`location.href='/dispatch'`); await d.sees('Send to'); check('leaving the demo sets the clock going again', await d.until(`document.querySelector('[data-a=speed][data-v="10"]').classList.contains('on')`));
  },
  async desk(open, check, s) { // control room and two hospital desks
    const c = await open('/dispatch', 1600, 900, 1.5); await c.sees('Send to'); const go = () => c.ev(`document.querySelector('.go').textContent`), dry = await go();
    check('opens on 40 against 24 minutes', await c.until(`[...document.querySelectorAll('.vs .big')].map(x=>parseInt(x.textContent)).join()==='40,24'`, 5000)); await c.shot('dispatch');
    await c.tap('rain', 'red'); check('red alert closes four spots', await c.until(`document.querySelectorAll('.zones .closed').length===4`)); console.log(`       ${dry} -> ${await go()}`); await zzz(300); await c.shot('dispatch-red'); await c.tap('rain', 'dry'); await c.until(`document.querySelectorAll('.zones .closed').length===0`);
    // An update that left the server before our tap got there must not undo the tap. So hold the tap back, let an update in, and look.
    if (s.app) await c.ev(`(async()=>{const f=fetch,{net}=await import('/link.js');window.fetch=(u,o)=>o?.method==='POST'?new Promise(r=>window.letGo=()=>{window.fetch=f;r(f(u,o))}):f(u,o);window.news=()=>net.S})()`);
    await c.tap('send');
    if (s.app) {
      await c.ev(`{window.before=news()}`); await fetch(s.url + '/api/events', { method: 'POST', body: '[]' }); const came = await c.until(`!!window.letGo&&news()!==before`);
      check('an older update does not undo a tap', came && !Object.keys(s.app.view('ops').cases).length && await c.ev(`!!document.querySelector('.card.dark h2')`)); await c.ev(`letGo()`);
    }
    check('trip is on the map and the list', await c.sees('Waiting for an answer')); const id = await c.ev(`(document.body.innerText.match(/T-[A-Z0-9]{5}/)||[])[0]`); check('trip number has five characters', /^T-[2-9A-HJ-NP-Z]{5}$/.test(id));
    const h = await open('/hospital?id=AHI', 1100, 800); check('desk sees the patient', await h.sees(id)); check('no phone on board is not "no signal"', !(await h.shows('no signal'))); await h.shot('desk');
    await h.tap('ask'); check('reasons fit this patient', await h.sees('Cath lab is busy') && !(await h.shows('No neuro team')) && await h.shows('Emergency ward is full')); await h.shot('desk-why'); await h.tap('no', id + ':cath');
    check('control room hears why', await c.sees('Cath lab is busy') && await c.sees('cannot take them')); await zzz(300); await c.shot('dispatch-refused');
    await h.tap('yes', id); check('a mistaken refusal can be undone', await c.sees('Ready') && await h.sees('One ICU bed is held')); await h.ev(`document.querySelector('[data-a=prep][data-i="0"]').click()`); check('checklist is shared', await c.until(`document.querySelectorAll('.ticks li.ok').length===1`));
    await h.tap('ask'); await h.tap('no', id + ':icu'); await c.sees('No ICU bed free'); await c.tap('move'); check('old desk is left alone after a refusal', await h.sees('No ambulance on the way'));
    const to = await c.ev(`document.querySelector('.card.dark h2').textContent`); console.log(`       moved to ${to}`); check('a different hospital', to !== 'Asian Heart Institute');
    const id2 = await c.ev(`new URL(document.querySelector('.links a').href).searchParams.get('id')`), h2 = await open('/hospital?id=' + id2, 390, 844, 2); await h2.sees(id); check('desk fits a phone', await h2.fits()); await h2.shot('desk-phone'); await h2.tap('yes', id); await c.sees('Ready');
    await c.tap('cancel', id); await c.sees('Tap again to cancel'); await c.tap('cancel', id); check('cancelled: the team is told to stand down', await h2.sees('Stand down: ' + id));
    await c.tap('link', 'crew'); check('link box shows a code', await c.until(`!!document.querySelector('#link[open] svg.qr path')`)); await zzz(200); await c.shot('link');
    if (s.app) check('no patient details left', await soon(() => !JSON.stringify(s.app.view('ops')).includes('55-64')));
    // Hosted, the tabs share this browser's storage. Save an older copy over a tap, as a tab that has not seen it yet would.
    if (hosted) { const over = (go, seen) => h2.ev(`(async()=>{const {post,reset,look}=await import('/link.js'),old=localStorage['tayaar-demo'];await ${go};localStorage['tayaar-demo']=old;await new Promise(r=>setTimeout(r,700));const S=await look();return ${seen}})()`); check('a tap survives another tab saving over it', await over(`post({type:'hosp.state',h:'LILA',key:'icu',v:9})`, `S.live.LILA.icu.v===9`)); check('so does a reset', await over('reset()', `S.wiped>0&&S.live.LILA.icu?.v!==9`)); check('nothing comes back after a reset', await h2.ev(`(async()=>{const {post,reset,look}=await import('/link.js');await post({type:'hosp.state',h:'LILA',key:'icu',v:8});await reset();await new Promise(r=>setTimeout(r,1700));return (await look()).live.LILA.icu?.v!==8})()`)); }
  },
  async incident(open, check) {
    const c = await open('/dispatch', 1600, 900, 1.5); await c.tap('mode', 'many'); await c.sees('Send all 20'); const big = () => c.ev(`[...document.querySelectorAll('.vs .big')].map(x=>parseInt(x.textContent))`), [near, us] = await big(); check(`20 casualties: ${us} min against ${near}`, us < near); await zzz(400); await c.shot('incident');
    await c.tap('count', 'red:1'); check('counts can be changed', await c.sees('Send all 21')); await c.tap('sendAll'); check('all on the road', await c.sees('21 patients')); await c.tap('speed', 60); check('hospitals answer', await c.until(`+document.querySelector('.tally b.ok').textContent>0`, 12000)); await zzz(600); await c.shot('incident-road');
    // One hospital fills up, picked from those that have not answered yet. Everyone on the way there without a yes is moved, and nobody else is sent to it.
    await c.tap('speed', 0); await c.ev(`document.querySelector('[data-a=auto]').click()`); const full = await c.ev(`[...document.querySelectorAll('.trip')].find(t=>t.innerText.includes('Waiting for an answer')).querySelector('b').textContent`), hid = await c.ev(`fetch('/city.json').then(r=>r.json()).then(x=>x.hospitals.find(h=>h.name===${JSON.stringify(full)}).id)`);
    const h = await open('/hospital?id=' + hid, 1100, 800); await h.until(`!!document.querySelector('[data-a=ask]')`); const id = await h.ev(`document.querySelector('[data-a=ask]').dataset.v`); await h.tap('ask', id); await h.tap('no', id + ':er'); check('a full ward reaches the control room', await c.sees('Emergency ward is full'));
    const others = `[...document.querySelectorAll('.tip [data-a=move]')].map(b=>b.textContent)`; check('nobody is offered the full hospital', await c.until(`${others}.length>0`) && !(await c.ev(others)).some(x => x.includes(full))); await zzz(300); await c.shot('incident-refused');
    await c.tap('moveAll'); check('refused patients get another hospital', await c.until(`+document.querySelectorAll('.tally b')[2].textContent===0`, 6000)); check('that desk is told', await h.until(`!document.querySelector('[data-key="${id}"]')`));
  },
  async crew(open, check, s) { // one phone, one desk, one family
    const p = await open('/crew', 390, 844, 2); await p.sees('What is wrong'); check('phone: no sideways scroll', await p.fits()); await p.shot('phone1');
    await p.pick('lang', 'hi'); check('Hindi', await p.sees('मरीज़ को क्या हुआ है?')); await p.shot('phone-hindi'); await p.pick('lang', 'mr'); check('Marathi', await p.sees('रुग्णाला काय झाले आहे?')); await p.pick('lang', 'en'); await p.sees('What is wrong');
    await p.tap('cond', 'trauma'); await p.sees('Go and alert'); await zzz(300); check('phone: choice fits', await p.fits()); await p.shot('phone2'); await p.tap('go'); check('on the road', await p.sees('Alert sent'));
    const to = await p.ev(`document.querySelector('main h1').textContent`), id = await p.ev(`document.body.innerText.match(/T-[A-Z0-9]{5}/)[0]`), hid = await p.ev(`fetch('/city.json').then(r=>r.json()).then(c=>c.hospitals.find(h=>h.name===${JSON.stringify(to)}).id)`);
    const h = await open('/hospital?id=' + hid, 1100, 800); await h.sees(id); await p.type('[data-k=hr]', '141'); check('desk sees new vitals', await h.sees('141')); await h.tap('yes', id); check('crew hears yes', await p.sees('team is getting ready')); await p.shot('phone3');
    await p.tap('panel', 'family'); if (!hosted) check('family code on screen', await p.until(`!!document.querySelector('svg.qr')`)); const link = await p.ev(`document.querySelector('.box a[href^="/family"]').getAttribute('href')`), f = await open(link, 390, 844); check('family page', await f.sees(to) && await f.sees('expecting them') && !(await f.shows('trauma'))); await f.shot('family');
    await p.ev(`document.querySelector('[data-a=nowcrit]').click()`); check('patient gets worse: desk sees it', await h.sees('Patient got worse') && await h.shows('No pulse or airway')); if (await p.sees('closest emergency department', 2500)) { await p.shot('phone-worse'); await p.tap('divert'); await p.until(`!document.querySelector('.alert')`); }
    await p.tap('arrive'); check('arrived', await p.sees('Arrived at')); await p.shot('phone-arrived'); if (await p.until(`!!document.querySelector('[data-a=onward]')`, 1500)) { await p.tap('onward'); check('goes on once stable', await p.sees('Alert sent')); await p.tap('arrive'); await p.sees('Arrived at'); }
    await p.tap('close'); check('handover erases', await p.sees('details are erased')); check('family page ends well', await f.sees('They have reached'));
    // a trip sent by the control room, taken by this phone, then cancelled
    const c = await open('/dispatch', 1366, 768); await c.sees('Send to'); await c.tap('send'); check('job reaches the crew', await p.sees('The control room has a trip')); await p.tap('take'); check('crew takes it', await p.until(`!!document.querySelector('[data-a=arrive]')`)); check('control room knows', await c.sees('A crew phone is on board'));
    await p.tap('panel', 'cancel'); await p.tap('close'); check('crew can cancel', await p.sees('What is wrong')); if (s.app) check('nothing personal left on the server', await soon(() => !/55-64|25-34|"hr"/.test(JSON.stringify(s.app.view('ops').cases))));
  },
  async offline(open, check, s) { // a dead zone, a reload in it, and a server that comes back
    const p = await open('/crew', 390, 844, 2); await p.sees('What is wrong'); check('app is stored on the phone', await p.until(`caches.match('/screens/crew.js').then(r=>!!r&&navigator.serviceWorker.controller!==null)`, 12000)); await p.ev('location.reload()'); await zzz(500); await p.sees('What is wrong');
    const at = new URL(s.url).port; if (process.env.URL) await p.tap('off'); else { s.close(); s.close = () => { }; if (s.app) check('says no signal', await p.sees('No signal')); await p.ev('location.reload()'); await zzz(700); check('opens with the server gone', await p.sees('What is wrong')); }
    await p.tap('cond', 'stroke'); check('matches with no signal', await p.sees('Go and alert')); await p.tap('go'); check('leaves with no signal', await p.sees(s.app || process.env.URL ? 'Send by SMS instead' : 'Alert sent')); const id = await p.ev(`document.body.innerText.match(/T-[A-Z0-9]{5}/)[0]`); await p.shot('phone-dead');
    if (process.env.URL) return; await p.ev('location.reload()'); await zzz(700); check('a reload in the dead zone keeps the trip', await p.sees(id) && (!s.app || await p.sees('Waiting to send'))); if (!s.app) return; await p.type('[data-k=hr]', '77');
    const again = createApp(); s.app = again; s.close = () => { again.close(); again.server.closeAllConnections(); }; await listen(again.server, +at); check('catches up when the server is back', await p.until(`!document.body.innerText.includes('No signal')`, 9000)); await zzz(500);
    const c = again.view('ops').cases[id]; check('server has the trip and the late reading', c?.status === 'enroute' && c.vitals.hr === '77'); check('crew still on the road', await p.shows(id));
  },
  async sms(open, check) { // a hospital without the app
    const c = await open('/dispatch', 1366, 768); await c.sees('Send to'); await c.pick('place', 'Govandi'); await c.tap('cond', 'obs'); await zzz(200); const a = await c.ev(`(document.querySelector('.btn.go')||{}).dataset?.v`); await c.tap('send', a); await c.sees('Waiting for an answer');
    const p = await open('/phone?id=' + a, 390, 844, 2); check('text message arrives', await p.sees('Reply 1 READY 2 FULL')); await p.tap('key', '1'); await p.tap('key', 'Send'); check('one key answers', await p.sees('marked READY') && await c.sees('Ready')); await zzz(200); await p.shot('duty-phone'); check('duty phone fits', await p.fits());
  },
  async judge(open, check) { // somebody else answers on their own phone and the guided demo carries on by itself
    const d = await open('/demo', 1366, 768), p = await open('/hospital?id=ZEN', 390, 844, 2), next = async () => { await zzz(350); await d.tap('next'); }; await d.sees('What is wrong', 9000, 'crew');
    for (const [s, f] of [['What is wrong', 'crew'], ['Go and alert', 'crew'], ['We are ready', 'hos'], ['Send by SMS', 'crew'], ['cannot take', 'crew']]) { await next(); await d.sees(s, 9000, f); }
    await next(); check('their phone shows the patient', await p.sees('We are ready')); await zzz(700); await p.shot('judge-phone'); await p.press('[data-a=yes]');
    check('the story moves on by itself', await d.until(`document.querySelector('nav p').textContent.includes('The new hospital says yes')`)); check('everybody sees the bed held', await d.sees('ICU bed is held', 9000, 'hos') && await p.sees('Activate cath lab'));
    await d.tap('auto'); check('Play all finishes the story and stops', await d.until(`!!document.querySelector('.ending')`, 16000) && await d.until(`document.querySelector('[data-a=auto]').textContent==='Play all'`));
  },
  async field(open, check, s) { // a trial on the road: real clock, real position
    if (!s.app) return; const p = await open('/crew', 390, 844, 2); await p.sees('What is wrong'); await p.gps(19.0745, 72.8860); await p.pick('place', 'gps'); check('GPS finds the crew', await p.sees('You are near Kurla'));
    await p.ev(`navigator.wakeLock.request=async()=>{window.awake=1;return{release(){window.awake=0}}}`); await p.tap('cond', 'stemi'); await p.sees('Go and alert'); await p.tap('go'); await p.until(`!!document.querySelector('[data-a=arrive]')`); check('the phone stays awake on the road', await p.until('window.awake===1')); await soon(() => Object.keys(s.app.view('ops').cases).length); const c = () => Object.values(s.app.view('ops').cases)[0], min = () => p.ev(`parseInt(document.querySelector('main .big').textContent)`), from = await min();
    check('no made-up patient, no demo buttons', JSON.stringify(c().vitals) === '{}' && !c().age && !(await p.shows('Cut signal'))); await p.gps(19.0660, 72.8680); check('arrival time follows the phone', await p.until(`parseInt(document.querySelector('main .big').textContent)<${from - 5}`, 6000)); const now = await min();
    check('so does the hospital', await soon(() => Math.abs(c().eta.min - now) < 1.5, 5000)); await p.gps(28.6, 77.2); await zzz(900); check('a wild reading is ignored', Math.abs(await min() - now) <= 1); await p.tap('arrive'); check('and may sleep again at the door', await p.until('window.awake===0'));
  },
  async map(open, check) {
    const d = await open('/dispatch', 1440, 900), pick = () => d.ev(`document.querySelector('.btn.go').textContent`); await d.sees('Send to'); for (let i = 0; i < 6; i++) await d.ev(`document.querySelector('.zoom button:nth-child(2)').click()`); await zzz(200); await d.shot('city');
    await d.drag(420, 450); check('the sea is not a place', await d.sees('No road there')); await d.drag(655, 350); check('a tap on the map is', await d.until(`document.querySelector('select[data-a=place]').selectedOptions[0].textContent==='Point on the map'`)); await zzz(200); await d.shot('picked');
    const was = await pick(); await d.drag(720, 450, 130, 60); await zzz(200); check('dragging moves the map, not the patient', was === await pick());
    const h = await open('/hospital?id=LILA', 1100, 800); check('the alarm asks for a tap', await h.sees('Tap to allow the alarm')); await h.press('[data-a=sound]'); check('that tap turns it on, not off', await h.sees('Alarm on')); await zzz(1100); await h.press('[data-a=sound]'); check('the next one turns it off', await h.sees('Alarm off'));
    const o = await open('/hospital?id=AHI', 1100, 800); await o.sees('Alarm off'); await o.press('[data-a=sound]'); await o.sees('Alarm on'); await o.cmd('Page.reload'); await o.sees('Tap to allow the alarm'); await o.drag(550, 120); check('a tap anywhere allows it too', await o.sees('Alarm on'));
  },
  async evidence(open, check) {
    const e = await open('/evidence', 1100, 1500); check('evidence renders', await e.sees('What if we are wrong') && await e.sees('39.7 min'));
    check('the printed sum is right on a calculator', await e.ev(`(()=>{const r=[...document.querySelectorAll('#sum tr')].slice(1).map(t=>[...t.cells].slice(1).map(c=>parseFloat(c.textContent)));return r.length===4&&r.every(([d,p,c,x])=>(d+p/100*c).toFixed(1)===x.toFixed(1))})()`)); await e.shot('evidence'); await e.tap('run'); check('400 new cases run in the browser', await e.sees('Run another 400', 45000)); console.log('       ' + await e.ev(`document.querySelector('#run [role=status]').textContent`)); await e.ev(`document.getElementById('run').scrollIntoView()`); await e.shot('evidence-live');
  },
  async front(open, check) {
    const lost = await open('/no-such-page', 390, 844); check('a wrong address offers a way back', await lost.sees('There is no page here') && await lost.fits()); await lost.shot('lost');
    const old = await open('/family?t=gone', 390, 844); check('an old family link says so', await old.sees('This link has ended')); await old.shot('family-old');
    const h = await open('/', 1366, 768); check('race ends on 40 against 24', await h.until(`[...document.querySelectorAll('.lanes .row b')].map(b=>parseInt(b.textContent)).join()==='40,24'`, 14000)); await h.shot('home');
    const d = await open('/dispatch', 1366, 640); await d.sees('Send to'); await d.tap('cond', 'trauma'); await zzz(300); check('laptop: main button never cut off', await d.visible('.btn.go')); await d.shot('laptop'); const m = await open('/demo', 1366, 640); await m.sees('What is wrong', 9000, 'crew'); check('laptop: demo fits', await m.visible('[data-a=next]') && await m.fits()); await m.shot('laptop-demo');
  },
  async small(open, check) { // nothing cut off on a small phone
    await Promise.all([['/', '.lanes'], ['/dispatch', '.btn.go'], ['/crew', '.conds'], ['/hospital', '.res'], ['/phone', '.keys'], ['/family', 'h1'], ['/evidence', '#sum table'], ['/demo', 'nav .go']].map(async ([url, need]) => { const t = await open(url, 360, 640); await t.until(`!!document.querySelector('${need}')`, 15000); if (url === '/demo') { await t.sees('What is wrong', 9000, 'crew'); await t.sees('What you have right now', 9000, 'hos'); } check(`${url} fits a small phone`, await t.fits()); await t.shot('small' + url.replace('/', '-')); await t.close(); }));
  },
  async secure(open, check, s) {
    if (!s.app) return; const key = w => s.app.auth.keyFor(w), p = await open('/crew', 390, 844); check('asks for a code', await p.sees('type its 12-letter code')); await p.ev(`document.getElementById('key').value='WRONGWRONG22';document.querySelector('form button').click()`); check('refuses a wrong code', await p.sees('That code is not right'));
    const c = await open('/dispatch#k=' + key('ops'), 1366, 768); check('private link opens the control room', await c.sees('Send to')); check('the key leaves the address bar', await c.until(`!location.hash`)); await c.tap('link', 'crew'); check('link carries a key', await c.until(`document.querySelector('#link .sms').textContent.includes('#k=')`));
  },
};
const names = Object.keys(PARTS).filter(k => !only || only.includes(k)), t0 = Date.now();
async function run(name) {
  const s = await site({ secure: { secret: 'test' }, field: { speed: 1 } }[name]), t = Date.now(), lines = []; let bad = 0;
  try { await PARTS[name](await person(name, s.url), (what, ok) => { lines.push(`${ok ? '  ok ' : 'FAIL '} ${what}`); if (!ok) { fails++; if (++bad > 1) throw new Error('stopped after two failures'); } }, s); } catch (e) { fails++; lines.push(`FAIL  ${name} stopped: ${e.stack}`); }
  s.close(); console.log(`${name} (${((Date.now() - t) / 1000).toFixed(0)} s)\n${lines.join('\n')}`);
}
const LONG = ['demo', 'judge', 'front', 'offline', 'evidence', 'crew', 'incident'], order = [...LONG.filter(k => names.includes(k)), ...names.filter(k => !LONG.includes(k))];
await Promise.all(Array.from({ length: 6 }, async () => { while (order.length) await run(order.shift()); })); // more than six at once swamp one browser
if (errs.length) { fails++; console.log(`FAIL  page errors\n${errs.slice(0, 8).join('\n')}`); } else console.log('  ok  no page errors');
console.log(`${fails ? fails + ' FAILED' : 'All passed'} in ${((Date.now() - t0) / 1000).toFixed(0)} s, ${hosted ? 'hosted' : 'server'} mode. Screenshots in ${out}`);
const gone = new Promise(r => ch.on('exit', r)); ch.kill(); await gone; try { fs.rmSync(prof, { recursive: true, force: true, maxRetries: 5 }); } catch { /* the system clears its temporary folder anyway */ }
process.exit(fails ? 1 : 0);
