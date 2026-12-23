// Small helpers every screen uses: safe HTML, updates in place, formatting, icons.
export const app = document.getElementById('app'), query = new URLSearchParams(location.search);
export const $ = id => document.getElementById(id);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const mins = m => Math.max(0, Math.round(m)), pc = p => Math.round(p * 100) + '%';
export const clockText = h => { const m = Math.round((h % 24) * 60) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
export const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
export const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
// Trip numbers people can say over a radio. 28 million of them, so two crews never share one.
const ABC = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const newId = (letter, taken = {}) => { let id; do id = letter + '-' + [...crypto.getRandomValues(new Uint8Array(5))].map(b => ABC[b % 31]).join(''); while (taken[id]); return id; };

// Patch the page in place, so a refresh never steals a tap, the keyboard focus or the scroll position.
export function morph(a, b) {
  for (let i = 0; i < b.childNodes.length; i++) {
    const n = b.childNodes[i], o = a.childNodes[i];
    if (!o) { a.append(n.cloneNode(true)); continue; }
    if (o.nodeType !== n.nodeType || o.nodeName !== n.nodeName || o.dataset?.key !== n.dataset?.key) { o.replaceWith(n.cloneNode(true)); continue; }
    if (n.nodeType === 3) { if (o.data !== n.data) o.data = n.data; continue; }
    if (o.dataset?.keep !== undefined) continue;
    for (const { name } of [...o.attributes]) if (!n.hasAttribute(name)) o.removeAttribute(name);
    for (const { name, value } of n.attributes) if (o.getAttribute(name) !== value) { o.setAttribute(name, value); if (name === 'value' && o !== document.activeElement) o.value = value; }
    if (o.type === 'checkbox') o.checked = n.hasAttribute('checked');
    morph(o, n);
    if (o.nodeName === 'SELECT' && o !== document.activeElement) { const s = [...o.options].findIndex(x => x.hasAttribute('selected')); if (s >= 0 && o.selectedIndex !== s) o.selectedIndex = s; }
  }
  while (a.childNodes.length > b.childNodes.length) a.lastChild.remove();
}
export const paint = (el, html) => { const t = document.createElement('template'); t.innerHTML = html.replace(/>\s+</g, '><'); morph(el, t.content); };

// Buttons name what they do with data-a; screens fill in acts.name = (value, element) => ...
export const acts = {};
const isField = b => b.type === 'checkbox' || b.type === 'range' || b.tagName === 'SELECT' || (b.tagName === 'INPUT');
app.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && !isField(b)) acts[b.dataset.a]?.(b.dataset.v, b); });
app.addEventListener('change', e => { const b = e.target.closest('[data-a]'); if (b) acts[b.dataset.a]?.(b.type === 'checkbox' ? b.checked : b.value, b); });
app.addEventListener('input', e => { const b = e.target.closest('[data-live]'); if (b) acts[b.dataset.live]?.(b.value, b); });

const ICONS = {
  sound: '<path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
  mute: '<path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M17 9.5l5 5M22 9.5l-5 5"/>',
  signal: '<path d="M4 20v-4M9.3 20v-8M14.6 20V8M20 20V4"/>',
  nosignal: '<path d="M4 20v-4M9.3 20v-8M14.6 20v-3M20 20V4"/><path d="M3 3l18 18"/>',
  pin: '<path d="M12 21.5s7-6.4 7-12A7 7 0 0 0 5 9.5c0 5.6 7 12 7 12z"/><circle cx="12" cy="9.5" r="2.5"/>',
  phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  check: '<path d="M4.5 12.5l5 5 10-11"/>', cross: '<path d="M6 6l12 12M18 6L6 18"/>', plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>',
  fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  wait: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', back: '<path d="M15 5l-7 7 7 7"/>', play: '<path d="M8 5l11 7-11 7z" fill="currentColor"/>', pause: '<path d="M8 5v14M16 5v14"/>',
};
export const icon = (n, s = 22) => `<svg class="ic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;
export const logo = `<a class="logo" href="/" aria-label="Tayaar, home"><img src="/icon.svg" alt="" width="26" height="26">Tayaar</a>`;
// Phones in the room open this over plain http, where browsers take navigator.clipboard away. The old way still works.
export async function copy(text) {
  if (navigator.clipboard) try { await navigator.clipboard.writeText(text); return true; } catch { /* not allowed: try the old way */ }
  const t = document.createElement('textarea'); t.value = text; t.style.cssText = 'position:fixed;opacity:0'; document.body.append(t); t.select(); const ok = document.execCommand('copy'); t.remove(); return ok;
}
// A phone in the cab or a tablet on the desk must not fall asleep: its news and its position would stop. Browsers allow this on https only.
let awake = false, lock = null;
async function hold() {
  try {
    if (!awake || document.visibilityState !== 'visible') { lock?.release(); lock = null; return; }
    const l = await navigator.wakeLock.request('screen'); if (awake) lock = l; else l.release();
  } catch { /* battery saver: the phone decides */ }
}
export const stayAwake = v => { if (v === awake || !navigator.wakeLock) return; awake = v; hold(); };
document.addEventListener('visibilitychange', () => { if (awake) hold(); }); // browsers let go whenever the page is hidden
