"""Turns open map data into src/pune.js: the island's coast, its rivers and lakes, and the city.

Not needed to run or change the game. Run it only to rebuild the data:

    pip install shapely pyshp pyarrow
    python3 tools/make-map.py <datameet/maps> <datameet/municipal_spatial_data> <water.parquet>

water.parquet holds the rivers, lakes and reservoirs around Pune from the "base/water" theme of Overture
Maps, which is OpenStreetMap data. Everything is scaled 1:32, so the 194 km wide district becomes an
island 6 km across and the 30 km wide city becomes 1 km.
"""
import glob, json, math, os, random, sys
import pyarrow.parquet as pq
import shapefile
from shapely import force_2d, wkb
from shapely.affinity import affine_transform, rotate, translate
from shapely.geometry import LineString, MultiLineString, Point, Polygon, box, shape
from shapely.ops import linemerge, nearest_points, polygonize, split, substring, unary_union

SCALE, LON, LAT = 32, 74.243, 18.643
KX, KZ = 111320 * math.cos(math.radians(LAT)) / SCALE, 110700 / SCALE
game = lambda g: affine_transform(g, [KX, 0, 0, -KZ, -LON * KX, LAT * KZ])
rnd = random.Random(411001)
parts = lambda g: [g] if hasattr(g, 'exterior') or g.geom_type == 'LineString' else [q for q in getattr(g, 'geoms', []) if not q.is_empty]
polys = lambda g: [q for q in parts(g) if q.geom_type == 'Polygon']
biggest = lambda g: max(polys(g), key=lambda q: q.area)


def chaikin(c, closed=False, n=2):
    c = [tuple(p[:2]) for p in c]
    if closed and c[0] == c[-1]: c = c[:-1]
    for _ in range(n):
        o = [] if closed else [c[0]]
        for i in range(len(c) if closed else len(c) - 1):
            a, b = c[i], c[(i + 1) % len(c)]
            o += [(a[0] * .75 + b[0] * .25, a[1] * .75 + b[1] * .25), (a[0] * .25 + b[0] * .75, a[1] * .25 + b[1] * .75)]
        c = o if closed else o + [c[-1]]
    return c


# --- sources ---------------------------------------------------------------------------------------
maps, municipal, waterfile = sys.argv[1:4]
r = shapefile.Reader(glob.glob(maps + '/Districts/Census_2011/*.shp')[0])
district = next(shape(s.shape.__geo_interface__) for s in r.iterShapeRecords() if s.record['DISTRICT'] == 'Pune')
wards = json.load(open(municipal + '/Pune/pune-electoral-wards_2022.geojson'))
pune = unary_union([shape(f['geometry']).buffer(4e-4) for f in wards['features'] if f['geometry']]).buffer(-4e-4)
# The city, with the small enclaves and slivers of its border rounded off.
city = biggest(biggest(game(force_2d(pune))).buffer(28).buffer(-50).buffer(22)).simplify(7)

coast = biggest(game(force_2d(district))).simplify(5)
lines, lakes = {}, []
for x in pq.read_table(waterfile).to_pylist():
    n = x['names'] or {}
    name = dict(n.get('common') or []).get('en') or n.get('primary') or ''
    g = game(force_2d(wkb.loads(x['geometry'])))
    if x['subtype'] == 'river' and 'Line' in g.geom_type:
        # Another river Mula runs north of the district.
        lines.setdefault(name, []).extend(q for q in parts(g) if q.distance(coast) < 6 and not (name == 'Mula' and q.centroid.y < -100))
    elif x['subtype'] in ('reservoir', 'lake') and 'Polygon' in g.geom_type:
        lakes.append(g)


