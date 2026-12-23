// Draws the city from our own data: sea, lakes, roads and names. There is no tile server, so the map
// works in a dead zone, costs nothing and tells no outside company where an ambulance is.
import { icon } from './ui.js';
const SEA = '#0b1a24', LAND = '#13110e', SHORE = '#1f3442';
const ROADS = [['#746951', 2.6], ['#665d49', 2.2], ['#4f493b', 1.6], ['#39352b', 1.1], ['#2b2822', .7]]; // colour and width, widest class first
export const TONE = { good: '#4cc790', maybe: '#d9b65c', bad: '#ff7a63', pick: '#f6b917', near: '#c9c0aa', text: '#f4efe2', ink: '#0e0d0b' };
const FRAME = 80; // ms between frames while an ambulance is moving; more would only drain a phone
const KEYS = [52, 140]; // the corner the zoom buttons cover, in pixels: nothing important may sit under them

export class CityMap {
  // base: sea, islands and place names. onPick(point) is called when the user taps the map.
  constructor(el, g, city, base, { onPick } = {}) {
    Object.assign(this, { el, city, base, o: {}, z: 1, c: city.center, at: city.center, k: Math.cos(city.center[0] * Math.PI / 180), widths: new Map() });
    this.cv = document.createElement('canvas'); this.cv.setAttribute('role', 'img'); this.cv.setAttribute('aria-label', `Map of ${city.name}`); el.append(this.cv);
    this.x = this.cv.getContext('2d'); this.bg = document.createElement('canvas');
    this.shapes(g); this.buttons(); this.gestures(onPick); this.size();
    new ResizeObserver(() => { this.size(); if (this.fitted) this.fit(this.fitted); this.ground(); this.draw(); }).observe(el);
  }

  // ---------- where things are ----------
  // Everything is kept in one flat plane, in degrees from the city centre, and only scaled when drawn.
  plane(lat, lon) { return [(lon - this.at[1]) * this.k, this.at[0] - lat]; }
  scale() { return Math.min(this.w / .30, this.h / .40) * this.z * 1.05; }
  xy(p) { const s = this.scale(), a = this.plane(p[0], p[1]), c = this.plane(this.c[0], this.c[1]); return [this.w / 2 + (a[0] - c[0]) * s, this.h / 2 + (a[1] - c[1]) * s]; }
  inv(x, y) { const s = this.scale(); return [this.c[0] - (y - this.h / 2) / s, this.c[1] + (x - this.w / 2) / s / this.k]; }
  size() {
    const r = this.el.getBoundingClientRect(); this.w = Math.max(1, r.width); this.h = Math.max(1, r.height); this.p = Math.min(3, devicePixelRatio || 1);
    for (const c of [this.cv, this.bg]) { c.width = this.w * this.p; c.height = this.h * this.p; }
    this.cv.style.width = this.w + 'px'; this.cv.style.height = this.h + 'px';
  }
  fit(pts, pad = 1.45) {
    const a = pts.map(p => p[0]), b = pts.map(p => p[1]), top = Math.max(...a), low = Math.min(...a), east = Math.max(...b), west = Math.min(...b), side = this.w < 600 ? KEYS[0] : 0;
    this.z = 1; this.z = Math.min((this.w - side) / (Math.max(.02, east - west) * this.k), this.h / Math.max(.02, top - low)) / pad / this.scale();
    this.c = [(top + low) / 2, (east + west) / 2 + side / 2 / this.scale() / this.k];
    this.fitted = this.last = pts; this.ground(); this.draw();
  }
  zoom(f, [x, y] = [this.w / 2, this.h / 2]) { // whatever is under the finger stays there
    const a = this.inv(x, y); this.z = Math.min(24, Math.max(.6, this.z * f)); const b = this.inv(x, y);
    this.move(a[0] - b[0], a[1] - b[1]);
  }
  move(dLat, dLon) {
    const keep = (v, mid) => Math.min(mid + .35, Math.max(mid - .35, v));
    this.c = [keep(this.c[0] + dLat, this.at[0]), keep(this.c[1] + dLon, this.at[1])]; this.fitted = null;
    this.soon ??= requestAnimationFrame(() => { this.soon = null; this.ground(); this.draw(); });
  }

