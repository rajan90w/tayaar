// TAYAAR matching engine. Pure functions, no I/O, no city names: runs unchanged in the
// ambulance browser (offline), on the server, in tests and in the benchmark.
export const TURNAROUND = 15;       // min lost at a door that cannot treat (assumption, tunable)
export const DIVERT_GAIN = 4;       // min a diversion must save before we interrupt a crew
const SPEED = [60, 50, 34, 28, 22]; // km/h free-flow for an ambulance, by road class
const SIREN = 0.75;                 // share of congestion delay a siren does NOT remove
const FLOOD = { open: 1, slow: 2.5, closed: 12 };

// ---------- roads ----------
export function buildGraph(raw) {
  const n = raw.nodes.length / 2, m = raw.edges.length;
  const deg = new Uint32Array(n + 1);
  for (const e of raw.edges) { deg[e[0] + 1]++; if (!e[5]) deg[e[1] + 1]++; }
  for (let i = 0; i < n; i++) deg[i + 1] += deg[i];
  const fill = deg.slice(), to = new Uint32Array(deg[n]), via = new Uint32Array(deg[n]);
  raw.edges.forEach((e, i) => {
    to[fill[e[0]]] = e[1]; via[fill[e[0]]++] = i;
    if (!e[5]) { to[fill[e[1]]] = e[0]; via[fill[e[1]]++] = i; }
  });
  return { n, m, head: deg, to, via, raw, lat: i => raw.nodes[2 * i] / 1e5, lon: i => raw.nodes[2 * i + 1] / 1e5 };
}
export function metres(a, b) {
  const k = Math.cos((a[0] + b[0]) * Math.PI / 360);
  return Math.hypot(a[0] - b[0], (a[1] - b[1]) * k) * 111320;
}
export function snap(g, p) {
  let best = 0, bd = Infinity;
  for (let i = 0; i < g.n; i++) { const d = metres(p, [g.lat(i), g.lon(i)]); if (d < bd) { bd = d; best = i; } }
  return best;
}
export const interp = (prof, h) => { const i = Math.floor(h) % 24, f = h - Math.floor(h); return prof[i] * (1 - f) + prof[(i + 1) % 24] * f; };