# --- rivers ----------------------------------------------------------------------------------------
def longest(ls, start=None):
    """The longest way through a set of touching lines, with small gaps (reservoirs, mostly) bridged."""
    nodes, adj = [], {}
    def node(p):
        for i, q in enumerate(nodes):
            if math.dist(p, q) < 2.5: return i
        nodes.append(p); adj[len(nodes) - 1] = []; return len(nodes) - 1
    for l in ls:
        c = [p[:2] for p in l.coords]; a, b = node(c[0]), node(c[-1])
        if a != b: adj[a].append((b, l.length, c)); adj[b].append((a, l.length, c[::-1]))
    comp = {}
    def flood(i, k):
        st = [i]
        while st:
            j = st.pop()
            if j in comp: continue
            comp[j] = k; st += [e[0] for e in adj[j]]
    while True:
        comp.clear()
        for i in adj:
            if i not in comp: flood(i, i)
        best = min(((math.dist(nodes[i], nodes[j]), i, j) for i in adj for j in adj if comp[i] < comp[j]), default=None)
        if not best or best[0] > 330: break
        d, i, j = best; c = [nodes[i], nodes[j]]; adj[i].append((j, d, c)); adj[j].append((i, d, c[::-1]))
    def far(s):
        import heapq
        D, P, h = {s: 0}, {}, [(0, s)]
        while h:
            d, i = heapq.heappop(h)
            if d > D[i]: continue
            for j, w, c in adj[i]:
                if d + w < D.get(j, 1e9): D[j] = d + w; P[j] = (i, c); heapq.heappush(h, (d + w, j))
        e = max(D, key=D.get); return e, P, D[e]
    s = max((far(i)[2], i) for i in adj)[1]
    e, P, _ = far(s); out = []
    while e != s:
        i, c = P[e]; out = c + out; e = i
    return LineString(out)


# name, half width, parts, what it runs into, a point near its source
RIVERS = [
    ('Bhima', 15, ['Bhima', 'Bhima River'], None, (-2300, -1450)),
    ('Ghod', 11, ['Ghod'], None, (-2100, -1700)),
    ('Kukadi', 10, ['Kukadi', 'Kukadi River'], None, (-1700, -2200)),
    ('Mula-Mutha', 14, ['Mula', 'Mula-Mutha'], 'Bhima', (-2600, 200)),
    ('Mutha', 11, ['Mutha'], 'Mula-Mutha', (-2400, 900)),
    ('Pavana', 8, ['Pavana', 'Pavana River'], 'Mula-Mutha', (-2700, -170)),
    ('Indrayani', 9, ['Indrayani'], 'Bhima', (-2600, -400)),
    ('Vel', 7, ['Vel', 'Velu'], 'Bhima', (-1300, -1200)),
    ('Karha', 9, ['Karha River'], None, (-800, 1050)),
    ('Gunjavani', 8, ['Gunjavani', 'Kanand N'], None, (-2300, 1250)),
]
rivers = {}
for name, hw, src, into, source in RIVERS:
    l = longest([g for s in src for g in lines[s]])
    if Point(l.coords[0]).distance(Point(source)) > Point(l.coords[-1]).distance(Point(source)): l = LineString(l.coords[::-1])
    # Stop at the river it joins, or at the sea.
    if into:
        m = rivers[into][1]; p = nearest_points(l, m); near = l.project(p[0])
        for i in range(int(l.length)):
            if l.interpolate(i).distance(m) < 6: near = i; break
        l = substring(l, 0, near)
    else:
        i = l.length * .3
        while i < l.length and coast.exterior.distance(l.interpolate(i)) > 12: i += 4
        q = l.interpolate(i); e = nearest_points(coast.exterior, q)[0]
        l = LineString([*substring(l, 0, i).coords, (e.x, e.y)])
    c = list(l.simplify(9).coords)
    if into: e = nearest_points(m, Point(c[-1]))[0]; c[-1] = (e.x, e.y)
    l = LineString(chaikin(c)).simplify(.7)
    if not into:
        a, b = l.coords[-2], l.coords[-1]; d = math.dist(a, b) or 1  # on out to sea
        l = LineString([*l.coords, (b[0] + (b[0] - a[0]) / d * 160, b[1] + (b[1] - a[1]) / d * 160)])
    rivers[name] = (hw, l, into)
    print(f'{name:12} {l.length:6.0f} m  {len(l.coords)} points')

