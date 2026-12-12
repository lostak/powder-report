// Snowpack vs normal and the weekly forecast check (season.js), from canned SNOTEL daily rows.
'use strict';
const test = require('node:test'), assert = require('node:assert'), S = require('../season');

// AWDB /data answer for DAILY WTEQ + SNWD with centralTendencyType=MEDIAN
const el = (code, values) => ({ stationElement: { elementCode: code, durationName: 'DAILY' }, values });
const station = (id, wteq, snwd) => ({ stationTriplet: id, data: [el('WTEQ', wteq), el('SNWD', snwd)] });
const days = (from, n) => [...Array(n)].map((_, i) => S.addDays(from, i));

test('byStation: rows by station and element, dates trimmed, missing values dropped', () => {
  const data = S.byStation([station('1:CO:SNTL', [{ date: '2026-12-11', value: 4.2, median: 5 }, { date: '2026-12-12', value: null, median: 5.1 }],
    [{ date: '2026-12-11 00:00', value: 30 }])]);
  assert.deepStrictEqual(data, { '1:CO:SNTL': { WTEQ: { '2026-12-11': { value: 4.2, median: 5 } }, SNWD: { '2026-12-11': { value: 30, median: null } } } });
  assert.deepStrictEqual(S.byStation(null), {});
});

test('byStation takes any plausible answer shape: an array, one bare row, rows wrapped in { data }, else nothing', () => {
  const row = station('1:CO:SNTL', [{ date: '2026-12-11', value: 4, median: 5 }], []);
  const want = { '1:CO:SNTL': { WTEQ: { '2026-12-11': { value: 4, median: 5 } }, SNWD: {} } };
  assert.deepStrictEqual(S.byStation([row]), want);
  assert.deepStrictEqual(S.byStation(row), want, 'one station as a bare object');
  assert.deepStrictEqual(S.byStation({ data: [row] }), want, 'wrapped');
  for (const odd of [{ message: 'Internal error' }, 'oops', 42, [], [null, 7, 'x'], { data: 'nope' }, { stationTriplet: '1:CO:SNTL', data: 'nope' }, [{ data: [{ values: [{ date: '2026-12-11', value: 1 }] }] }]])
    assert.deepStrictEqual(Object.values(S.byStation(odd)).filter(s => Object.values(s).some(x => Object.keys(x).length)), [], JSON.stringify(odd));
});

test('byStation: string numbers read, blanks / NaN / null dropped, a missing or blank median is null', () => {
  const data = S.byStation([station('A', [
    { date: '2026-12-08', value: '4.5', median: '5.0' },
    { date: '2026-12-09', value: '', median: 5 },
    { date: '2026-12-10', value: 'NaN', median: 5 },
    { date: '2026-12-11', value: 4.8 },
    { date: '2026-12-12T00:00:00', value: 5, median: '' },
    { value: 9, median: 5 }, null, { date: '2026-12-13', value: true, median: 5 },
  ], [])]);
  assert.deepStrictEqual(data.A.WTEQ, { '2026-12-08': { value: 4.5, median: 5 }, '2026-12-11': { value: 4.8, median: null }, '2026-12-12': { value: 5, median: null } });
  assert.deepStrictEqual(S.snowpack(data.A.WTEQ), { date: '2026-12-08', swe: 4.5, median: 5, pct: 90 }, 'the last day that has a median');
  assert.deepStrictEqual(S.byStation([{ stationTriplet: 'A', data: [{ elementCode: 'WTEQ', values: [{ date: '2026-12-11', value: 2, median: 4 }] }] }]).A.WTEQ['2026-12-11'], { value: 2, median: 4 }, 'elementCode without stationElement');
});

