// Golf GPS accuracy tests: run with `node --test golf-gps-src/test/gps.test.js` (Node 22, no dependencies, offline).
// The app's script runs unchanged (see harness.js). Every expected number below is worked by hand from
// haversine with R = 6371000 m: 0.001° of latitude = 6371000 × π/180 × 0.001 = 111.1949 m = 121.60 yd.
// Courses, names and coordinates are synthetic.
'use strict';
process.env.TZ = 'America/Denver';
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, earthDistance } = require('./harness');

// ---- synthetic course data in Overpass's "out geom" shape -------------------------------------------------
const BASE = { lat: 40.0, lng: -105.0 };
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 5, 4, 4, 4, 3, 4, 5]; // 36 + 36 = 72
let nextId = 1;
const way = (tags, pts) => ({ type: 'way', id: nextId++, tags, geometry: pts.map(([lat, lon]) => ({ lat, lon })) });
/** A diamond green around c (N, E, S, W corners d degrees out). OSM areas are closed: the first node repeats. */
const diamond = (c, d = 0.0001, closed = false) => {
  const pts = [[c[0] + d, c[1]], [c[0], c[1] + d], [c[0] - d, c[1]], [c[0], c[1] - d]];
  return closed ? [...pts, pts[0]] : pts;
};
/** Hole h runs west to east on its own row of latitude; its line ends at the green's centre. */
const greenOf = h => [BASE.lat + h * 0.002, BASE.lng + 0.004];
function course18({ pars = PARS, closed = false } = {}) {
  const elements = [];
  for (let h = 1; h <= 18; h++) {
    const g = greenOf(h), tee = [g[0], BASE.lng];
    const tags = { golf: 'hole', ref: String(h) };
    if (pars[h - 1] != null) tags.par = String(pars[h - 1]);
    elements.push(way(tags, [tee, [g[0], BASE.lng + 0.002], g]));
    elements.push(way({ golf: 'green' }, diamond(g, 0.0001, closed)));
  }
  return { elements };
}
const holesRoute = data => ({ match: (u, b) => b.includes('"golf"="hole"'), reply: () => data });
async function bootWith(data, opts = {}) {
  const a = boot({ routes: [holesRoute(data), ...(opts.routes || [])], storage: opts.storage || {} });
  await a.settle();
  return a;
}
const south = (c, deg) => [c[0] - deg, c[1]];

// ---- the distance math ---------------------------------------------------------------------------------------

test('haversine (Leaflet CRS.Earth) matches hand-worked metres', () => {
  assert.equal(earthDistance([40, -105], [40.001, -105]).toFixed(4), '111.1949', '0.001° of latitude');
  assert.equal(earthDistance([0, 0], [0, 1]).toFixed(1), '111194.9', '1° of longitude on the equator');
  // 1° of longitude at 60° N is half that, to within the curvature of the great circle
  assert.ok(Math.abs(earthDistance([60, 0], [60, 1]) - 55596.9) < 5);
  assert.equal(earthDistance([40, -105], [40, -105]), 0);
});

test('front / center / back yards to a green, hand-worked', async () => {
  // green 1: diamond ±0.0001° around its centre; player 0.001° due south of the centre
  const a = await bootWith(course18());
  const g = greenOf(1);
  a.gps(...south(g, 0.001));
  // front = south corner, 0.0009° = 100.0754 m = 109.44 yd → 109
  // centre = 0.001° = 111.1949 m = 121.60 yd → 122
  // back = north corner, 0.0011° = 122.3144 m = 133.77 yd → 134 (east/west corners are 111.52 m = 122 yd)
  assert.deepEqual(a.fcb(), ['109', '122', '134']);
  assert.equal(a.$('hn').textContent, 'Hole 1');
  assert.equal(String(a.$('par').textContent), '4');
});

