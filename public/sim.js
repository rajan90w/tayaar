// The experiment: every method faces the same patient in the same hidden city.
// The hidden truth is deliberately DIFFERENT from what the engine assumes (see WORLDS).
// Shared by the command line (tools/bench.js) and the "run it yourself" button on the evidence page.
import * as E from './engine.js';

export const WORLDS = {
  headline: { label: 'Assumptions wrong by design', shift: 0.15, tau: 0.5, surge: true, feeds: 'mixed' },
  calibrated: { label: 'Assumptions correct', shift: 0, tau: 1, surge: false, feeds: 'mixed' },
  nofeeds: { label: 'No hospital shares any data', shift: 0.15, tau: 0.5, surge: true, feeds: 'none' },
};
export const POLICIES = ['nearest', 'directory', 'score', 'tayaar'];

export function rng(s) {
  return () => {
    s |= 0; s = s + 0x6D2B79F5 | 0;
    let t = Math.imul(s ^ s >>> 15, 1 | s);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

export function createSim(roads, city, clin, world = 'headline') {
  const g = E.buildGraph(roads), M = E.createMatcher(g, city, clin), W = WORLDS[world];
  const conds = Object.keys(clin.conditions).filter(k => !clin.conditions[k].extra);
  const pool = []; // where patients can be: any junction in Mumbai proper
  for (let i = 0; i < g.n; i++) if (g.lat(i) < 19.26 && g.lon(i) < 72.99) pool.push(i);

  // One emergency. Returns, per method, [minutes until a team can treat, hospital doors tried].
  return function one(seed) {
    const R = rng(seed * 7919 + 13), cond = conds[Math.floor(R() * conds.length)], src = pool[Math.floor(R() * pool.length)];
    const hour = Math.floor(R() * 24), wet = R(), rain = wet < .6 ? 'dry' : wet < .85 ? 'heavy' : 'red';
    const zones = {};
    if (rain !== 'dry') for (const z of city.floodZones) { const x = R(); zones[z.id] = x < (rain === 'red' ? .5 : .15) ? 'closed' : x < .8 ? 'slow' : 'open'; }
    const env = { hour, rain, zones }, needs = E.needsFor(clin, { cond }), crunch = W.surge && R() < .25 ? .2 : 0;

    // What is really true at each hospital, and what it last reported.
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
    for (const pol of POLICIES) {
      let node = src, t = 0, doors = 0; const replies = {};
      const r = M.rank({ node, cond, env, live, replies, now: t });
      let pick = pol === 'nearest' ? r.nearest.id : pol === 'directory' ? [...r.list].sort((a, b) => a.eta - b.eta)[0]?.id : r.list[0]?.id;
      if (!pick) { row[pol] = [60, 0]; continue; }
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
      if (!can(pick)) {
        // Conservative: after ONE failed door every method, including the baselines, gets a perfect
        // referral to the closest hospital that is truly ready. Only the first choice is being tested.
        const here = M.hospitals.find(h => h.id === pick).node;
        const best = Math.min(...city.hospitals.filter(h => h.id !== pick && needs.every(k => truth[h.id][k] === 1)).map(h => M.eta(here, h.id, env)));
        t += E.TURNAROUND + (isFinite(best) ? best : 60); doors++;
      }
      row[pol] = [t, doors];
    }
    return row;
  };
}

const q = (a, p) => a[Math.min(a.length - 1, Math.floor(p * a.length))], one = x => +x.toFixed(1);
export function stat(rows, p) {
  const t = rows.map(r => r[p][0]).sort((a, b) => a - b);
  return {
    mean: one(t.reduce((a, b) => a + b, 0) / t.length), median: one(q(t, .5)), p90: one(q(t, .9)),
    firstDoor: one(rows.filter(r => r[p][1] === 1).length / rows.length * 100), within60: one(t.filter(x => x <= 60).length / t.length * 100),
  };
}
// Paired saving against the nearest hospital, with its 95% interval.
export function saving(rows) {
  const d = rows.map(r => r.nearest[0] - r.tayaar[0]), m = d.reduce((a, b) => a + b, 0) / d.length;
  const sd = Math.sqrt(d.reduce((a, b) => a + (b - m) ** 2, 0) / d.length);
  return { mean: one(m), ci95: one(1.96 * sd / Math.sqrt(d.length)), slower: one(d.filter(x => x < -1).length / d.length * 100) };
}