pools = []
for g in lakes:
    if not g.intersects(coast.buffer(-130)): continue
    g = g.buffer(-3).buffer(9).buffer(-1)
    for q in polys(g):
        if q.area > 6000 and coast.buffer(-60).contains(q.centroid): pools.append(Polygon(chaikin(Polygon(q.exterior).simplify(9).exterior.coords, True, 1)).simplify(1.2))
pools = [q for q in polys(unary_union(pools).intersection(coast.buffer(-90)).buffer(-4).buffer(4)) if q.area > 5000]
print('lakes', len(pools), [round(q.area) for q in pools])

# --- the coast road --------------------------------------------------------------------------------
inner = coast.buffer(60).buffer(-60)
road = biggest(inner.buffer(-270).buffer(90))
road = biggest(road.buffer(-60).buffer(190).buffer(-130)).simplify(20)
print('coast road', round(road.length))

# --- the city --------------------------------------------------------------------------------------
HW = 6.5
mula = rivers['Mula-Mutha'][1]
upper = substring(mula, 0, mula.project(Point(-1240, 290)))  # the border follows the river here; keep to the bank
rim = biggest(biggest(city.difference(upper.buffer(37)).buffer(-26)).buffer(12)).simplify(13)
rim = Polygon(chaikin(rim.exterior.coords, True, 2)).simplify(.8)
# The main roads follow the real ones.
MAIN = [
    ('Nagar Road', [(-740, 130), (-855, 215), (-950, 245), (-1010, 280), (-1090, 287), (-1170, 325), (-1200, 365), (-1225, 398), (-1290, 400)]),
    ('Satara Road', [(-1350, 215), (-1318, 300), (-1296, 350), (-1290, 400), (-1284, 480), (-1288, 560), (-1276, 675), (-1286, 765), (-1300, 920)]),
    ('Baner Road', [(-1290, 400), (-1330, 385), (-1365, 352), (-1430, 315), (-1500, 288), (-1580, 262), (-1720, 268)]),
    ('Western Bypass', [(-1600, 150), (-1545, 330), (-1530, 385), (-1556, 430), (-1520, 474), (-1490, 510), (-1430, 575), (-1392, 622), (-1356, 690), (-1330, 750), (-1296, 830)]),
    ('Karve Road', [(-1535, 455), (-1450, 468), (-1385, 470), (-1335, 438), (-1290, 400)]),
    ('Canal Road', [(-1385, 470), (-1415, 520), (-1430, 575), (-1500, 588), (-1560, 625), (-1625, 650), (-1720, 640)]),
    ('Sinhagad Road', [(-1284, 492), (-1330, 510), (-1368, 548), (-1392, 622), (-1455, 655), (-1510, 700), (-1545, 790)]),
    ('Solapur Road', [(-1284, 492), (-1240, 492), (-1190, 474), (-1100, 472), (-1030, 487), (-950, 502), (-740, 545)]),
    ('Kharadi Road', [(-1010, 280), (-1020, 365), (-1028, 430), (-1030, 487), (-985, 560), (-930, 625), (-850, 760)]),
    ('Katraj Road', [(-1356, 690), (-1276, 675), (-1190, 658), (-1110, 672), (-1010, 648), (-930, 625)]),
    ('Airport Road', [(-1170, 325), (-1200, 245), (-1130, 226), (-1085, 188), (-1035, 168), (-950, 188), (-855, 215)]),
    ('Bibwewadi Road', [(-1240, 492), (-1232, 570), (-1215, 662)]),
    ('Kondhwa Road', [(-1190, 474), (-1172, 560), (-1160, 663), (-1128, 760), (-1100, 860)]),
    ('Manjri Road', [(-855, 215), (-850, 320), (-862, 410), (-905, 510)]),
]
mains = []
for name, c in MAIN:
    l = LineString(chaikin([(x + rnd.uniform(-4, 4), z + rnd.uniform(-4, 4)) if 0 < i < len(c) - 1 else (x, z) for i, (x, z) in enumerate(c)])).intersection(rim)
    l = max(parts(l), key=lambda g: g.length)
    ends = [l.coords[0], l.coords[-1]]
    # Join ends exactly to whatever they were meant to touch.
    for k in (0, 1):
        t = [m for _, m in mains] + [rim.exterior]
        q = min((nearest_points(m, Point(ends[k]))[0] for m in t), key=lambda q: q.distance(Point(ends[k])))
        if q.distance(Point(ends[k])) < 30: ends[k] = (q.x, q.y)
    mains.append((name, LineString([ends[0], *l.coords[1:-1], ends[1]]).simplify(.5)))