test('byStation: a station split over rows is merged; a second sensor (ordinal 2) never mixes into the first', () => {
  const sensor = (ordinal, value) => ({ stationElement: { elementCode: 'SNWD', ordinal }, values: [{ date: '2026-12-11', value }, { date: '2026-12-12', value: value + 1 }] });
  const split = S.byStation([station('A', [{ date: '2026-12-11', value: 4, median: 5 }], []), { stationTriplet: 'A', data: [sensor(1, 30)] }]);
  assert.deepStrictEqual(Object.keys(split.A).sort(), ['SNWD', 'WTEQ']);
  const second = { stationTriplet: 'A', data: [sensor(1, 30), sensor(2, 80)] };
  assert.strictEqual(S.byStation([second]).A.SNWD['2026-12-12'].value, 31);
  assert.strictEqual(S.byStation([{ stationTriplet: 'A', data: [sensor(2, 80), sensor(1, 30)] }]).A.SNWD['2026-12-12'].value, 31, 'whichever comes first');
  assert.strictEqual(S.depthRise(S.byStation([{ stationTriplet: 'A', data: [sensor(2, 80), sensor(1, 30)] }]).A.SNWD, '2026-12-11'), 1);
});

test('snowpack gap: named only when the answer has no stations or snow water without a single median', () => {
  const pick = { 'Winter Park': 'A', Eldora: 'A', Copper: 'B' };
  assert.strictEqual(S.snowpackGap(pick, S.byStation([station('A', [{ date: '2026-12-11', value: 4 }, { date: '2026-12-10', value: 4 }], [])])), 'no medians in the answer');
  assert.strictEqual(S.snowpackGap(pick, S.byStation([])), 'no stations in the answer');
  assert.strictEqual(S.snowpackGap(pick, S.byStation({ error: 'bad request' })), 'no stations in the answer');
  assert.strictEqual(S.snowpackGap(pick, S.byStation([station('A', [{ date: '2026-12-11', value: 0, median: 0.1 }], [])])), '', 'early season: medians there, just tiny');
  assert.strictEqual(S.snowpackGap(pick, S.byStation([station('A', [], [{ date: '2026-12-11', value: 0 }])])), '', 'no snow water reported: nothing to explain');
});

test('snowpack: latest snow water against its median; a near-zero median is no basis for a %', () => {
  assert.deepStrictEqual(S.snowpack({ '2026-12-10': { value: 3, median: 4 }, '2026-12-11': { value: 4.4, median: 4 } }), { date: '2026-12-11', swe: 4.4, median: 4, pct: 110 });
  assert.deepStrictEqual(S.snowpack({ '2026-12-10': { value: 3, median: 4 }, '2026-12-11': { value: 3.2, median: null } }).date, '2026-12-10', 'today\'s median not in yet: use yesterday');
  assert.strictEqual(S.snowpack({ '2026-11-01': { value: 0.4, median: 0.2 } }), null);
  assert.strictEqual(S.snowpack(undefined), null);
});

test('snowpack line: fullest first, mountains sharing a stake share an entry, stakes without data left out', () => {
  const data = S.byStation([
    station('A', [{ date: '2026-12-11', value: 6.7, median: 6 }], []),
    station('B', [{ date: '2026-12-11', value: 2.6, median: 4 }], []),
    station('C', [{ date: '2026-12-11', value: 0.1, median: 0 }], []),
  ]);
  assert.strictEqual(S.snowpackLine({ 'Winter Park': 'B', Steamboat: 'A', Eldora: 'B', Monarch: 'C', Vail: 'Z' }, data),
    '*Snowpack vs normal:* Steamboat 112% · Winter Park, Eldora 65%');
  assert.strictEqual(S.snowpackLine({ Monarch: 'C' }, data), '');
});

// last week = Mon Dec 7 – Sun Dec 13, checked in the report of Mon Dec 14
const week = days('2026-12-07', 7);
const depth = (start, rises) => days('2026-12-07', 8).map((d, i) => ({ date: d, value: start + rises.slice(0, i).reduce((a, b) => a + b, 0) }));
const ahead = per => Object.fromEntries(week.map((d, i) => [d, Object.fromEntries(Object.entries(per).map(([n, v]) => [n, v[i]]))]));

test('depth rise: a day\'s snow = next morning\'s depth minus this morning\'s; settling is not negative snow', () => {
  const snwd = S.byStation([station('A', [], depth(30, [4, -2, 0, 0, 0, 0, 0]))]).A.SNWD;
  assert.strictEqual(S.depthRise(snwd, '2026-12-07'), 4);
  assert.strictEqual(S.depthRise(snwd, '2026-12-08'), 0);
  assert.strictEqual(S.depthRise(snwd, '2026-12-14'), null, 'no reading for the next morning yet');
});

