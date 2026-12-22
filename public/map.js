// Draws the city from our own road graph. No tile server, so the map also works offline.
export class CityMap {
  constructor(el, g, city, { onPick } = {}) {
    this.el = el; this.g = g; this.city = city; this.o = {};
    this.cv = document.createElement('canvas'); el.append(this.cv); this.x = this.cv.getContext('2d'); this.bg = document.createElement('canvas');
    this.c = city.center; this.z = 1; this.k = Math.cos(city.center[0] * Math.PI / 180);
    new ResizeObserver(() => { this.size(); if (this.fitted) this.fit(this.fitted); this.roads(); this.draw(); }).observe(el); this.size();
    let d = null, moved = 0; const cv = this.cv;
    cv.onpointerdown = e => { d = [e.clientX, e.clientY]; moved = 0; cv.setPointerCapture(e.pointerId); };
    cv.onpointermove = e => { if (!d) return; const s = this.scale(), dx = e.clientX - d[0], dy = e.clientY - d[1]; moved += Math.abs(dx) + Math.abs(dy); this.c = [this.c[0] + dy / s, this.c[1] - dx / s / this.k]; d = [e.clientX, e.clientY]; this.fitted = null; this.roads(); this.draw(); };
    cv.onpointerup = e => { d = null; if (moved < 5 && onPick) { const r = cv.getBoundingClientRect(); onPick(this.inv(e.clientX - r.left, e.clientY - r.top)); } };
    cv.onwheel = e => { e.preventDefault(); this.z = Math.min(14, Math.max(.7, this.z * Math.exp(-e.deltaY / 400))); this.fitted = null; this.roads(); this.draw(); };
  }
  size() { const r = this.el.getBoundingClientRect(), p = devicePixelRatio || 1; this.w = Math.max(1, r.width); this.h = Math.max(1, r.height); for (const c of [this.cv, this.bg]) { c.width = this.w * p; c.height = this.h * p; } this.cv.style.width = this.w + 'px'; this.cv.style.height = this.h + 'px'; this.p = p; }
  scale() { return Math.min(this.w / .30, this.h / .40) * this.z * 1.05; }
  xy(p) { const s = this.scale(); return [this.w / 2 + (p[1] - this.c[1]) * this.k * s, this.h / 2 - (p[0] - this.c[0]) * s]; }
  inv(x, y) { const s = this.scale(); return [this.c[0] - (y - this.h / 2) / s, this.c[1] + (x - this.w / 2) / s / this.k]; }
  fit(pts, pad = 1.45) {
    const a = pts.map(p => p[0]), b = pts.map(p => p[1]), H = Math.max(.02, Math.max(...a) - Math.min(...a)), W = Math.max(.02, Math.max(...b) - Math.min(...b)) * this.k;
    this.c = [(Math.max(...a) + Math.min(...a)) / 2, (Math.max(...b) + Math.min(...b)) / 2]; this.z = 1; this.z = Math.min(this.w / W, this.h / H) / pad / this.scale(); this.fitted = pts; this.roads();
  }
  roads() {
    const x = this.bg.getContext('2d'), g = this.g, W = [2.4, 2.1, 1.5, 1, .6], C = ['#6b6350', '#5d5646', '#4a4539', '#36332b', '#28261f'], zf = Math.min(2.6, Math.max(1, this.z ** .5));
    x.setTransform(this.p, 0, 0, this.p, 0, 0); x.clearRect(0, 0, this.w, this.h); x.lineCap = 'round';
    for (let c = 4; c >= 0; c--) {
      x.beginPath();
      for (const e of g.raw.edges) {
        if (e[3] !== c) continue;
        const a = this.xy([g.lat(e[0]), g.lon(e[0])]), b = this.xy([g.lat(e[1]), g.lon(e[1])]);
        if (Math.max(a[0], b[0]) < 0 || Math.min(a[0], b[0]) > this.w || Math.max(a[1], b[1]) < 0 || Math.min(a[1], b[1]) > this.h) continue;
        x.moveTo(...a); for (let k = 6; k < e.length; k += 2) x.lineTo(...this.xy([e[k] / 1e5, e[k + 1] / 1e5])); x.lineTo(...b);
      }
      x.lineWidth = W[c] * zf; x.strokeStyle = C[c]; x.stroke();
    }
  }
  line(l, col, w, dash = []) { const x = this.x; x.beginPath(); l.forEach((p, i) => { const q = this.xy(p); i ? x.lineTo(...q) : x.moveTo(...q); }); x.setLineDash(dash); x.lineWidth = w; x.strokeStyle = col; x.lineJoin = 'round'; x.stroke(); x.setLineDash([]); }
  set(o) { this.o = { ...this.o, ...o }; this.draw(); }
  draw() {
    const x = this.x, o = this.o; x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, this.cv.width, this.cv.height); x.drawImage(this.bg, 0, 0); x.setTransform(this.p, 0, 0, this.p, 0, 0);
    const s = this.scale();
    for (const z of this.city.floodZones) { const st = o.zones?.[z.id]; if (!st || st === 'open') continue; const [a, b] = this.xy(z.at); x.beginPath(); x.arc(a, b, Math.max(7, z.r / 111320 * s), 0, 7); x.fillStyle = st === 'closed' ? 'rgba(76,150,214,.42)' : 'rgba(76,150,214,.2)'; x.fill(); x.lineWidth = 1.5; x.strokeStyle = '#6db3ea'; x.setLineDash(st === 'closed' ? [] : [3, 3]); x.stroke(); x.setLineDash([]); }
    if (o.ghost) this.line(o.ghost, '#c9c0aa', 2.5, [3, 6]);
    if (o.route) { this.line(o.route, '#0e0d0b', 9); this.line(o.route, '#f6b917', 5); }
    const labels = [];
    for (const h of this.city.hospitals) {
      const [a, b] = this.xy(h.at), m = o.marks?.[h.id] || {}, r = m.big ? 9 : 4.5;
      x.beginPath(); x.arc(a, b, r, 0, 7); x.fillStyle = m.col || '#8d8672'; x.fill(); x.lineWidth = 2; x.strokeStyle = '#0e0d0b'; x.stroke(); if (m.label) labels.push([a, b, m.label, m.col || '#f4efe2']);
    }
    if (o.origin) { const [a, b] = this.xy(o.origin); x.beginPath(); x.arc(a, b, 8, 0, 7); x.fillStyle = '#f4efe2'; x.fill(); x.beginPath(); x.arc(a, b, 3.5, 0, 7); x.fillStyle = '#0e0d0b'; x.fill(); labels.push([a, b, 'Patient', '#f4efe2']); }
    x.font = '600 14px Mukta, sans-serif';
    for (const [a, b, t, c] of labels) { const w = x.measureText(t).width, l = a + w + 26 > this.w ? a - w - 24 : a + 12; x.fillStyle = 'rgba(14,13,11,.88)'; x.beginPath(); x.roundRect(l, b - 11, w + 12, 22, 5); x.fill(); x.fillStyle = c; x.fillText(t, l + 6, b + 5); }
    if (o.amb) { const [a, b] = this.xy(o.amb); x.beginPath(); x.roundRect(a - 13, b - 9, 26, 18, 5); x.fillStyle = '#fff'; x.fill(); x.lineWidth = 2; x.strokeStyle = '#0e0d0b'; x.stroke(); x.fillStyle = '#e0452f'; x.fillRect(a - 2, b - 6, 4, 12); x.fillRect(a - 6, b - 2, 12, 4); }
  }
}