streets = [('Fort Road', LineString(rim.exterior.coords), True)] + [(n, l, False) for n, l in mains]

water = unary_union([l.buffer(hw + 5) for hw, l, _ in rivers.values()] + [p.buffer(4) for p in pools])
# Riverside drives keep the back streets from ending at the water.
banks = water.buffer(17).simplify(3).intersection(rim)
drives = []
for q in polys(banks):
    for ring in [q.exterior, *q.interiors]:
        for l in parts(linemerge(parts(ring.difference(rim.exterior.buffer(3)))) if ring.intersects(rim.exterior) else LineString(ring.coords)):
            if l.length > 90:
                c = list(LineString(l.coords).simplify(5).coords)
                for k in (0, -1):
                    e = nearest_points(rim.exterior, Point(c[k]))[0]
                    if e.distance(Point(c[k])) < 25: c[k] = (e.x, e.y)
                drives.append(LineString(chaikin(c, n=1)).simplify(.8))
# Drop the bits of drive that would run right beside a main road.
kept = []
for l in drives:
    near = unary_union([m.buffer(30) for _, m in mains])
    cross = unary_union([m.intersection(water.buffer(40)).buffer(34) for _, m in mains])
    for g in parts(l.difference(near.difference(cross))):
        if g.length > 90: kept.append(g)
net = [l for _, l, _ in streets]
def joined(l, reach):
    c = list(l.coords)
    for k in (0, -1):
        q = min((nearest_points(m, Point(c[k]))[0] for m in net), key=lambda q: q.distance(Point(c[k])))
        d = q.distance(Point(c[k]))
        if d < reach: c[k] = (q.x, q.y)
        else: return None
    return LineString(c)
for i, l in enumerate(kept):
    l = joined(l, 70)
    if l: streets.append((['Riverside', 'Ghat Road', 'Sangam Drive', 'Mill Bank', 'Temple Bank', 'Boat Club Road', 'Old Ferry Road', 'Garden Bank'][i % 8], l, False)); net.append(l)

# Everything between the main roads is split again and again with slightly crooked streets.
def size(x, z):
    d = min(math.hypot(x + 1275, z - 470) / 330, 1.3)
    return 6500 + 6500 * d
back = []
def cut(face, depth=0):
    land = face.difference(water.buffer(12))
    if land.area < size(*face.centroid.coords[0]) * rnd.uniform(1.15, 2.0) or depth > 7: return
    if land.area < face.area * .62: return
    rect = list(face.minimum_rotated_rectangle.exterior.coords)
    a, b, c = rect[0], rect[1], rect[2]
    if math.dist(a, b) < math.dist(b, c): a, b, c = b, c, rect[3]
    L, B = math.dist(a, b), math.dist(b, c); ux, uz = (b[0] - a[0]) / L, (b[1] - a[1]) / L; vx, vz = (c[0] - b[0]) / B, (c[1] - b[1]) / B
    nodes = [Point(p) for p in face.exterior.coords[:-1]]
    best = None
    for _ in range(46):
        t, sk, bend = rnd.uniform(.32, .68), rnd.gauss(0, .16), rnd.uniform(-.09, .09) * B
        m = (a[0] + ux * L * t, a[1] + uz * L * t)
        P = lambda s: (m[0] + vx * B * s + ux * (B * (s - .5) * sk + bend * (1 - (2 * s - 1) ** 2)), m[1] + vz * B * s + uz * (B * (s - .5) * sk + bend * (1 - (2 * s - 1) ** 2)))
        l = LineString([P(-.15 + 1.3 * k / 10) for k in range(11)]).intersection(face)
        if l.geom_type != 'LineString' or l.length < 45: continue
        if l.intersects(water.buffer(15)): continue
        halves = polys(split(face, LineString([P(-.15 + 1.3 * k / 10) for k in range(11)])))
        if len(halves) != 2: continue
        e = [Point(l.coords[0]), Point(l.coords[-1])]
        gap = min(q.distance(p) for p in junctions for q in e) if junctions else 99
        thin = min(h.buffer(-24).area / h.area for h in halves)
        sc = min(gap, 48) / 48 + thin * 2.2 + min(h.area for h in halves) / face.area - l.length / 900
        if gap < 26: sc -= 2
        if best is None or sc > best[0]: best = (sc, l, halves, e)
    if not best or best[0] < .75: return
    _, l, halves, e = best
    junctions.extend(e); back.append(l.simplify(.5))
    for h in halves: cut(h, depth + 1)