test('yards are rounded to the nearest whole yard (1 m = 1.09361 yd)', async () => {
  const a = await bootWith(course18());
  const g = greenOf(1);
  a.gps(...south(g, 0.0005)); // 55.5975 m = 60.80 yd
  assert.equal(a.fcb()[1], '61');
  a.gps(...south(g, 0.00041)); // 45.5899 m = 49.86 yd
  assert.equal(a.fcb()[1], '50');
  a.gps(...south(g, 0.0004)); // 44.4780 m = 48.64 yd
  assert.equal(a.fcb()[1], '49');
});

test('a tap on the map shows you → there and there → green', async () => {
  const a = await bootWith(course18());
  const g = greenOf(1);
  a.tap(...south(g, 0.0005));
  assert.equal(a.$('tap').textContent, 'Here · here → green 61 yd', 'before a GPS fix');
  a.gps(...south(g, 0.001));
  a.tap(...south(g, 0.0005));
  assert.equal(a.$('tap').textContent, 'You → here 61 yd · here → green 61 yd');
  assert.equal(a.$('tap').style.display, 'block');
});

test('a hole that ends more than 60 m from any green uses its end point, with no front/back', async () => {
  const end = [BASE.lat + 0.002, BASE.lng + 0.004];
  const data = { elements: [
    way({ golf: 'hole', ref: '1', par: '4' }, [[end[0], BASE.lng], end]),
    way({ golf: 'green' }, diamond([end[0] + 0.0007, end[1]])), // 77.8 m north: too far to be this hole's green
  ] };
  const a = await bootWith(data);
  a.gps(...south(end, 0.001));
  assert.deepEqual(a.fcb(), ['–', '122', '–']);
  assert.equal(a.app.greenFor(1).poly, null);
});

test('the green nearest the end of the hole wins', async () => {
  const end = [BASE.lat + 0.002, BASE.lng + 0.004];
  const data = { elements: [
    way({ golf: 'hole', ref: '1', par: '4' }, [[end[0], BASE.lng], end]),
    way({ golf: 'green' }, diamond([end[0] - 0.0003, end[1]])), // 33 m south of the end
    way({ golf: 'green' }, diamond([end[0] + 0.0001, end[1]])), // 11 m north: this one
  ] };
  const a = await bootWith(data);
  a.gps(...south(end, 0.001));
  // centre 0.0011° = 133.77 → 134; front 0.001° → 122; back 0.0012° = 133.4339 m = 145.93 → 146
  assert.deepEqual(a.fcb(), ['122', '134', '146']);
});

test('Move pin: the tapped spot becomes the centre, is saved, and survives a restart', async () => {
  const a = await bootWith(course18());
  const g = greenOf(1);
  a.gps(...south(g, 0.001));
  a.click('setpin');
  assert.equal(a.$('setpin').textContent, 'Tap the green…');
  a.tap(g[0] + 0.0005, g[1]); // 0.0015° from the player = 166.7924 m = 182.41 yd
  assert.equal(a.$('setpin').textContent, 'Move pin');
  assert.deepEqual(a.fcb(), ['–', '182', '–']);
  assert.deepEqual(a.storage('g-pins'), { 1: [g[0] + 0.0005, g[1]] });
  const b = await bootWith(course18(), { storage: { 'g-pins': a.storage('g-pins') } });
  b.gps(...south(g, 0.001));
  assert.deepEqual(b.fcb(), ['–', '182', '–']);
});

test('green centre ignores the repeated closing node of an OSM area', async () => {
  // Bug fixed in round 3: OSM areas repeat their first node, so the vertex average leaned toward it: on this
  // 4-corner green the centre moved 0.00002° north and read 124 yd instead of 122.
  const a = await bootWith(course18({ closed: true }));
  a.gps(...south(greenOf(1), 0.001));
  assert.deepEqual(a.fcb(), ['109', '122', '134']);
  // closed and open outlines of the same green give the same centre on every hole, and keep all 5 drawn nodes
  const b = await bootWith(course18());
  for (let h = 1; h <= 18; h++) {
    const gc = a.app.greenFor(h), go = b.app.greenFor(h);
    assert.ok(earthDistance(gc.c, go.c) < 1e-6, `hole ${h}: closed vs open centre`);
    assert.ok(earthDistance(gc.c, greenOf(h)) < 0.01, `hole ${h}: centre on the green's middle`);
    assert.equal(gc.poly.length, 5, `hole ${h}: closed outline drawn as given`);
  }
});