// Minutes for every road edge under this hour + these flood zones.
export function edgeCosts(g, city, env) {
  if (!g.meta) {
    const cor = city.corridors.map(c => new RegExp(c.match, 'i'));
    const nameCor = g.raw.names.map(n => cor.findIndex(r => r.test(n)));
    const over = g.raw.names.map(n => /flyover|sea link|coastal|freeway|setu/i.test(n)); // elevated: stays dry
    g.meta = g.raw.edges.map(e => {
      const a = [g.lat(e[0]), g.lon(e[0])], b = [g.lat(e[1]), g.lon(e[1])], mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      return { cor: nameCor[e[4]], zones: over[e[4]] ? [] : city.floodZones.filter(z => metres(mid, z.at) < z.r || metres(a, z.at) < z.r).map(z => z.id) };
    });
  }
  const base = interp(city.traffic, env.hour), cor = city.corridors.map(c => interp(c.traffic, env.hour));
  const wet = env.rain === 'heavy' ? 1.15 : env.rain === 'red' ? 1.3 : 1;
  const out = new Float64Array(g.m);
  for (let i = 0; i < g.m; i++) {
    const e = g.raw.edges[i], mt = g.meta[i];
    const jam = 1 + ((mt.cor >= 0 ? cor[mt.cor] : base) - 1) * SIREN;
    let c = e[2] / 1000 / SPEED[e[3]] * 60 * jam * wet;
    for (const z of mt.zones) c *= FLOOD[env.zones?.[z] || 'open'];
    out[i] = c;
  }
  return out;
}
// One-to-all Dijkstra with a binary heap (about 10 ms for the whole city).
export function travel(g, cost, src) {
  const dist = new Float64Array(g.n).fill(Infinity), prev = new Int32Array(g.n).fill(-1);
  const hk = [0], hv = [src]; dist[src] = 0;
  while (hk.length) {
    const d = hk[0], u = hv[0], lk = hk.pop(), lv = hv.pop();
    if (hk.length) {
      let i = 0; const n = hk.length;
      for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && hk[c + 1] < hk[c]) c++; if (hk[c] >= lk) break; hk[i] = hk[c]; hv[i] = hv[c]; i = c; }
      hk[i] = lk; hv[i] = lv;
    }
    if (d > dist[u]) continue;
    for (let j = g.head[u]; j < g.head[u + 1]; j++) {
      const v = g.to[j], nd = d + cost[g.via[j]];
      if (nd < dist[v]) {
        dist[v] = nd; prev[v] = j;
        let i = hk.length; hk.push(nd); hv.push(v);
        while (i > 0) { const p = (i - 1) >> 1; if (hk[p] <= nd) break; hk[i] = hk[p]; hv[i] = hv[p]; i = p; }
        hk[i] = nd; hv[i] = v;
      }
    }
  }
  return { dist, prev, src };
}
export function pathTo(g, cost, tr, dst) {
  const segs = []; let v = dst;
  while (v !== tr.src && tr.prev[v] >= 0) {
    const j = tr.prev[v], e = g.raw.edges[g.via[j]], rev = e[1] !== v, u = rev ? e[1] : e[0], pts = [];
    for (let k = 6; k < e.length; k += 2) pts.push([e[k] / 1e5, e[k + 1] / 1e5]);
    if (rev) pts.reverse();
    segs.push({ pts, u, v, min: cost[g.via[j]], name: g.raw.names[e[4]] }); v = u;
  }
  segs.reverse();
  const line = [[g.lat(tr.src), g.lon(tr.src)]], at = [0], roads = []; let t = 0;
  for (const s of segs) {
    const p = [...s.pts, [g.lat(s.v), g.lon(s.v)]];
    p.forEach((q, i) => { line.push(q); at.push(t + s.min * (i + 1) / p.length); });
    t += s.min;
    if (s.name) { const l = roads.at(-1); if (l?.name === s.name) l.min += s.min; else roads.push({ name: s.name, min: s.min }); }
  }
  return { line, at, roads: roads.sort((a, b) => b.min - a.min).slice(0, 3).map(r => r.name) };
}
export function along(route, t) { // position after t minutes
  const { line, at } = route; if (t >= at.at(-1)) return line.at(-1);
  let i = 1; while (at[i] < t) i++;
  const f = (t - at[i - 1]) / ((at[i] - at[i - 1]) || 1), a = line[i - 1], b = line[i];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}

// ---------- readiness ----------
// What we believe about one resource. A report fades towards the historical base rate as it ages,
// so a hospital with no feed is an honest "maybe", never a silent yes or no.
export function belief(clin, hosp, live, key, now) {
  const r = clin.resources[key], prior = r.prior[hosp.type], obs = live?.[key];
  if (!obs) return { key, p: prior, fresh: 0, age: null, v: null };
  const age = Math.max(0, now - obs.t), fresh = Math.exp(-age / r.tau);
  return { key, p: prior + ((obs.v > 0 ? 0.97 : 0.02) - prior) * fresh, fresh, age, v: obs.v };
}
export function needsFor(clin, c) {
  const n = [...clin.conditions[c.cond].needs];
  if (c.vent && !n.includes('vent')) n.push('vent');
  return n;
}
export function readiness(clin, hosp, live, needs, now, reply) {
  const parts = needs.map(k => belief(clin, hosp, live, k, now));
  if (reply === 'yes') return { p: 0.97, parts, confirmed: true };
  if (reply === 'no') return { p: 0, parts, declined: true };
  return { p: parts.reduce((a, b) => a * b.p, 1), parts };
}