faces = [f for f in polygonize(unary_union(net)) if f.area > 900]
junctions = [Point(p) for l in net for p in (l.coords[0], l.coords[-1])] + [q for i, a in enumerate(net) for b in net[i + 1:] for q in getattr(a.intersection(b), 'geoms', [a.intersection(b)]) if q.geom_type == 'Point']
for f in faces: cut(f)
LANES = 'Mill Banyan Temple Potter Copper Market Station Garden Well Lamp Weaver Clock Bakery Tank Orchard Tailor Drum Kite Mango Neem Tamarind Peacock Saddle Anvil Lotus Marigold Jasmine Brass Ink Cotton Spice Sugar Sparrow Parrot Elephant Tiger Monsoon Sunday Tuesday Friday'.split()
rnd.shuffle(LANES)
for i, l in enumerate(sorted(back, key=lambda l: -l.length)): streets.append((f'{LANES[i % len(LANES)]} {["Lane", "Street", "Path"][i // len(LANES)]}', l, False))
print('streets', len(streets), round(sum(l.length for _, l, _ in streets)), 'm')

# Blocks and buildings.
def longer(l, d=1.5):  # past its ends, so that it surely cuts what it runs up to
    c = list(l.coords)
    for k, j in ((0, 1), (-1, -2)):
        t = math.dist(c[k], c[j]) or 1; c[k] = (c[k][0] + (c[k][0] - c[j][0]) / t * d, c[k][1] + (c[k][1] - c[j][1]) / t * d)
    return LineString(c)