test('green centre: only an exact repeat of the first node is dropped', async () => {
  const g = greenOf(1), d = 0.0001;
  const N = [g[0] + d, g[1]], E = [g[0], g[1] + d], S = [g[0] - d, g[1]], W = [g[0], g[1] - d];
  const hole = way({ golf: 'hole', ref: '1', par: '4' }, [[g[0], BASE.lng], g]);
  const centreOf = async pts => (await bootWith({ elements: [hole, way({ golf: 'green' }, pts)] })).app.greenFor(1).c;
  // an extra node that is NOT the first one repeated still counts: N, E, S, W, N' (N' 0.00005° east of N)
  // → mean lat = g + (d + 0 − d + 0 + d)/5 = g + 0.00002, mean lng = g + (0 + d + 0 − d + 0.00005)/5 = g + 0.00001
  const c1 = await centreOf([N, E, S, W, [N[0], N[1] + 0.00005]]);
  assert.ok(Math.abs(c1.lat - (g[0] + 0.00002)) < 1e-9 && Math.abs(c1.lng - (g[1] + 0.00001)) < 1e-9, JSON.stringify(c1));
  // the outline closed on a different starting node gives the same centre as the open one
  const c2 = await centreOf([E, S, W, N, E]);
  assert.ok(Math.abs(c2.lat - g[0]) < 1e-9 && Math.abs(c2.lng - g[1]) < 1e-9, JSON.stringify(c2));
  // a lopsided closed green (a 2:1 kite): mean of the 4 distinct corners, not 5
  // corners lat offsets +2d, 0, −d, 0 → mean (+2d − d)/4 = +d/4 = 0.000025
  const c3 = await centreOf([[g[0] + 2 * d, g[1]], E, S, W, [g[0] + 2 * d, g[1]]]);
  assert.ok(Math.abs(c3.lat - (g[0] + d / 4)) < 1e-9 && Math.abs(c3.lng - g[1]) < 1e-9, JSON.stringify(c3));
});

// ---- hole data -----------------------------------------------------------------------------------------------

test('18-hole data: every hole has a green, par 3–5, par 72', async () => {
  const a = await bootWith(course18());
  const holes = a.app.holes;
  assert.deepEqual(Object.keys(holes).map(Number).sort((x, y) => x - y), Array.from({ length: 18 }, (_, i) => i + 1));
  let total = 0;
  for (let h = 1; h <= 18; h++) {
    assert.ok(holes[h].par >= 3 && holes[h].par <= 5, `hole ${h} par ${holes[h].par}`);
    total += holes[h].par;
    const g = a.app.greenFor(h);
    assert.ok(g && g.poly && g.poly.length >= 3, `hole ${h} has green coordinates`);
    const end = holes[h].pts[holes[h].pts.length - 1];
    assert.ok(earthDistance(end, g.c) < 60, `hole ${h}: its own green`);
    assert.ok(earthDistance(g.c, greenOf(h)) < 0.01, `hole ${h}: green centre`);
  }
  assert.equal(total, 72);
  assert.equal(a.app.greens.length, 18);
  assert.equal(a.log.polygons.length, 18, 'every green drawn');
  assert.match(a.$('tbl').innerHTML, /<th>Par<\/th><td class="cur">4<\/td><td class="">4<\/td><td class="">3<\/td>/);
});

