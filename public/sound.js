// Chimes and speech, made on the device. A nurse is not looking at the screen when an alert comes in,
// and a driver must not be. Browsers keep every page silent until it has been tapped once.
export const framed = window.top !== window; // the guided demo shows three screens at once, so its frames start silent
let ctx, allowed = 0, on = framed ? false : localStorage.sound !== 'off'; // allowed: when a tap last let us make sound
export const soundOn = () => on, soundBlocked = () => on && ctx?.state !== 'running';
export function setSound(v) { on = v; if (!framed) localStorage.sound = v ? 'on' : 'off'; if (v) { wake(); chime('good'); } else speechSynthesis?.cancel(); }
// The tap on "Tap to allow the alarm" allows it. That same tap must not switch it off again.
export const flipSound = () => setSound(!on || Date.now() - allowed < 1000);
function wake() {
  if (ctx?.state === 'running') return; allowed = Date.now();
  if (navigator.audioSession) navigator.audioSession.type = 'playback'; // iPhone: ring even with the side switch on silent
  ctx ??= new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state !== 'running') ctx.resume();
}
for (const e of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) addEventListener(e, () => { if (on) wake(); }, true); // a finger only counts when it lifts, a mouse when it presses

const TUNES = { alert: [880, 1175, 880, 1175], good: [660, 990], bad: [520, 390] };
export function chime(kind) {
  if (!on || !ctx) return; if (kind === 'alert') navigator.vibrate?.([250, 120, 250]);
  TUNES[kind].forEach((f, i) => {
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + i * .18; o.type = 'triangle'; o.frequency.value = f;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.28, t + .015); g.gain.exponentialRampToValueAtTime(.001, t + .17); o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + .18);
  });
}
export function speak(text, lang) {
  if (!on || !('speechSynthesis' in window)) return;
  const have = speechSynthesis.getVoices(), pick = l => have.find(v => v.lang.replace('_', '-').startsWith(l)), voice = pick(lang) || (lang.startsWith('mr') && pick('hi')) || null;
  if (have.length && !voice && !lang.startsWith('en')) return; // no such voice on this phone: better silent than garbled
  const u = new SpeechSynthesisUtterance(text); u.lang = voice?.lang || lang; if (voice) u.voice = voice; speechSynthesis.cancel(); speechSynthesis.speak(u);
}
