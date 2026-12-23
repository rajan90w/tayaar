// Starts the app: finds the server (or runs without one), signs in if needed, then opens one screen.
import { app, $, esc, paint, acts, logo } from './ui.js';
import { net, boot, signIn, linkKey, ours } from './link.js';

// address: [file, tab title, who must be signed in when sign-in is on]
const SCREENS = {
  '/': ['home', 'Tayaar'], '/demo': ['demo', 'Guided demo'], '/evidence': ['evidence', 'Evidence'], '/family': ['family', 'Tayaar'],
  '/dispatch': ['dispatch', 'Control room', () => 'ops'], '/crew': ['crew', 'Ambulance crew', () => 'crew'],
  '/hospital': ['hospital', 'Hospital desk', () => 'hospital:' + ours('desk')], '/phone': ['phone', 'Duty phone', () => 'hospital:' + ours('phone')],
};
const [file, title, role] = SCREENS[location.pathname.replace(/(.)\/$/, '$1')] || SCREENS['/'];
document.title = title === 'Tayaar' ? title : title + ', Tayaar';

async function start() {
  await boot(); const who = role?.(), mine = net.info?.who || [];
  if (net.info?.secure && who && !mine.includes(who) && !mine.includes('ops')) {
    const key = linkKey(), wrong = key ? await signIn(who, key) : null; if (!key || wrong) return askKey(who, wrong);
  }
  if (location.hash) history.replaceState(null, '', location.pathname + location.search); // the key must not stay in the address bar
  await (await import(`./screens/${file}.js`))[file]();
}
function askKey(who, wrong) {
  const draw = msg => paint(app, `<form class="sign" id="sign">${logo}<h1>${esc(title)}</h1><p>Open the private link you were given, or type its 12-letter code.</p><input id="key" name="key" aria-label="Code" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="14"><button class="btn go">Sign in</button><p class="no" role="alert">${esc(msg || '')}</p></form>`);
  draw(wrong); $('key').focus();
  $('sign').onsubmit = async e => { e.preventDefault(); const no = await signIn(who, $('key').value.replace(/\s/g, '')).catch(() => 'No connection'); if (no) draw(no); else location.replace(location.pathname + location.search); };
}
acts.reload = () => location.reload();
start().catch(e => { console.error(e); app.innerHTML = `<div class="sign">${logo}<h1>Could not start</h1><p>Check the connection and try again.</p><button class="btn go" data-a="reload">Try again</button></div>`; });