test('OSM parsing: refs outside 1–18, duplicates, missing par and missing geometry', async () => {
  const g = greenOf(1);
  const data = { elements: [
    way({ golf: 'hole', ref: '1', par: '4' }, [[g[0], BASE.lng], g]),
    way({ golf: 'hole', ref: '1', par: '5' }, [[g[0], BASE.lng], g]), // a second "hole 1" (another loop): first wins
    way({ golf: 'hole', ref: '0', par: '4' }, [[g[0], BASE.lng], g]),
    way({ golf: 'hole', ref: '19', par: '4' }, [[g[0], BASE.lng], g]),
    way({ golf: 'hole', ref: 'A', par: '4' }, [[g[0], BASE.lng], g]),
    way({ golf: 'hole', ref: '2' }, [[g[0], BASE.lng], [g[0], g[1] + 0.003]]),
    { type: 'way', id: 99, tags: { golf: 'green' } }, // no geometry: skipped
    way({ golf: 'green' }, diamond(g)),
  ] };
  const a = await bootWith(data);
  assert.deepEqual(Object.keys(a.app.holes), ['1', '2']);
  assert.equal(a.app.holes[1].par, 4);
  assert.equal(a.app.holes[2].par, null);
  assert.equal(a.app.greens.length, 1);
  a.click('next');
  assert.equal(a.$('par').textContent, '?', 'unknown par');
});

test('built-in City Park data: centre inside its box, box padded 0.002° for the map query', async () => {
  const a = boot();
  const { COURSE, CITY } = a.app;
  const [s, w, n, e] = COURSE.bbox;
  assert.ok(s < n && w < e, 'bbox is [south, west, north, east]');
  assert.ok(COURSE.c[0] > s && COURSE.c[0] < n && COURSE.c[1] > w && COURSE.c[1] < e);
  assert.equal(CITY.bbox, COURSE.bbox);
  assert.equal(a.app.course.name, 'City Park Golf Course');
  const q = a.log.requests[0];
  assert.equal(q.url, 'https://overpass-api.de/api/interpreter');
  const box = q.body.match(/way\["golf"="hole"\]\(([^)]+)\)/)[1].split(',').map(Number);
  [39.739, -104.970, 39.762, -104.941].forEach((v, i) => assert.ok(Math.abs(box[i] - v) < 1e-9, `${box[i]} ≈ ${v}`));
  await a.settle();
});

test('offline: no map → a clear message; a cached map still works; a fresh map is cached', async () => {
  const off = await bootWith({ elements: [] });
  assert.match(off.$('msg').textContent, /^City Park Golf Course: no hole map yet\./);
  const none = boot();
  await none.settle();
  assert.equal(none.$('msg').textContent, 'Couldn\'t load the hole map. Use "Move pin" to set each green.');
  const data = course18();
  const online = await bootWith(data);
  assert.deepEqual(online.storage('g-osm'), data);
  const cached = boot({ storage: { 'g-osm': data } }); // fetch fails, the cache answers
  await cached.settle();
  cached.gps(...south(greenOf(1), 0.001));
  assert.deepEqual(cached.fcb(), ['109', '122', '134']);
});

// ---- scorecard -----------------------------------------------------------------------------------------------

test('strokes and putts: totals and score vs par count only holes played', async () => {
  const a = await bootWith(course18());
  for (let i = 0; i < 5; i++) a.click('sp');           // hole 1 (par 4): 5
  a.click('pp'); a.click('pp');
  a.click('next'); a.click('sm');                        // hole 2: stays 0, not counted
  assert.equal(String(a.$('sn').textContent), '0');
  a.click('next'); for (let i = 0; i < 3; i++) a.click('sp'); // hole 3 (par 3): 3
  assert.equal(String(a.$('tot').textContent), '8');
  assert.equal(a.$('vs').textContent, '+1 vs par');
  a.click('sm');
  assert.equal(a.$('vs').textContent, '0 vs par');
  a.click('sm');
  assert.equal(a.$('vs').textContent, '-1 vs par');
  assert.deepEqual(a.storage('g-score'), { 1: 5, 2: 0, 3: 1 });
  assert.deepEqual(a.storage('g-putts'), { 1: 2 });
  assert.equal(a.storage('g-hole'), 3);
});

test('hole arrows wrap 1 ↔ 18', async () => {
  const a = await bootWith(course18());
  a.click('prev');
  assert.equal(a.$('hn').textContent, 'Hole 18');
  assert.equal(String(a.$('par').textContent), '5');
  a.click('next');
  assert.equal(a.$('hn').textContent, 'Hole 1');
});

