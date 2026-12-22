"""Turn raw Overpass road dumps into the compact on-device road graph.
usage: python3 build_city.py out.json dump1.json [dump2.json ...]
Real data: OpenStreetMap contributors (ODbL). Nothing in the output is simulated."""
import json, math, sys
CLASSES = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary']
out, dumps = sys.argv[1], sys.argv[2:]
ways = {}
for f in dumps:
    for e in json.load(open(f))['elements']:
        if e['type'] == 'way': ways[e['id']] = e
def dist(a, b):
    k = math.cos(math.radians((a[0]+b[0])/2))
    return math.hypot(a[0]-b[0], (a[1]-b[1])*k)*111320
pos, use = {}, {}
for w in ways.values():
    for i, (n, g) in enumerate(zip(w['nodes'], w['geometry'])):
        pos[n] = (g['lat'], g['lon'])
        use[n] = use.get(n, 0) + (2 if i in (0, len(w['nodes'])-1) else 1)
def simplify(p, eps=9):
    if len(p) < 3: return p
    a, b = p[0], p[-1]; k = math.cos(math.radians(a[0])); best, bi = 0, 0
    dx, dy = (b[1]-a[1])*k, b[0]-a[0]; L = dx*dx+dy*dy
    for i in range(1, len(p)-1):
        x, y = (p[i][1]-a[1])*k, p[i][0]-a[0]
        t = max(0, min(1, (x*dx+y*dy)/L)) if L else 0
        d = math.hypot(x-t*dx, y-t*dy)*111320
        if d > best: best, bi = d, i
    return simplify(p[:bi+1], eps)[:-1]+simplify(p[bi:], eps) if best > eps else [a, b]
names, nidx, edges = [''], {'': 0}, []
for w in ways.values():
    t = w['tags']; c = t['highway'].replace('_link', '')
    nm = t.get('name:en') or t.get('name') or t.get('ref') or ''
    if nm not in nidx: nidx[nm] = len(names); names.append(nm)
    ow = 1 if t.get('oneway') in ('yes', '1', 'true') or t.get('junction') == 'roundabout' or c == 'motorway' else 0
    nodes = w['nodes'][::-1] if t.get('oneway') == '-1' else w['nodes']
    if t.get('oneway') == '-1': ow = 1
    seg = [nodes[0]]
    for n in nodes[1:]:
        seg.append(n)
        if use[n] > 1 or n == nodes[-1]:
            if len(seg) > 1 and seg[0] != seg[-1]:
                p = [pos[x] for x in seg]
                edges.append((seg[0], n, sum(dist(p[i], p[i+1]) for i in range(len(p)-1)), CLASSES.index(c), nidx[nm], ow, simplify(p)))
            seg = [n]
# largest strongly connected component, so every origin can reach every hospital
fw, bw = {}, {}
for e in edges:
    for a, b in ([(e[0], e[1])] if e[5] else [(e[0], e[1]), (e[1], e[0])]):
        fw.setdefault(a, []).append(b); bw.setdefault(b, []).append(a)
def reach(s, g):
    seen, st = {s}, [s]
    while st:
        for v in g.get(st.pop(), []):
            if v not in seen: seen.add(v); st.append(v)
    return seen
seed = min(pos, key=lambda n: dist(pos[n], (19.0600, 72.8900)) if n in fw and n in bw else 9e9)
keep = reach(seed, fw) & reach(seed, bw)
edges = [e for e in edges if e[0] in keep and e[1] in keep]
ids = {n: i for i, n in enumerate(sorted({x for e in edges for x in e[:2]}))}
q = lambda v: round(v*1e5)
N = [0]*(2*len(ids))
for n, i in ids.items(): N[2*i], N[2*i+1] = q(pos[n][0]), q(pos[n][1])
E = []
for a, b, L, c, nm, ow, g in edges:
    flat = [v for p in g[1:-1] for v in (q(p[0]), q(p[1]))]
    E.append([ids[a], ids[b], round(L), c, nm, ow]+flat)
json.dump({'source': 'OpenStreetMap contributors, ODbL', 'names': names, 'nodes': N, 'edges': E}, open(out, 'w'), separators=(',', ':'), ensure_ascii=False)
print(len(ways), 'ways ->', len(ids), 'nodes', len(E), 'edges', round(sum(e[2] for e in edges)/1000), 'km')