lots, houses, faces = [], [], [f for f in polygonize(unary_union([l if loop else longer(l) for _, l, loop in streets])) if f.area > 700]
paving = unary_union([l.buffer(HW) for _, l, _ in streets])
TOWERS = [(-1262, 440, 78, 230), (-960, 330, 62, 150), (-1590, 300, 48, 130), (-1120, 560, 34, 160)]
for f in faces:
    for q in polys(f.buffer(-HW - .1, join_style=2).difference(water.buffer(9)).difference(paving.buffer(.1)).buffer(-3).buffer(3, join_style=2).simplify(.8)):
        if q.area < 260: continue
        q = Polygon(q.exterior); c = q.representative_point()
        green = q.area < 900 or q.distance(water) < 14 and q.area < 5000 or rnd.random() < .07
        lots.append((q, green))
        if green: continue
        ground, placed = q.buffer(-3.5, join_style=2), []
        old = Point(-1300, 505).distance(c) < 120  # the old town: low, narrow and packed
        ring = [e for g in polys(ground) for e in zip(g.exterior.coords, g.exterior.coords[1:])]
        for a, b in sorted(ring, key=lambda e: -math.dist(*e)):
            L = math.dist(a, b)
            if L < 11: continue
            ux, uz = (b[0] - a[0]) / L, (b[1] - a[1]) / L
            nx, nz = -uz, ux
            if not ground.buffer(.5).contains(Point((a[0] + b[0]) / 2 + nx * 3, (a[1] + b[1]) / 2 + nz * 3)): nx, nz = -nx, -nz
            t = rnd.uniform(0, 3)
            while t < L - 9:
                w = rnd.uniform(10, 18) if old else rnd.choice([rnd.uniform(13, 20), rnd.uniform(17, 31)])
                ok = False
                for d in ([rnd.uniform(13, 20), 11] if old else [rnd.uniform(18, 29), 15, 11]):
                    for ww in (w, w * .7):
                        if ww < 9.5: continue
                        back_ = rnd.uniform(0, 1.6); P = lambda s, o: (a[0] + ux * s + nx * o, a[1] + uz * s + nz * o)
                        rect = Polygon([P(t, back_), P(t + ww, back_), P(t + ww, back_ + d), P(t, back_ + d)])
                        if ground.buffer(.4).contains(rect) and all(rect.distance(o) > .7 for o in placed): ok = True; break
                    if ok: break
                if not ok: t += 4; continue
                placed.append(rect); t += ww + rnd.choice([.9, .9, 1.4, rnd.uniform(2, 9)])
                x, z = rect.centroid.coords[0]
                h = max(p * math.exp(-((x - px) ** 2 + (z - pz) ** 2) / (2 * (s * .62) ** 2)) for px, pz, p, s in TOWERS) * rnd.choice([.45, .7, 1, 1.12])
                h = rnd.uniform(7, 13) if old else max(h, rnd.choice([7, 8.5, 10, 13, 17, 21]) * rnd.uniform(.9, 1.15))
                houses.append((x, z, ww, d, -math.atan2(uz, ux), h, 1 if old and rnd.random() < .6 else rnd.randrange(5)))
        # A few more in the middle of the big blocks.
        x0, z0, x1, z1 = ground.bounds if not ground.is_empty else (0, 0, 0, 0)
        yard = ground.buffer(-24) if not old else ground.buffer(-8)
        for _ in range(int(yard.area / 260)):
            x, z = rnd.uniform(x0, x1), rnd.uniform(z0, z1); a, w, d = -math.atan2(ring[0][1][1] - ring[0][0][1], ring[0][1][0] - ring[0][0][0]) + rnd.gauss(0, .12), rnd.uniform(12, 25), rnd.uniform(11, 19)
            rect = translate(rotate(box(-w / 2, -d / 2, w / 2, d / 2), -a, origin=(0, 0), use_radians=True), x, z)
            if yard.contains(Point(x, z)) and ground.contains(rect) and all(rect.distance(o) > 4 for o in placed):
                placed.append(rect); houses.append((x, z, w, d, a, rnd.uniform(6, 15), rnd.randrange(5)))
print('lots', len(lots), 'green', sum(g for _, g in lots), 'buildings', len(houses))

# --- write -----------------------------------------------------------------------------------------
R = lambda c, n=1: '[' + ','.join('%g' % round(v, n) for p in c for v in p[:2]) + ']'
out = ['// Generated by tools/make-map.py. Flat lists of x, z in metres, at 1:32.',
       '// Island outline: Pune district, DataMeet India community (CC BY 2.5 IN). City outline: Pune wards 2022, DataMeet / SeerMaps (MIT).',
       '// Rivers and lakes: (c) OpenStreetMap contributors, by way of Overture Maps (ODbL). This file is available under the ODbL.',
       'export const COAST = %s;' % R(coast.exterior.coords[:-1], 0), 'export const COAST_ROAD = %s;' % R(road.exterior.coords[:-1], 0), 'export const CITY = %s;' % R(rim.exterior.coords[:-1]),
       'export const RIVERS = [', *['  { name: %s, hw: %d, into: %s, pts: %s },' % (json.dumps(n), hw, json.dumps(into), R(l.coords)) for n, (hw, l, into) in rivers.items()], '];',
       'export const LAKES = [', *['  %s,' % R(q.exterior.coords[:-1]) for q in pools], '];',
       'export const STREETS = [', *['  [%s, %d, %s],' % (json.dumps(n), loop, R(l.coords[:-1] if loop else l.coords)) for n, l, loop in streets], '];',
       '// Blocks: [is it a park, outline].', 'export const LOTS = [', *['  [%d, %s],' % (g, R(q.exterior.coords[:-1])) for q, g in lots], '];',
       '// Buildings: x, z, width, depth, turn, height, style.', 'export const BUILDINGS = [%s];' % ','.join('%d,%d,%.1f,%.1f,%.2f,%d,%d' % h for h in houses), '']
open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'pune.js'), 'w').write('\n'.join(out))