test('New round clears this course\'s card only', async () => {
  const a = await bootWith(course18(), { storage: { 'g-score': { 1: 4, 2: 5 }, 'g-putts': { 1: 2 }, 'g-hole': 7, 'g-w5-score': { 1: 3 } } });
  assert.equal(String(a.$('tot').textContent), '9');
  a.click('cpnew');
  assert.deepEqual(a.storage('g-score'), {});
  assert.deepEqual(a.storage('g-putts'), {});
  assert.equal(a.$('hn').textContent, 'Hole 1');
  assert.deepEqual(a.storage('g-w5-score'), { 1: 3 });
});

// ---- choosing a course ---------------------------------------------------------------------------------------

const coursesRoute = list => ({ match: (u, b) => b.includes('"leisure"="golf_course"'), reply: () => ({ elements: list }) });
const osmCourse = (id, name, dLat, extra = {}) => ({
  type: 'way', id, tags: { name, 'addr:city': 'Testville' },
  center: { lat: BASE.lat + dLat, lon: BASE.lng },
  bounds: { minlat: BASE.lat + dLat - 0.01, minlon: BASE.lng - 0.01, maxlat: BASE.lat + dLat + 0.01, maxlon: BASE.lng + 0.01 },
  ...extra,
});

test('courses near me: nearest first, miles to one decimal, names escaped', async () => {
  const a = await bootWith(course18(), { routes: [coursesRoute([
    osmCourse(2, 'Far Links', 0.044),           // 4892.58 m = 3.040 mi (÷1600 would say 3.1)
    osmCourse(3, '<b>Bad & Co</b>', 0.0362),    // 4025.26 m = 2.501 mi
    { type: 'way', id: 4, tags: { name: 'No bounds' } },
  ])] });
  a.gps(BASE.lat, BASE.lng);
  a.click('course');
  await a.settle();
  const html = a.$('cl').innerHTML;
  assert.ok(a.log.requests.some(r => r.body.includes('around:25000,40,-105')));
  assert.equal((html.match(/class="it"/g) || []).length, 2, 'a course with no bounds is left out');
  assert.ok(html.indexOf('Bad') < html.indexOf('Far Links'), 'nearest first');
  assert.ok(html.includes('&lt;b&gt;Bad &amp; Co&lt;/b&gt;<small>Testville · 2.5 mi</small>'), html);
  assert.ok(html.includes('Far Links<small>Testville · 3.0 mi</small>'));
  assert.ok(!html.includes('<b>Bad'));
});

test('picking a course: its own storage keys, its padded box, a short button label', async () => {
  const a = await bootWith(course18(), { storage: { 'g-score': { 1: 4 } }, routes: [coursesRoute([osmCourse(7, 'Testville Municipal Links', 0.0362)])] });
  a.gps(BASE.lat, BASE.lng);
  a.click('course');
  await a.settle();
  a.$('cl').onclick({ target: { closest: () => ({ dataset: { i: '0' } }) } });
  await a.settle();
  assert.equal(a.storage('g-course').id, 'w7');
  assert.equal(a.$('course').textContent, 'Testville Munic… ▾');
  const box = a.log.requests.at(-1).body.match(/way\["golf"="hole"\]\(([^)]+)\)/)[1].split(',').map(Number);
  [40.0242, -105.012, 40.0482, -104.988].forEach((v, i) => assert.ok(Math.abs(box[i] - v) < 1e-9, `${box[i]} ≈ ${v}`));
  a.click('sp');
  assert.deepEqual(a.storage('g-w7-score'), { 1: 1 });
  assert.deepEqual(a.storage('g-score'), { 1: 4 }, 'City Park card untouched');
  assert.equal(a.storage('g-w7-osm').elements.length, 36, 'its hole map cached under its own key');
});