  // ---------- fingers, mouse and buttons ----------
  gestures(onPick) {
    const cv = this.cv, down = new Map(); let moved = 0;
    const at = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const mid = l => [l.reduce((a, p) => a + p[0], 0) / l.length, l.reduce((a, p) => a + p[1], 0) / l.length], gap = l => l.length > 1 ? Math.hypot(l[0][0] - l[1][0], l[0][1] - l[1][1]) || 1 : 1;
    cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); if (!down.size) moved = 0; down.set(e.pointerId, at(e)); });
    cv.addEventListener('pointermove', e => {
      if (!down.has(e.pointerId)) return;
      const was = [...down.values()]; down.set(e.pointerId, at(e)); const is = [...down.values()], a = mid(was), b = mid(is), s = this.scale();
      moved += Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]) + (is.length > 1 ? 9 : 0); if (moved < 5) return;
      if (is.length > 1) this.zoom(gap(is) / gap(was), b);
      this.move((b[1] - a[1]) / s, (a[0] - b[0]) / s / this.k);
    });
    const up = e => { const tap = down.delete(e.pointerId) && !down.size && moved < 5 && e.type === 'pointerup'; if (tap && onPick) onPick(this.inv(...at(e))); };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', e => { e.preventDefault(); this.zoom(Math.exp(-e.deltaY / 400), at(e)); }, { passive: false });
  }
  buttons() {
    const box = document.createElement('div'); box.className = 'zoom';
    const add = (name, label, f) => { const b = document.createElement('button'); b.type = 'button'; b.innerHTML = icon(name, 20); b.setAttribute('aria-label', label); b.title = label; b.onclick = f; box.append(b); };
    add('plus', 'Zoom in', () => this.zoom(1.5)); add('minus', 'Zoom out', () => this.zoom(1 / 1.5)); add('fit', 'Show the whole trip', () => this.last && this.fit(this.last)); this.el.append(box);
  }

  // ---------- the city itself, redrawn only when the view moves ----------
  shapes(g) {
    const line = (path, pts) => pts.forEach((p, i) => i ? path.lineTo(...p) : path.moveTo(...p));
    const at = (lat, lon) => this.plane(lat / 1e4, lon / 1e4), pairs = r => Array.from({ length: r.length / 2 }, (_, i) => [r[2 * i], r[2 * i + 1]]);
    const area = rings => { const path = new Path2D(); for (const r of rings || []) { line(path, pairs(r).map(p => at(...p))); path.closePath(); } return path; };
    this.land = area(this.base?.land);
    // Our copy of the sea is cut off in a straight line at the edge of the data. The real one goes on, so those edges are
    // pushed far out when it is filled, and left out when the shore is drawn.
    const seas = (this.base?.water || []).map(pairs), all = seas.flat(), end = [0, 1].map(i => [all.reduce((m, p) => Math.min(m, p[i]), 1 / 0), all.reduce((m, p) => Math.max(m, p[i]), -1 / 0)]);
    const cut = (p, q) => [0, 1].some(i => end[i].some(v => p[i] === v && q[i] === v)), out = p => p.map((v, i) => v === end[i][0] ? v - 2e4 : v === end[i][1] ? v + 2e4 : v);
    this.water = new Path2D(); this.shore = new Path2D();
    for (const r of seas) {
      this.shore.moveTo(...at(...r[0])); line(this.water, r.flatMap((p, i) => { const q = r[(i + 1) % r.length], c = cut(p, q); this.shore[c ? 'moveTo' : 'lineTo'](...at(...q)); return (c ? [p, out(p), out(q)] : [p]).map(x => at(...x)); })); this.water.closePath();
    }
    this.roads = ROADS.map(() => new Path2D()); const node = i => this.plane(g.lat(i), g.lon(i));
    for (const e of g.raw.edges) { const pts = [node(e[0])]; for (let k = 6; k < e.length; k += 2) pts.push(this.plane(e[k] / 1e5, e[k + 1] / 1e5)); pts.push(node(e[1])); line(this.roads[e[3]], pts); }
  }
  ground() {
    const x = this.bg.getContext('2d'), s = this.scale(), [cx, cy] = this.plane(this.c[0], this.c[1]), near = Math.min(2.8, Math.max(1, this.z ** .5));
    x.setTransform(this.p, 0, 0, this.p, 0, 0); x.fillStyle = LAND; x.fillRect(0, 0, this.w, this.h);
    x.setTransform(this.p * s, 0, 0, this.p * s, this.p * (this.w / 2 - cx * s), this.p * (this.h / 2 - cy * s));
    x.fillStyle = SEA; x.fill(this.water); x.lineWidth = 1 / s; x.strokeStyle = SHORE; x.stroke(this.shore); x.fillStyle = LAND; x.fill(this.land); x.stroke(this.land);
    x.lineCap = x.lineJoin = 'round';
    for (let c = ROADS.length - 1; c >= 0; c--) { x.strokeStyle = ROADS[c][0]; x.lineWidth = ROADS[c][1] * near / s; x.stroke(this.roads[c]); }
  }

  // ---------- what is happening in it ----------
  // zones {id: open|slow|closed}, route and ghost [points], lines [{line, colour}], origin {at, label},
  // marks {hospital: {col, big, label, ring}}, ambs [{at: point or () => point, label, col, faint}]
  set(o) { this.o = { ...this.o, ...o }; this.draw(); this.run(); }
  run() {
    if (this.running || !this.o.ambs?.some(a => typeof a.at === 'function')) return; this.running = true;
    const step = () => { if (!this.cv.isConnected || !this.o.ambs?.some(a => typeof a.at === 'function')) { this.running = false; return; } this.draw(); setTimeout(() => requestAnimationFrame(step), FRAME); };
    requestAnimationFrame(step);
  }
  stroke(l, col, w, dash = []) {
    const x = this.x; let was; x.beginPath();
    for (const p of l) { // remembers where the line runs, every few pixels, so that words can stay off it
      const q = this.xy(p); if (!was) x.moveTo(...q); else { x.lineTo(...q); const n = Math.min(80, Math.ceil(Math.hypot(q[0] - was[0], q[1] - was[1]) / 9)); for (let i = 1; i <= n; i++) this.road.push([was[0] + (q[0] - was[0]) * i / n, was[1] + (q[1] - was[1]) * i / n]); } was = q;
    }
    x.setLineDash(dash); x.lineWidth = w; x.strokeStyle = col; x.lineJoin = x.lineCap = 'round'; x.stroke(); x.setLineDash([]);
  }
  dot(a, b, r, fill, edge = TONE.ink, w = 2) { const x = this.x; x.beginPath(); x.arc(a, b, r, 0, 7); if (fill) { x.fillStyle = fill; x.fill(); } x.lineWidth = w; x.strokeStyle = edge; x.stroke(); }
  draw() {
    const x = this.x, o = this.o, labels = [], taken = [[this.w - KEYS[0], 0, ...KEYS]]; this.road = [];
    x.setTransform(1, 0, 0, 1, 0, 0); x.drawImage(this.bg, 0, 0); x.setTransform(this.p, 0, 0, this.p, 0, 0);
    for (const z of this.city.floodZones) {
      const st = o.zones?.[z.id]; if (!st || st === 'open') continue;
      const [a, b] = this.xy(z.at); x.setLineDash(st === 'closed' ? [] : [3, 4]); this.dot(a, b, Math.max(7, z.r / 111320 * this.scale()), st === 'closed' ? 'rgba(76,150,214,.45)' : 'rgba(76,150,214,.2)', '#6db3ea', 1.5); x.setLineDash([]);
    }
    if (o.ghost) this.stroke(o.ghost, TONE.near, 2.5, [2, 7]);
    for (const l of o.lines || []) this.stroke(l.line, l.colour, l.width || 2.5);
    if (o.route) { this.stroke(o.route, TONE.ink, 9); this.stroke(o.route, TONE.pick, 5); }
    for (const h of this.city.hospitals) {
      const [a, b] = this.xy(h.at), m = o.marks?.[h.id] || {}, r = m.big ? 9 : 4.5;
      if (m.ring) this.dot(a, b, r - 1, TONE.ink, m.col, 2.2); else this.dot(a, b, r, m.col || '#8d8672');
      taken.push([a - r, b - r, 2 * r, 2 * r]); if (m.label) labels.push({ a, b, text: m.label, col: m.col, r });
    }
    if (o.origin) { const [a, b] = this.xy(o.origin.at); this.dot(a, b, 8, TONE.text); this.dot(a, b, 3, TONE.ink, TONE.ink, 1); labels.push({ a, b, text: o.origin.label, col: TONE.text, r: 8 }); }
    for (const v of o.ambs || []) { const p = typeof v.at === 'function' ? v.at() : v.at, [a, b] = this.xy(p); this.van(a, b, v); if (v.label) labels.push({ a, b, text: v.label, col: v.col || TONE.text, r: 14, moving: true }); }
    for (const l of labels) this.tag(l, taken);
    this.names(taken);
  }
  van(a, b, { faint, col }) { // a small ambulance: white body, stripe, blue light
    const x = this.x; x.globalAlpha = faint ? .55 : 1;
    this.box(a - 13, b - 8, 26, 16, 4); x.fillStyle = '#fff'; x.fill(); x.lineWidth = 2; x.strokeStyle = TONE.ink; x.stroke();
    x.fillStyle = col || '#e0452f'; x.fillRect(a - 12, b + 1, 24, 3.5); x.fillStyle = '#2f7fe0'; x.fillRect(a - 3, b - 6.5, 6, 3.5); x.globalAlpha = 1;
  }
  box(l, t, w, h, r) { const x = this.x; x.beginPath(); x.roundRect ? x.roundRect(l, t, w, h, r) : x.rect(l, t, w, h); }
  wide(font, text) { const k = font + text; if (!this.widths.has(k)) { this.x.font = font; this.widths.set(k, this.x.measureText(text).width); } this.x.font = font; return this.widths.get(k); }
  crosses([l, t, w, h]) { return this.road.some(p => p[0] > l && p[0] < l + w && p[1] > t && p[1] < t + h); }
  // Try right, left, above, below, then the corners; the first spot that is free and on the map wins, best of all one that leaves the route clear.
  tag({ a, b, text, col = TONE.text, r, moving }, taken) {
    const x = this.x, w = this.wide('600 14px Mukta, sans-serif', text) + 12, h = 22, g = r + 4, clash = q => taken.some(t => q[0] < t[0] + t[2] && t[0] < q[0] + w && q[1] < t[1] + t[3] && t[1] < q[1] + h);
    if (a < -20 || b < -20 || a > this.w + 20 || b > this.h + 20) return;
    const spots = [[a + g, b - 11], [a - g - w, b - 11], [a - w / 2, b - g - h], [a - w / 2, b + g], ...[-1, 1].flatMap(y => [[a + r, b - 11 + y * 24], [a - r - w, b - 11 + y * 24]])], inside = q => q[0] > 2 && q[1] > 2 && q[0] + w < this.w - 2 && q[1] + h < this.h - 2;
    const free = spots.filter(q => inside(q) && !clash(q));
    const [l, t] = (!moving && free.find(q => !this.crosses([...q, w, h]))) || free[0] || spots.find(inside) || [Math.min(this.w - w - 2, Math.max(2, a - w / 2)), Math.min(this.h - h - 2, Math.max(2, b + g))];
    taken.push([l, t, w, h]); this.box(l, t, w, h, 5); x.fillStyle = 'rgba(14,13,11,.9)'; x.fill(); x.fillStyle = col; x.fillText(text, l + 6, t + 16);
  }
  names(taken) {
    const x = this.x, far = this.scale() < 3200;
    for (const [text, lat, lon, tier] of this.base?.labels || []) {
      if (tier > 1 && far) continue; const [a, b] = this.xy([lat, lon]); if (a < 0 || b < 0 || a > this.w || b > this.h) continue;
      const w = this.wide(`${tier > 1 ? 400 : 600} ${tier > 1 ? 12 : 13}px Mukta, sans-serif`, text), q = [a - w / 2 - 3, b - 9, w + 6, 18];
      if (this.crosses(q) || taken.some(t => q[0] < t[0] + t[2] && t[0] < q[0] + q[2] && q[1] < t[1] + t[3] && t[1] < q[1] + q[3])) continue;
      taken.push(q); x.lineWidth = 3; x.strokeStyle = LAND; x.strokeText(text, a - w / 2, b + 4); x.fillStyle = '#a39b86'; x.fillText(text, a - w / 2, b + 4);
    }
  }
}
