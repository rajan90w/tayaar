// Reruns the published experiment on every core and writes public/bench.json.
// The simulation itself is in public/sim.js, which the evidence page also runs live.
// usage: node tools/bench.js [trials]        CHECK=1 compares with bench.json instead of overwriting it
import fs from 'node:fs'; import os from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { createSim, WORLDS, POLICIES, stat, saving } from '../public/sim.js';
const root = new URL('../public/', import.meta.url), J = p => JSON.parse(fs.readFileSync(new URL(p, root)));

if (!isMainThread) {
  const { from, to, world } = workerData, one = createSim(J('city/mumbai/roads.json'), J('city/mumbai/city.json'), J('clinical.json'), world), rows = [];
  for (let s = from; s < to; s++) rows.push(one(s));
  parentPort.postMessage(rows);
} else {
  const N = +process.argv[2] || 3000, k = Math.max(2, Math.min(6, os.cpus().length - 2)), t0 = Date.now();
  const out = { trials: N, generated: new Date().toISOString().slice(0, 10), note: 'SIMULATED. Real roads and hospital locations; hidden hospital states are generated.', worlds: {} };
  for (const w of Object.keys(WORLDS)) {
    const n = w === 'headline' ? N : Math.round(N / 3), jobs = [];
    for (let i = 0; i < k; i++) jobs.push(new Promise((ok, no) => new Worker(fileURLToPath(import.meta.url), { workerData: { from: Math.floor(n * i / k), to: Math.floor(n * (i + 1) / k), world: w } }).once('message', ok).once('error', no)));
    const rows = (await Promise.all(jobs)).flat();
    out.worlds[w] = { label: WORLDS[w].label, n, policies: Object.fromEntries(POLICIES.map(p => [p, stat(rows, p)])), saved: saving(rows) };
    if (w === 'headline') {
      out.byCondition = {};
      for (const c of new Set(rows.map(r => r.cond))) { const rs = rows.filter(r => r.cond === c); out.byCondition[c] = { n: rs.length, nearest: stat(rs, 'nearest'), tayaar: stat(rs, 'tayaar') }; }
    }
  }
  for (const w in out.worlds) { console.log(w, JSON.stringify(out.worlds[w].saved)); console.table(out.worlds[w].policies); }
  console.log(((Date.now() - t0) / 1000).toFixed(0) + 's');
  if (process.env.CHECK) {
    const old = J('bench.json'), same = JSON.stringify({ ...old, generated: 0 }) === JSON.stringify({ ...out, generated: 0 });
    console.log(same ? 'Identical to the published numbers.' : 'DIFFERENT from the published numbers.'); process.exit(same ? 0 : 1);
  }
  fs.writeFileSync(new URL('bench.json', root), JSON.stringify(out, null, 1));
}