test('standing inside a nearby course picks it automatically, once', async () => {
  const a = await bootWith(course18(), { routes: [coursesRoute([osmCourse(8, 'Home Course', 0.005)])] });
  assert.equal(a.intervals[0].ms, 3000);
  a.intervals[0].f();
  assert.equal(a.storage('g-course'), undefined, 'no GPS fix yet');
  a.gps(BASE.lat + 0.005, BASE.lng);
  a.intervals[0].f();
  await a.settle();
  assert.equal(a.storage('g-course').id, 'w8');
  const n = a.log.requests.length;
  a.intervals[0].f();
  assert.equal(a.log.requests.length, n, 'tried once');
});

test('search by name: Nominatim box reordered to [south, west, north, east]', async () => {
  const nominatim = {
    match: u => u.startsWith('https://nominatim.openstreetmap.org/search'),
    reply: () => [{ osm_type: 'way', osm_id: 7, name: '', display_name: 'Test Links, 1 Fairway Rd, Testville, Test County, CO',
      boundingbox: ['40.0', '40.01', '-105.01', '-105.0'], lat: '40.005', lon: '-105.005' }],
  };
  const a = await bootWith(course18(), { routes: [nominatim] });
  a.$('cq').value = '  Testville ';
  a.$('cq').listeners.keydown({ key: 'Enter' });
  await a.settle();
  assert.ok(a.log.requests.at(-1).url.endsWith('q=Testville%20golf'));
  assert.ok(a.$('cl').innerHTML.includes('Test Links<small> 1 Fairway Rd, Testville, Test County</small>'));
  a.$('cl').onclick({ target: { closest: () => ({ dataset: { i: '0' } }) } });
  await a.settle();
  assert.deepEqual(a.storage('g-course').bbox, [40.0, -105.01, 40.01, -105.0]);
  assert.equal(a.storage('g-course').id, 'w7');
});

// ---- handicap (World Handicap System) ------------------------------------------------------------------------

const rounds = diffs => diffs.map((diff, i) => ({ date: `1/${i + 1}/2026`, name: 'Test', gross: 90, cr: 70, sl: 113, diff }));
const indexFor = diffs => boot({ storage: { 'g-rounds': rounds(diffs) } }).app.hIndex();
const evens = n => Array.from({ length: n }, (_, i) => 10 + 2 * i); // 10, 12, 14, …

test('handicap index follows the WHS table (best N of the last 20, with adjustments)', () => {
  assert.equal(indexFor([]), null);
  assert.equal(indexFor([10, 12]), null, 'needs 3 rounds');
  assert.equal(indexFor([14, 10, 12]), 8.0, '3: lowest − 2.0');
  assert.equal(indexFor(evens(4)), 9.0, '4: lowest − 1.0');
  assert.equal(indexFor(evens(5)), 10.0, '5: lowest');
  assert.equal(indexFor(evens(6)), 10.0, '6: best 2 = 11.0, − 1.0');
  assert.equal(indexFor(evens(8)), 11.0, '8: best 2');
  assert.equal(indexFor(evens(9)), 12.0, '9: best 3');
  assert.equal(indexFor(evens(12)), 13.0, '12: best 4');
  assert.equal(indexFor(evens(15)), 14.0, '15: best 5');
  assert.equal(indexFor(evens(17)), 15.0, '17: best 6');
  assert.equal(indexFor(evens(19)), 16.0, '19: best 7');
  assert.equal(indexFor(evens(20)), 17.0, '20: best 8 = 10…24');
  assert.equal(indexFor(evens(20).reverse()), 17.0, 'order doesn\'t matter');
  assert.equal(indexFor(evens(25)), 27.0, 'only the last 20 count: 20…58, best 8 = 20…34');
  assert.equal(indexFor([60, 61, 62]), 54.0, 'capped at 54.0');
  assert.equal(indexFor([10.04, 20, 20]), 8.0, 'rounded to one decimal');
});

