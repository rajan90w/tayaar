"""Turn raw Overpass dumps into the backdrop of the map: sea, creeks, lakes and place names.
usage: python3 build_map.py out.json coast.json water.json places.json
Real data: OpenStreetMap contributors (ODbL). Needs nothing beyond Python itself.

coast:  way["natural"="coastline"](S,W,N,E); out geom;
water:  way/relation["natural"="water"](S,W,N,E); out geom;
places: node["place"~"suburb|town|city"]["name"](S,W,N,E); out body;"""
import json, math, sys
S, W, N, E = 18.80, 72.74, 19.38, 73.14           # the box we draw
K = math.cos(math.radians(19.1))
out, coast_f, water_f, places_f = sys.argv[1:5]
load = lambda f: json.load(open(f))['elements']

def metres(a, b): return math.hypot(a[0]-b[0], (a[1]-b[1])*K)*111320
def km2(p): return abs(sum(a[1]*b[0]-b[1]*a[0] for a, b in zip(p, p[1:]+p[:1])))*K/2*111.32**2
def simplify(p, eps):
    if len(p) < 3: return p
    a, b = p[0], p[-1]; dx, dy = (b[1]-a[1])*K, b[0]-a[0]; L = dx*dx+dy*dy; best, bi = 0, 0
    for i in range(1, len(p)-1):
        x, y = (p[i][1]-a[1])*K, p[i][0]-a[0]; t = max(0, min(1, (x*dx+y*dy)/L)) if L else 0
        d = math.hypot(x-t*dx, y-t*dy)*111320
        if d > best: best, bi = d, i
    return simplify(p[:bi+1], eps)[:-1]+simplify(p[bi:], eps) if best > eps else [a, b]
def ring(p, eps):                                   # a closed line has no ends, so cut it at its far point first
    far = max(range(len(p)), key=lambda i: metres(p[0], p[i]))
    return simplify(p[:far+1], eps)[:-1]+simplify(p[far:], eps)

def join(ways):
    """Chain ways end to start. Coastline direction is kept: water is always on the right."""
    ways = [list(w) for w in ways if len(w) > 1]; start = {}
    for w in ways: start.setdefault(w[0], []).append(w)
    used, chains = set(), []
    ends = {w[-1] for w in ways}
    for w in sorted(ways, key=lambda w: w[0] in ends):   # true starts first, loops last
        if id(w) in used: continue
        used.add(id(w)); c = w[:]
        while c[0] != c[-1]:
            nxt = next((x for x in start.get(c[-1], []) if id(x) not in used), None)
            if not nxt: break
            used.add(id(nxt)); c += nxt[1:]
        chains.append(c)
    return chains
def join_any(ways):
    """Rings of a multipolygon: member ways may point either way."""
    ways = [list(w) for w in ways if len(w) > 1]; rings = []
    while ways:
        c = ways.pop()
        while c[0] != c[-1]:
            i = next((i for i, w in enumerate(ways) if c[-1] in (w[0], w[-1])), None)
            if i is None: break
            w = ways.pop(i); c += w[1:] if w[0] == c[-1] else w[-2::-1]
        rings.append(c)
    return rings

inside = lambda p: S <= p[0] <= N and W <= p[1] <= E
def cross(a, b):                                    # where a segment meets the edge of the box
    t0, t1, d = 0, 1, (b[0]-a[0], b[1]-a[1])
    for p, q in ((-d[0], a[0]-S), (d[0], N-a[0]), (-d[1], a[1]-W), (d[1], E-a[1])):
        if p == 0:
            if q < 0: return None
        elif p < 0: t0 = max(t0, q/p)
        else: t1 = min(t1, q/p)
    return None if t0 > t1 else [(a[0]+d[0]*t, a[1]+d[1]*t) for t in (t0, t1)]
def clip(c):
    parts, cur = [], []
    for a, b in zip(c, c[1:]):
        s = cross(a, b)
        if not s: continue
        if not cur: cur = [s[0]]
        cur.append(s[1])
        if not inside(b): parts.append(cur); cur = []
    if cur: parts.append(cur)
    return parts
