// Paired Monte-Carlo: every policy faces the same patient in the same hidden city.
// The hidden truth is deliberately DIFFERENT from what the engine assumes (see `worlds`).
// usage: node tools/bench.js [trials]
import fs from 'node:fs'; import os from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import * as E from '../public/engine.js';
const root = new URL('../public/', import.meta.url), J = p => JSON.parse(fs.readFileSync(new URL(p, root)));
const worlds = {
  headline: { label: 'Assumptions wrong by design', shift: 0.15, tau: 0.5, surge: true, feeds: 'mixed' },
  calibrated: { label: 'Assumptions correct', shift: 0, tau: 1, surge: false, feeds: 'mixed' },
  nofeeds: { label: 'No hospital shares any data', shift: 0.15, tau: 0.5, surge: true, feeds: 'none' },
};
const POL = ['nearest', 'directory', 'score', 'tayaar'];
function rng(s) { return () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

function run({ from, to, world }) {
  const g = E.buildGraph(J('city/mumbai/roads.json')), city = J('city/mumbai/city.json'), clin = J('clinical.json');
  const M = E.createMatcher(g, city, clin), W = worlds[world], conds = Object.keys(clin.conditions), rows = [];
  const pool = []; for (let i = 0; i < g.n; i++) if (g.lat(i) < 19.26 && g.lon(i) < 72.99) pool.push(i);
  for (let s = from; s < to; s++) {
    const R = rng(s * 7919 + 13), cond = conds[Math.floor(R() * conds.length)], src = pool[Math.floor(R() * pool.length)];
    const hour = Math.floor(R() * 24), wet = R(), rain = wet < .6 ? 'dry' : wet < .85 ? 'heavy' : 'red';
    const zones = {}; if (rain !== 'dry') for (const z of city.floodZones) { const x = R(); zones[z.id] = x < (rain === 'red' ? .5 : .15) ? 'closed' : x < .8 ? 'slow' : 'open'; }
    const env = { hour, rain, zones }, needs = E.needsFor(clin, { cond }), crunch = W.surge && R() < .25 ? .2 : 0;
    const live = {}, truth = {};
    for (const h of city.hospitals) {
      live[h.id] = {}; truth[h.id] = {};
      for (const k of h.caps) {
        const r = clin.resources[k], base = Math.min(.98, Math.max(.05, r.prior[h.type] + (R() * 2 - 1) * W.shift - crunch));
        const feed = W.feeds === 'none' ? 'none' : h.feed, age = feed === 'live' ? R() * 5 : -Math.log(1 - R()) * 90;
        const v0 = R() < base ? 1 : 0, same = R() < Math.exp(-age / (r.tau * W.tau)), v1 = R() < base ? 1 : 0;
        truth[h.id][k] = same ? v0 : v1;
        if (feed !== 'none') live[h.id][k] = { v: v0, t: -age };
      }
    }
    const can = id => needs.every(k => truth[id][k] === 1), answers = R();
    const row = { cond };
    for (const pol of POL) {
      let node = src, t = 0, doors = 0; const replies = {};
      while (!doors) {
        const r = M.rank({ node, cond, env, live, replies, now: t });
        let pick = pol === 'nearest' && !doors ? r.nearest.id : pol === 'nearest' || pol === 'directory' ? [...r.list].sort((a, b) => a.eta - b.eta)[0]?.id : r.list[0]?.id;
        if (!pick) { t += 60; break; }
        let eta = M.eta(node, pick, env);
        if (pol === 'tayaar' && answers < .7) { // 70% of hospitals answer the pre-alert, 3 min after it is sent
          for (let hop = 0; hop < 3 && eta > 3 && !replies[pick]; hop++) {
            replies[pick] = can(pick) ? 'yes' : 'no';
            if (replies[pick] === 'yes') break;
            const at = E.snap(g, E.along(M.route(node, pick, env), 3)), r2 = M.rank({ node: at, cond, env, live, replies, now: t + 3 });
            t += 3; node = at; pick = r2.list.find(a => !a.ready.declined)?.id ?? pick; eta = M.eta(node, pick, env);
          }
        }
        t += eta; doors++;
        if (can(pick)) break;
        // Conservative: after ONE failed door every policy, including the baselines, gets a perfect
        // referral to the closest hospital that is truly ready. Only the first choice is being tested.
        const here = M.hospitals.find(h => h.id === pick).node;
        const best = Math.min(...city.hospitals.filter(h => h.id !== pick && needs.every(k => truth[h.id][k] === 1)).map(h => M.eta(here, h.id, env)));
        t += E.TURNAROUND + (isFinite(best) ? best : 60); doors++; break;
      }
      row[pol] = [t, doors];
    }
    rows.push(row);
  }
  return rows;
}
if (!isMainThread) parentPort.postMessage(run(workerData));
else {
  const N = +process.argv[2] || 3000, k = Math.max(2, Math.min(6, os.cpus().length - 2)), t0 = Date.now();
  const out = { trials: N, generated: new Date().toISOString().slice(0, 10), note: 'SIMULATED. Real roads and hospital locations; hidden hospital states are generated.', worlds: {} };
  const q = (a, p) => a[Math.min(a.length - 1, Math.floor(p * a.length))];
  for (const w of Object.keys(worlds)) {
    const n = w === 'headline' ? N : Math.round(N / 3), jobs = [];
    for (let i = 0; i < k; i++) jobs.push(new Promise((ok, no) => new Worker(fileURLToPath(import.meta.url), { workerData: { from: Math.floor(n * i / k), to: Math.floor(n * (i + 1) / k), world: w } }).once('message', ok).once('error', no)));
    const rows = (await Promise.all(jobs)).flat(), res = {};
    const stat = (rs, p) => { const t = rs.map(r => r[p][0]).sort((a, b) => a - b); return { mean: +(t.reduce((a, b) => a + b, 0) / t.length).toFixed(1), median: +q(t, .5).toFixed(1), p90: +q(t, .9).toFixed(1), firstDoor: +(rs.filter(r => r[p][1] === 1).length / rs.length * 100).toFixed(1), within60: +(t.filter(x => x <= 60).length / t.length * 100).toFixed(1) }; };
    for (const p of POL) res[p] = stat(rows, p);
    const d = rows.map(r => r.nearest[0] - r.tayaar[0]), m = d.reduce((a, b) => a + b, 0) / d.length, sd = Math.sqrt(d.reduce((a, b) => a + (b - m) ** 2, 0) / d.length);
    out.worlds[w] = { label: worlds[w].label, n, policies: res, saved: { mean: +m.toFixed(1), ci95: +(1.96 * sd / Math.sqrt(d.length)).toFixed(1), slower: +(d.filter(x => x < -1).length / d.length * 100).toFixed(1) } };
    if (w === 'headline') { out.byCondition = {}; for (const c of new Set(rows.map(r => r.cond))) { const rs = rows.filter(r => r.cond === c); out.byCondition[c] = { n: rs.length, nearest: stat(rs, 'nearest'), tayaar: stat(rs, 'tayaar') }; } }
  }
  fs.writeFileSync(new URL('bench.json', root), JSON.stringify(out, null, 1));
  for (const w in out.worlds) { console.log(w, JSON.stringify(out.worlds[w].saved)); console.table(out.worlds[w].policies); }
  console.log(((Date.now() - t0) / 1000).toFixed(0) + 's');
}