test('course handicap = index × slope / 113 + (rating − par), rounded', () => {
  const { courseHcp } = boot().app;
  assert.equal(courseHcp(10.0, 70.1, 125, 72), 9);   // 11.062 − 1.9 = 9.162
  assert.equal(courseHcp(18.4, 71.5, 130, 72), 21);  // 21.168 − 0.5 = 20.668
  assert.equal(courseHcp(0, 72, 113, 72), 0);
  assert.equal(courseHcp(54, 74.8, 155, 72), 77);    // 74.071 + 2.8 = 76.871
  assert.equal(courseHcp(-2.0, 69, 113, 72), -5);    // plus handicap
});

test('saving a round: differential = 113 / slope × (gross − rating), dated today', async () => {
  const a = await bootWith(course18());
  a.click('cphcp');
  assert.equal(a.$('hnote').textContent, 'Save 3 more 18-hole rounds to get an index.');
  assert.equal(a.$('hidx').textContent, '–');
  Object.assign(a.$('hcr'), { value: '70.1' }); Object.assign(a.$('hsl'), { value: '125' });
  Object.assign(a.$('hpar'), { value: '72' }); Object.assign(a.$('hgross'), { value: '85' });
  a.click('hsave');
  // 113 / 125 = 0.904; 85 − 70.1 = 14.9; 0.904 × 14.9 = 13.47 → 13.5
  assert.deepEqual(a.storage('g-rounds'), [{ date: '12/18/2026', name: 'City Park Golf Course', gross: 85, cr: 70.1, sl: 125, diff: 13.5 }]);
  assert.deepEqual(a.storage('g-ratings'), { citypark: { cr: 70.1, sl: 125, par: 72 } });
  assert.equal(a.$('hnote').textContent, 'Save 2 more 18-hole rounds to get an index.');
  assert.match(a.$('hlist').innerHTML, /12\/18\/2026 · City Park Golf Course<br><small>85 on 70.1\/125<\/small>.*<b>13.5<\/b>/);
});

test('saving a round: out-of-range rating, slope or score is refused', async () => {
  const bad = [['50', '125', '85'], ['85', '125', '85'], ['70.1', '54', '85'], ['70.1', '156', '85'], ['70.1', '125', '40'], ['', '125', '85']];
  for (const [cr, sl, g] of bad) {
    const a = await bootWith(course18());
    Object.assign(a.$('hcr'), { value: cr }); Object.assign(a.$('hsl'), { value: sl }); Object.assign(a.$('hgross'), { value: g });
    a.click('hsave');
    assert.equal(a.storage('g-rounds'), undefined, `${cr}/${sl}/${g}`);
    assert.equal(a.$('hnote').textContent, 'Enter course rating (like 70.1), slope (55–155) and an 18-hole score.');
  }
  const ok = await bootWith(course18());
  Object.assign(ok.$('hcr'), { value: '50.1' }); Object.assign(ok.$('hsl'), { value: '155' }); Object.assign(ok.$('hgross'), { value: '41' });
  ok.click('hsave');
  assert.equal(ok.storage('g-rounds').length, 1, 'edges 50.1 / 155 / 41 are accepted');
});

test('only the last 40 rounds are kept', async () => {
  const a = await bootWith(course18(), { storage: { 'g-rounds': rounds(evens(40)) } });
  Object.assign(a.$('hcr'), { value: '72' }); Object.assign(a.$('hsl'), { value: '113' }); Object.assign(a.$('hgross'), { value: '80' });
  a.click('hsave');
  const r = a.storage('g-rounds');
  assert.equal(r.length, 40);
  assert.equal(r[0].diff, 12, 'oldest dropped');
  assert.equal(r[39].diff, 8, '113/113 × (80 − 72)');
});

