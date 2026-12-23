// Runs simulated emergencies off the main thread, so the evidence page stays smooth while it counts.
import { createSim } from './sim.js';
const J = u => fetch(u).then(r => r.json());
onmessage = async ({ data: { world, from, to } }) => {
  const one = createSim(...await Promise.all(['/roads.json', '/city.json', '/clinical.json'].map(J)), world); let rows = [];
  for (let s = from; s < to; s++) { rows.push(one(s)); if (rows.length === 5) { postMessage(rows); rows = []; } }
  if (rows.length) postMessage(rows); postMessage(null);
};
