// QR codes without a library, so linking a phone works on a closed Wi-Fi network.
// Byte mode, error correction level M, versions 1 to 10: up to 213 characters.
const TOTAL = [26, 44, 70, 100, 134, 172, 196, 242, 292, 346], CHECK = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26], BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
const ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const EXP = [], LOG = []; for (let i = 0, v = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = v; LOG[v] = i; v = v << 1 ^ (v > 127 ? 0x11d : 0); }
const mul = (a, b) => a && b ? EXP[LOG[a] + LOG[b]] : 0;

// Reed-Solomon check bytes: they let a camera read the code even when part of it is dirty.
function checkBytes(data, n) {
  let gen = [1]; for (let i = 0; i < n; i++) { const g = [...gen, 0]; gen.forEach((c, j) => { g[j + 1] ^= mul(c, EXP[i]); }); gen = g; }
  const rem = Array(n).fill(0);
  for (const d of data) { const f = d ^ rem.shift(); rem.push(0); for (let i = 0; i < n; i++) rem[i] ^= mul(gen[i + 1], f); }
  return rem;
}
function codewords(bytes, v) {
  const total = TOTAL[v - 1], blocks = BLOCKS[v - 1], ec = CHECK[v - 1], room = total - ec * blocks, bits = [];
  const put = (n, len) => { for (let i = len - 1; i >= 0; i--) bits.push(n >> i & 1); };
  put(4, 4); put(bytes.length, v < 10 ? 8 : 16); for (const b of bytes) put(b, 8);
  put(0, Math.min(4, room * 8 - bits.length)); while (bits.length % 8) bits.push(0);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let i = 0; data.length < room; i++) data.push(i % 2 ? 17 : 236);
  const short = blocks - total % blocks, len = Math.floor(total / blocks) - ec, D = [], E = []; let at = 0;
  for (let i = 0; i < blocks; i++) { const d = data.slice(at, at += len + (i < short ? 0 : 1)); D.push(d); E.push(checkBytes(d, ec)); }
  const out = []; for (let i = 0; i <= len; i++) for (const d of D) if (i < d.length) out.push(d[i]);
  for (let i = 0; i < ec; i++) for (const e of E) out.push(e[i]);
  return out;
}
const MASKS = [(x, y) => (x + y) % 2, (x, y) => y % 2, x => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => x * y % 2 + x * y % 3, (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2];

// Returns rows of true (dark) and false.
export function matrix(text) {
  const bytes = [...new TextEncoder().encode(text)]; let v = 1;
  while (v <= 10 && TOTAL[v - 1] - CHECK[v - 1] * BLOCKS[v - 1] < bytes.length + (v < 10 ? 2 : 3)) v++;
  if (v > 10) throw new Error('Too long for a QR code');
  const n = 17 + 4 * v, m = Array.from({ length: n }, () => Array(n).fill(false)), fixed = m.map(r => r.slice());
  const set = (x, y, on) => { if (x >= 0 && y >= 0 && x < n && y < n) { m[y][x] = !!on; fixed[y][x] = true; } };
  for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const d = Math.max(Math.abs(x), Math.abs(y)); set(cx + x, cy + y, d !== 2 && d !== 4); }
  const A = ALIGN[v - 1], last = A.length - 1;
  A.forEach((cx, i) => A.forEach((cy, j) => { if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return; for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) set(cx + x, cy + y, Math.max(Math.abs(x), Math.abs(y)) !== 1); }));
  const format = mask => {
    let r = mask; for (let i = 0; i < 10; i++) r = r << 1 ^ (r >> 9) * 0x537; const b = (mask << 10 | r) ^ 0x5412, bit = i => b >> i & 1;
    for (let i = 0; i < 6; i++) set(8, i, bit(i)); set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8)); for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i)); for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i)); set(8, n - 8, true);
  };
  format(0);
  if (v > 6) { let r = v; for (let i = 0; i < 12; i++) r = r << 1 ^ (r >> 11) * 0x1f25; const b = v << 12 | r; for (let i = 0; i < 18; i++) { const x = n - 11 + i % 3, y = Math.floor(i / 3); set(x, y, b >> i & 1); set(y, x, b >> i & 1); } }
  const bits = codewords(bytes, v).flatMap(c => [7, 6, 5, 4, 3, 2, 1, 0].map(i => c >> i & 1)); let k = 0;
  for (let right = n - 1; right > 0; right -= 2) { // zigzag from the bottom right, two columns at a time
    if (right === 6) right = 5;
    for (let s = 0; s < n; s++) for (const x of [right, right - 1]) { const y = (right + 1 & 2) === 0 ? n - 1 - s : s; if (!fixed[y][x]) m[y][x] = !!bits[k++]; }
  }
  const flip = i => { for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fixed[y][x] && MASKS[i](x, y) === 0) m[y][x] = !m[y][x]; };
  let best = 0, low = Infinity; for (let i = 0; i < 8; i++) { format(i); flip(i); const p = penalty(m); if (p < low) { low = p; best = i; } flip(i); }
  format(best); flip(best); return m;
}
// The standard's score for how hard a pattern is to scan. The mask with the lowest one is used.
function penalty(m) {
  const n = m.length, col = x => m.map(r => r[x]), lines = [...m, ...m.map((_, x) => col(x))]; let p = 0, dark = 0;
  for (const l of lines) {
    for (let i = 0; i < n;) { let j = i; while (j < n && l[j] === l[i]) j++; if (j - i > 4) p += j - i - 2; i = j; }
    const s = l.map(b => b ? 1 : 0).join(''); for (let i = 0; i + 11 <= n; i++) { const w = s.slice(i, i + 11); if (w === '10111010000' || w === '00001011101') p += 40; }
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { if (m[y][x]) dark++; if (x < n - 1 && y < n - 1 && m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) p += 3; }
  return p + 10 * Math.floor(Math.abs(dark * 20 - n * n * 10) / (n * n));
}
export function qr(text, label = 'QR code') {
  const m = matrix(text), n = m.length, d = m.map((r, y) => r.map((on, x) => on ? `M${x + 4} ${y + 4}h1v1h-1z` : '').join('')).join('');
  return `<svg class="qr" viewBox="0 0 ${n + 8} ${n + 8}" shape-rendering="crispEdges" role="img" aria-label="${label}"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