test('adjusted gross: net double bogey caps each hole, strokes spread evenly', async () => {
  const score = {};
  for (let h = 1; h <= 18; h++) score[h] = PARS[h - 1];
  score[1] = 9; score[10] = 9; // both par 4; raw gross 72 + 5 + 5 = 82
  const storage = { 'g-score': score, 'g-rounds': rounds([12, 13, 14]), 'g-ratings': { citypark: { cr: 70.1, sl: 125, par: 72 } } };
  const a = await bootWith(course18(), { storage });
  a.click('cphcp');
  // index 10.0 → course handicap 9 → one stroke on holes 1–9, none on 10–18
  assert.equal(a.$('hidx').textContent, '10.0');
  assert.equal(String(a.$('hch').textContent), '9');
  // hole 1 capped at 4 + 2 + 1 = 7, hole 10 at 4 + 2 + 0 = 6: 72 + 3 + 2 = 77
  assert.equal(a.$('hgross').value, 77);
  assert.equal(a.$('hnote').textContent, 'From 3 rounds.');
  const noIndex = await bootWith(course18(), { storage: { ...storage, 'g-rounds': rounds([12, 13]) } });
  noIndex.click('cphcp');
  assert.equal(noIndex.$('hgross').value, 82, 'no index yet: the raw score');
  assert.equal(noIndex.$('hnote').textContent, 'Save 1 more 18-hole round to get an index.');
});

test('par field: the course\'s 18 pars when all are mapped, else 72', async () => {
  const a = await bootWith(course18({ pars: Array(18).fill(3) }));
  a.click('cphcp');
  assert.equal(a.$('hpar').value, 54);
  const gap = await bootWith(course18({ pars: [...Array(17).fill(3), null] }));
  gap.click('cphcp');
  assert.equal(gap.$('hpar').value, 72);
});

test('the best differentials are highlighted, exactly as many as count, ties included', async () => {
  const a = await bootWith(course18(), { storage: { 'g-rounds': rounds([5, 9, 5, 9, 5, 9]) } });
  a.click('cphcp');
  assert.equal((a.$('hlist').innerHTML.match(/class="r best"/g) || []).length, 2, '6 rounds: best 2');
  assert.equal(a.$('hidx').textContent, '4.0', '(5 + 5) / 2 − 1');
  a.$('hlist').onclick({ target: { closest: () => ({ dataset: { del: '0' } }) } });
  assert.deepEqual(a.storage('g-rounds').map(r => r.diff), [9, 5, 9, 5, 9]);
  assert.equal(a.$('hidx').textContent, '5.0', '5 rounds: lowest');
});

test('the delete buttons point at the right round when there are more than 20', async () => {
  const a = await bootWith(course18(), { storage: { 'g-rounds': rounds(evens(25)) } });
  a.click('cphcp');
  const ids = [...a.$('hlist').innerHTML.matchAll(/data-del="(\d+)"/g)].map(m => +m[1]);
  assert.deepEqual(ids, Array.from({ length: 20 }, (_, i) => 24 - i), 'newest first, indexes into all 25');
});

// ---- smoke: the critical path --------------------------------------------------------------------------------

test('smoke: boot, GPS fix, yardages, follow, next hole, show hole, GPS error', async () => {
  const a = await bootWith(course18());
  assert.equal(a.$('hn').textContent, 'Hole 1');
  assert.deepEqual(a.fcb(), ['–', '–', '–'], 'no GPS yet');
  a.gps(...south(greenOf(1), 0.001), 4);
  assert.equal(a.$('msg').style.display, 'none');
  assert.deepEqual(a.fcb(), ['109', '122', '134']);
  const [center, zoom] = a.log.views.at(-1);
  assert.deepEqual([center.lat, center.lng, zoom], [...south(greenOf(1), 0.001), 17], 'the map follows you');
  a.click('next'); // hole 2's green is 0.002° further north: 0.003° = 333.585 m = 364.82 yd
  assert.equal(a.$('hn').textContent, 'Hole 2');
  assert.equal(a.fcb()[1], '365');
  a.click('fit');
  assert.ok(a.log.fits.length > 0);
  const views = a.log.views.length;
  a.gps(...south(greenOf(1), 0.002));
  assert.equal(a.log.views.length, views, 'Show hole stops following');
  a.click('follow');
  assert.equal(a.log.views.length, views + 1, 'Follow me recentres');
  a.gpsError('User denied Geolocation');
  assert.equal(a.$('msg').textContent, 'GPS: User denied Geolocation. Allow location for Golf GPS in Settings.');
  assert.equal(a.$('msg').style.display, 'block');
});