// ---------- matching ----------
// Score = expected minutes until the patient is in front of a team that can treat them:
//   ETA + P(not ready) x (turnaround + best onward option from that door)
// One unit (minutes), no hand-tuned weights, and the same formula in every city.
export function createMatcher(g, city, clin) {
  const hs = city.hospitals.map(h => ({ ...h, node: snap(g, h.at) }));
  let key = '', cost, cache;
  const prep = env => {
    const k = JSON.stringify([Math.round(env.hour * 4), env.rain, env.zones]);
    if (k !== key) { key = k; cost = edgeCosts(g, city, env); cache = new Map(); }
    return cost;
  };
  const from = node => { if (!cache.has(node)) cache.set(node, travel(g, cost, node)); return cache.get(node); };
  function rank({ origin, node, cond, vent, critical, env, live = {}, replies = {}, now = 0, skip = [] }) {
    prep(env);
    const src = node ?? snap(g, origin), needs = needsFor(clin, { cond, vent }), tr = from(src);
    const out = [], excluded = [];
    for (const h of hs) {
      const missing = needs.filter(k => !h.caps.includes(k)), eta = tr.dist[h.node];
      if (missing.length || skip.includes(h.id)) { excluded.push({ id: h.id, eta, missing }); continue; }
      out.push({ id: h.id, h, eta, ready: readiness(clin, h, live[h.id], needs, now, replies[h.id]) });
    }
    const onward = (a, list) => { // best next door if this one fails
      const d = from(a.h.node).dist; let best = Infinity, id = null;
      for (const b of list) if (b !== a) {
        const s = d[b.h.node] + (1 - b.ready.p) * (TURNAROUND + 20);
        if (s < best) { best = s; id = b.id; }
      }
      return { min: best, id };
    };
    out.forEach(a => a.s0 = a.eta + (1 - a.ready.p) * (TURNAROUND + 20));
    out.sort((a, b) => a.s0 - b.s0);
    const top = out.slice(0, 10);
    for (const a of top) {
      const o = onward(a, top); a.backup = o.id;
      a.expected = a.eta + (1 - a.ready.p) * (TURNAROUND + (isFinite(o.min) ? o.min : 60));
    }
    top.sort((a, b) => a.expected - b.expected);
    const ed = hs.map(h => ({ id: h.id, h, eta: tr.dist[h.node] })).sort((a, b) => a.eta - b.eta);
    const nearest = ed[0], near = nearest && {
      ...nearest, missing: needs.filter(k => !nearest.h.caps.includes(k)),
      ready: readiness(clin, nearest.h, live[nearest.id], needs, now, replies[nearest.id]) };
    if (near) {
      if (near.missing.length) near.ready.p = 0;
      const o = onward(near, top.filter(t => t.id !== near.id));
      near.expected = near.eta + (1 - near.ready.p) * (TURNAROUND + o.min);
    }
    // Safety rule: no airway or no pulse -> closest emergency department, always.
    return { needs, list: top, nearest: near, excluded, stabilise: critical ? nearest : null, src };
  }
  const route = (src, id, env) => { prep(env); const h = hs.find(x => x.id === id), tr = from(src); return { min: tr.dist[h.node], ...pathTo(g, cost, tr, h.node) }; };
  const eta = (src, id, env) => { prep(env); return from(src).dist[hs.find(x => x.id === id).node]; };
  return { rank, route, eta, hospitals: hs };
}
export function shouldDivert(current, best) {
  return !!best && best.id !== current.id && current.expected - best.expected >= DIVERT_GAIN;
}
// Pre-alert as one plain-ASCII SMS (<=160 chars) for when mobile data is gone. No name, no phone, no address.
export function toSMS(clin, c, etaMin) {
  const v = c.vitals || {};
  return `TAYAAR ${c.id} ${clin.conditions[c.cond].sms} ${c.age || '?'}${c.sex || ''} ETA${Math.round(etaMin)}m HR${v.hr ?? '?'} BP${v.bp ?? '?'} SPO2 ${v.spo2 ?? '?'} GCS${v.gcs ?? '?'}${c.vent ? ' VENT' : ''}. Reply 1 READY 2 FULL`.slice(0, 160);
}