test('forecast check: forecast vs what fell, biggest mountains first, overall verdict', () => {
  const data = S.byStation([
    station('A', [], depth(30, [0, 6, 5, 0, 0, 0, 0])),   // 11" fell
    station('B', [], depth(20, [0, 0, 4, 5, 0, 0, 0])),   // 9" fell
  ]);
  const dayAhead = ahead({ Steamboat: [0, 8, 6, 0, 0, 0, 0], 'Winter Park': [0, 1, 2, 2, 1, 0, 0] });
  assert.strictEqual(S.forecastCheck('2026-12-14', dayAhead, { Steamboat: 'A', 'Winter Park': 'B' }, data),
    '*Forecast check, Dec 7–13:* NWS was about right – Steamboat 14" forecast → 11" fell · Winter Park 6" → 9"');
});

test('forecast check verdicts: ran high, more than forecast, quiet week; months in the range', () => {
  const pick = { Copper: 'A' };
  const fell = rises => S.byStation([station('A', [], depth(30, rises))]);
  assert.match(S.forecastCheck('2026-12-14', ahead({ Copper: [5, 5, 5, 0, 0, 0, 0] }), pick, fell([2, 2, 2, 0, 0, 0, 0])), /:\* NWS ran high – Copper 15" forecast → 6" fell$/);
  assert.match(S.forecastCheck('2026-12-14', ahead({ Copper: [0, 2, 2, 0, 0, 0, 0] }), pick, fell([0, 4, 5, 0, 0, 0, 0])), /:\* more snow fell than NWS forecast – Copper 4" forecast → 9" fell$/);
  assert.strictEqual(S.forecastCheck('2026-12-14', ahead({ Copper: [0, 0.5, 0, 0, 0, 0, 0] }), pick, fell([0, 1, 0, 0, 0, 0, 0])), '*Forecast check, Dec 7–13:* a quiet week, as forecast');
  const dec = S.byStation([station('A', [], days('2026-11-30', 8).map(d => ({ date: d, value: 30 })))]);
  const dayAhead = Object.fromEntries(days('2026-11-30', 7).map(d => [d, { Copper: 0 }]));
  assert.match(S.forecastCheck('2026-12-07', dayAhead, pick, dec), /^\*Forecast check, Nov 30–Dec 6:\* /);
});

test('forecast check needs 5+ days with both a saved forecast and stake readings', () => {
  const data = S.byStation([station('A', [], depth(30, [3, 3, 3, 3, 3, 3, 3]))]);
  const few = ahead({ Copper: [3, 3, 3, 3, 3, 3, 3] });
  delete few['2026-12-07']; delete few['2026-12-08']; delete few['2026-12-09'];
  assert.strictEqual(S.forecastCheck('2026-12-14', few, { Copper: 'A' }, data), '');
  assert.strictEqual(S.forecastCheck('2026-12-14', undefined, { Copper: 'A' }, data), '');
  assert.strictEqual(S.forecastCheck('2026-12-14', ahead({ Copper: [3, 3, 3, 3, 3, 3, 3] }), { Copper: 'A', Vail: 'Z' }, data).includes('Vail'), false, 'no stake data, no row');
});

test('remember: tomorrow\'s forecast once (the morning\'s), two weeks kept', () => {
  const fc = { Copper: { '2026-12-12': 4.04, '2026-12-13': 1 }, Vail: {} };
  const saved = S.remember({ '2026-11-20': { Copper: 9 }, '2026-11-28': { Copper: 1 } }, '2026-12-11', fc);
  assert.deepStrictEqual(saved, { '2026-11-28': { Copper: 1 }, '2026-12-12': { Copper: 4, Vail: 0 } });
  S.remember(saved, '2026-12-11', { Copper: { '2026-12-12': 12 } });
  assert.strictEqual(saved['2026-12-12'].Copper, 4, 'a later report the same day doesn\'t replace the morning forecast');
  assert.deepStrictEqual(S.remember(undefined, '2026-12-11', {}), {}, 'no forecasts: nothing saved');
});