def edge(p):                                        # position along the box, clockwise from the north-west corner
    w, h = E-W, N-S; d = {p[1]-W: 3, N-p[0]: 0, E-p[1]: 1, p[0]-S: 2}; s = d[min(d)]
    return [p[1]-W, w+N-p[0], w+h+E-p[1], 2*w+h+p[0]-S][s]
corners = sorted((edge(c), c) for c in ((N-1e-9, W), (N, E-1e-9), (S+1e-9, E), (S, W+1e-9)))
total = 2*(E-W+N-S)

islands, lines = [], []
for c in join([[(g['lat'], g['lon']) for g in w['geometry']] for w in load(coast_f)]):
    if c[0] == c[-1] and all(map(inside, c)): islands.append(c)
    else: lines += clip(c)
lines = [l for l in lines if len(l) > 1]
# Walk each shoreline to the edge of the box, follow the edge clockwise to the next shoreline, and so on.
sea, todo = [], lines[:]
while todo:
    first = todo.pop(0); poly, cur = first[:], first
    for _ in range(200):
        at = edge(cur[-1])
        nxt = min(todo+[first], key=lambda l: (edge(l[0])-at) % total)
        gap = (edge(nxt[0])-at) % total
        poly += [c for e, c in sorted(corners, key=lambda x: (x[0]-at) % total) if (e-at) % total < gap]
        if nxt is first: break
        poly += nxt; todo.remove(nxt); cur = nxt
    sea.append(poly)

lakes, holes = [], []
for e in load(water_f):
    if e['tags'].get('natural') != 'water': continue
    if e['type'] == 'way': lakes.append([(g['lat'], g['lon']) for g in e['geometry']])
    else:
        for role, dst in (('outer', lakes), ('inner', holes)):
            dst += join_any([[(g['lat'], g['lon']) for g in m['geometry']] for m in e['members'] if m.get('role') == role and 'geometry' in m])

flat = lambda p: [v for q in p for v in (round(q[0]*1e4), round(q[1]*1e4))]
pack = lambda polys, least, eps: [flat(ring(p, eps)) for p in polys if len(p) > 3 and km2(p) > least]
# Names people in Mumbai steer by. 1 = always shown, 2 = shown once zoomed in.
WANT = {1: 'Thane|Borivali|Andheri|Bandra|Kurla|Dadar|Chembur|Mulund|Ghatkopar|Colaba|Powai|Malad|Worli|Vashi|Byculla',
        2: 'Sion|Mahim|Vikhroli|Santacruz|Juhu|Goregaon|Jogeshwari|Govandi|Parel|Fort|Matunga|Wadala|Vile Parle|Kandivali|Dahisar|Airoli|Nerul|Belapur|Kopar Khairne|Bhandup|Kalina|Mankhurd|Turbhe|Ghansoli|Dharavi|Kopri|Saki Naka|Khar|Mazgaon|Malabar Hill|Kanjur|Vidya Vihar|Kharghar|Mumbra|Versova|Sewri|Lower Parel|Bandra Kurla Complex'}
spots = {}
for e in load(places_f):
    if e['tags']['place'] not in ('suburb', 'town', 'city'): continue
    n = (e['tags'].get('name:en') or e['tags']['name'])
    for side in (' East', ' West'): n = n.removesuffix(side)
    spots.setdefault(n, []).append((e['lat'], e['lon']))
labels = []
for tier, names in WANT.items():
    for n in names.split('|'):
        if n not in spots: print('not found:', n); continue
        p = spots[n]; labels.append([{'Bandra Kurla Complex': 'BKC', 'Vidya Vihar': 'Vidyavihar', 'Kopar Khairne': 'Koparkhairane'}.get(n, n), round(sum(a for a, _ in p)/len(p), 4), round(sum(b for _, b in p)/len(p), 4), tier])
o = {'source': 'OpenStreetMap contributors, ODbL', 'water': pack(sea, 0, 22)+pack(lakes, .12, 18), 'land': pack(islands, .02, 18)+pack(holes, .12, 25), 'labels': labels}
json.dump(o, open(out, 'w'), separators=(',', ':'), ensure_ascii=False)
print(len(sea), 'sea areas,', len(o['water']), 'water,', len(o['land']), 'islands,', len(labels), 'names,', sum(len(p) for k in ('water', 'land') for p in o[k])//2, 'points')
