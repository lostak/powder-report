// The full snow report text (format.js).
'use strict';
const test = require('node:test'), assert = require('node:assert'), F = require('../format');

const days = ['2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17'];   // Fri → Thu
const base = { date: '2026-12-11', days, sat: '2026-12-12', sun: '2026-12-13' };

test('most snow first, 7-day total up front, big days bold, overnight + base after', () => {
  const fc = { Alpha: { '2026-12-12': 1 }, Bravo: { '2026-12-12': 4, '2026-12-13': 2.04 }, Charlie: {} };
  const text = F.snowReport({ ...base, names: ['Alpha', 'Bravo', 'Charlie'], fc, obs: { Bravo: { newSnow: 3 } }, extra: n => n === 'Bravo' ? 'base 30"' : '' });
  const lines = text.split('\n');
  assert.strictEqual(lines[0], '❄️ *Snow report – Fri, Dec 11*');
  assert.strictEqual(lines[2], '*Bravo* 6" – Fri 0 · Sat *4* · Sun 2 · Mon 0 · Tue 0 · Wed 0 · Thu 0 | overnight +3" | base 30"');
  assert.strictEqual(lines[3], '*Alpha* 1" – Fri 0 · Sat 1 · Sun 0 · Mon 0 · Tue 0 · Wed 0 · Thu 0');
  assert.strictEqual(lines[4], '*Little or no snow (under 1" in 7 days):* Charlie');
  assert.strictEqual(lines[5], '*Best day to go:* Sat, Dec 12 – Bravo 4"');
  assert.strictEqual(lines[6], '*Weekend pick:* Bravo 6" Sat+Sun');
  assert.strictEqual(lines.length, 7, 'no "Since" line without an earlier report');
});

test('dry week: everything on one line (with any base), no fake weekend pick', () => {
  const text = F.snowReport({ ...base, names: ['Alpha', 'Bravo'], fc: { Alpha: { '2026-12-14': 0.3 }, Bravo: {} }, extra: n => n === 'Alpha' ? 'base 18"' : '' });
  assert.match(text, /\n\*Little or no snow \(under 1" in 7 days\):\* Alpha \(base 18"\) · Bravo\n/);
  assert.match(text, /\*Weekend pick:\* no real snow forecast for Sat, Dec 12–Sun$/);
});

test('failed sources are named; a mountain with no forecast is left out of the rows', () => {
  const text = F.snowReport({ ...base, names: ['Alpha', 'Bravo'], fc: { Alpha: { '2026-12-11': 5 } }, errors: ['Bravo forecast: 503 https://api… (after 3 tries)', 'SNOTEL: timeout'] });
  assert.doesNotMatch(text, /\*Bravo\*/);
  assert.match(text, /\n\(couldn't read: Bravo forecast, SNOTEL\)$/);
});

test('no forecasts at all: says so instead of an empty report', () => {
  const text = F.snowReport({ ...base, names: ['Alpha'], fc: {}, errors: ['Alpha forecast: 500'] });
  assert.match(text, /_No forecasts could be read this time\._\n\*Weekend pick:\* –\n/);
});

test('ties keep config order', () => {
  const text = F.snowReport({ ...base, names: ['Zed', 'Amy'], fc: { Zed: { '2026-12-11': 2 }, Amy: { '2026-12-11': 2 } } });
  assert.ok(text.indexOf('*Zed*') < text.indexOf('*Amy*'));
});

test('best day to go: the snowiest single day anywhere, with the other big mountains that day', () => {
  const fc = { Alpha: { '2026-12-15': 5 }, Bravo: { '2026-12-15': 9.4, '2026-12-12': 7 }, Charlie: { '2026-12-15': 3.2 }, Delta: { '2026-12-15': 2 } };
  const text = F.snowReport({ ...base, names: ['Alpha', 'Bravo', 'Charlie', 'Delta'], fc });
  assert.match(text, /\n\*Best day to go:\* Tue, Dec 15 – Bravo 9" \(also Alpha 5", Charlie 3"\)\n\*Weekend pick:\*/);
});

test('no best-day line when no day reaches 3"', () => {
  const text = F.snowReport({ ...base, names: ['Alpha'], fc: { Alpha: { '2026-12-12': 2.9, '2026-12-13': 2.9 } } });
  assert.doesNotMatch(text, /Best day/);
  assert.match(text, /\*Weekend pick:\* Alpha 5.8" Sat\+Sun$/);
});

test('since yesterday: mountains whose forecast moved 2"+ over the same days, biggest move first', () => {
  const today = { Alpha: { '2026-12-12': 6, '2026-12-13': 4 }, Bravo: { '2026-12-12': 1 }, Charlie: { '2026-12-14': 1 }, Echo: { '2026-12-17': 12 } };
  // yesterday's report covered Thu Dec 10 – Wed Dec 16; Echo's 12" on Thu Dec 17 is new to this report, so it isn't a "change"
  const prev = F.snapshot('2026-12-10', ['2026-12-10', ...days.slice(0, 6)], ['Alpha', 'Bravo', 'Charlie', 'Echo'],
    { Alpha: { '2026-12-10': 9, '2026-12-12': 2, '2026-12-13': 3 }, Bravo: { '2026-12-12': 4.6 }, Charlie: { '2026-12-14': 2.5 }, Echo: {} });
  assert.deepStrictEqual(prev.fc.Bravo, { '2026-12-10': 0, '2026-12-11': 0, '2026-12-12': 4.6, '2026-12-13': 0, '2026-12-14': 0, '2026-12-15': 0, '2026-12-16': 0 });
  const text = F.snowReport({ ...base, names: ['Alpha', 'Bravo', 'Charlie', 'Echo'], fc: today, prev });
  assert.match(text, /\n\*Since yesterday:\* Alpha ↑5" · Bravo ↓4"$/, 'Charlie moved 1.5" (not shown); Alpha\'s Thu Dec 10 has passed');
});

test('since: "about the same", "the last report" for an earlier one today, a date for older; nothing if stale', () => {
  const fc = { Alpha: { '2026-12-12': 6 } };
  const snap = d => F.snapshot(d, days, ['Alpha'], { Alpha: { '2026-12-12': 5.5 } });
  assert.match(F.snowReport({ ...base, names: ['Alpha'], fc, prev: snap('2026-12-10') }), /\n\*Since yesterday:\* forecast about the same$/);
  assert.match(F.snowReport({ ...base, names: ['Alpha'], fc, prev: snap('2026-12-11') }), /\n\*Since the last report:\* forecast about the same$/);
  assert.match(F.snowReport({ ...base, names: ['Alpha'], fc, prev: snap('2026-12-09') }), /\n\*Since Wed, Dec 9:\* forecast about the same$/);
  assert.doesNotMatch(F.snowReport({ ...base, names: ['Alpha'], fc, prev: snap('2026-12-07') }), /Since/);
  assert.doesNotMatch(F.snowReport({ ...base, names: ['Alpha'], fc, prev: snap('2026-12-12') }), /Since/);
});

test('since: errors line stays last', () => {
  const prev = F.snapshot('2026-12-10', days, ['Alpha'], { Alpha: {} });
  const text = F.snowReport({ ...base, names: ['Alpha', 'Bravo'], fc: { Alpha: { '2026-12-12': 8 } }, prev, errors: ['Bravo forecast: 503'] });
  assert.match(text, /\n\*Since yesterday:\* Alpha ↑8"\n\(couldn't read: Bravo forecast\)$/);
});

// ---------- conditions: temperature, wind and snow quality from the NWS grid ----------
test('conditions: temperature range, gusts, lift holds from 45 mph, snow quality from the snow-to-liquid ratio', () => {
  assert.strictEqual(F.conditions({ lo: 11.6, hi: 18.2, gust: 24.6, snowMm: 200, liquidMm: 10 }), '12–18°F, gusts 25 mph, light dry snow');
  assert.strictEqual(F.conditions({ lo: 30, hi: 30.4, gust: 52, snowMm: 200, liquidMm: 25 }), '30°F, gusts 52 mph (lift holds likely), heavy wet snow');
  assert.strictEqual(F.conditions({ lo: 20, hi: 25, gust: 44.6 }), '20–25°F, gusts 45 mph (lift holds likely)', 'the shown number and the hold note agree');
  assert.strictEqual(F.conditions({ lo: 20, hi: 25, gust: 6, snowMm: 200, liquidMm: 16 }), '20–25°F, calm', '12.5:1 is ordinary snow: nothing said');
  assert.strictEqual(F.conditions({ snowMm: 30, liquidMm: 1 }), '', 'under 2" of snow: no snow-quality call');
  assert.strictEqual(F.conditions({ snowMm: 200, liquidMm: 0 }), '');
  assert.strictEqual(F.conditions(null), '');
});
test('mergeWx: coldest low, warmest high, strongest gust, total snow and water; missing days skipped', () => {
  assert.deepStrictEqual(F.mergeWx([{ lo: 10, hi: 20, gust: 30, snowMm: 50, liquidMm: 4 }, undefined, { lo: 5, hi: 15, snowMm: 25, liquidMm: 1 }]),
    { lo: 5, hi: 20, gust: 30, snowMm: 75, liquidMm: 5 });
  assert.strictEqual(F.mergeWx([undefined, null]), null);
});
test('report: best day and weekend pick carry their conditions; NWS warnings sit right under the heading', () => {
  const fc = { Alpha: { '2026-12-12': 2, '2026-12-13': 1 }, Bravo: { '2026-12-12': 4, '2026-12-13': 2, '2026-12-15': 9 } };
  const wx = { Bravo: { '2026-12-12': { lo: 15, hi: 22, gust: 30 }, '2026-12-13': { lo: 10, hi: 18, gust: 55 }, '2026-12-15': { lo: 8, hi: 14, gust: 12, snowMm: 230, liquidMm: 12 } } };
  const warnings = ['⚠️ *Winter Storm Warning* until Tue 5 AM – Bravo: snowy roads, check cotrip.org'];
  const lines = F.snowReport({ ...base, names: ['Alpha', 'Bravo'], fc, wx, warnings }).split('\n');
  assert.strictEqual(lines[2], warnings[0]);
  assert.match(lines[3], /^\*Bravo\* 15" – /);
  assert.ok(lines.includes('*Best day to go:* Tue, Dec 15 – Bravo 9" · 8–14°F, gusts 12 mph, light dry snow'), lines.join('\n'));
  assert.ok(lines.includes('*Weekend pick:* Bravo 6" Sat+Sun · 10–22°F, gusts 55 mph (lift holds likely)'), lines.join('\n'));
});
test('report: no weather for the picked mountain leaves the lines as they were', () => {
  const fc = { Alpha: { '2026-12-12': 4 } };
  const text = F.snowReport({ ...base, names: ['Alpha'], fc, wx: { Other: {} } });
  assert.match(text, /\n\*Best day to go:\* Sat, Dec 12 – Alpha 4"\n\*Weekend pick:\* Alpha 4" Sat\+Sun$/);
});

test('overnight shows only when the stake rose ("+0"" is noise)', () => {
  const text = F.snowReport({ ...base, names: ['Alpha', 'Bravo', 'Charlie'], fc: { Alpha: { '2026-12-12': 4 }, Bravo: { '2026-12-12': 2 }, Charlie: {} },
    obs: { Alpha: { newSnow: 0 }, Bravo: { newSnow: 2 }, Charlie: { newSnow: 0 } }, extra: n => n === 'Charlie' ? 'base 18"' : '' });
  assert.match(text, /\n\*Alpha\* 4" – [^|\n]+\n/);
  assert.match(text, /\n\*Bravo\* 2" – .+ \| overnight \+2"\n/);
  assert.match(text, /\n\*Little or no snow \(under 1" in 7 days\):\* Charlie \(base 18"\)\n/);
});

test('3-day stake rise shows where snow fell before last night, so a storm that ended a day or two ago still shows', () => {
  const text = F.snowReport({ ...base, names: ['Alpha', 'Bravo', 'Charlie', 'Delta'], fc: { Alpha: { '2026-12-12': 4 }, Bravo: { '2026-12-12': 3 }, Charlie: { '2026-12-12': 2 }, Delta: {} },
    obs: { Alpha: { newSnow: 0, threeDay: 9 }, Bravo: { newSnow: 5, threeDay: 12 }, Charlie: { newSnow: 4, threeDay: 4.6 }, Delta: { newSnow: 0, threeDay: 3 } },
    extra: n => n === 'Bravo' ? 'base 30"' : '' });
  assert.match(text, /overnight \/ 3 days = rise at the nearest SNOTEL stake/);
  assert.match(text, /\n\*Alpha\* 4" – .+ \| 3 days \+9"\n/, 'nothing overnight, but the storm two days ago shows');
  assert.match(text, /\n\*Bravo\* 3" – .+ \| overnight \+5" \| 3 days \+12" \| base 30"\n/);
  assert.match(text, /\n\*Charlie\* 2" – [^|\n]+ \| overnight \+4"\n/, 'under 1" more than overnight: says the same, left out');
  assert.match(text, /\n\*Little or no snow \(under 1" in 7 days\):\* Delta \(3 days \+3"\)\n/);
  const none = F.snowReport({ ...base, names: ['Alpha'], fc: { Alpha: { '2026-12-12': 4 } }, obs: { Alpha: { newSnow: 2, threeDay: null } } });
  assert.match(none, /\n\*Alpha\* 4" – .+ \| overnight \+2"\n/, 'no 72 h of readings: overnight only');
});

test('season lines go between the mountains and the summary, as their own part; none leaves no empty part', () => {
  const opts = { ...base, names: ['Alpha'], fc: { Alpha: { '2026-12-12': 4 } } };
  const parts = F.snowReportParts({ ...opts, season: ['*Snowpack vs normal:* Alpha 90%', ''] });
  assert.deepStrictEqual(parts.slice(1, 3), ['*Alpha* 4" – Fri 0 · Sat *4* · Sun 0 · Mon 0 · Tue 0 · Wed 0 · Thu 0', '*Snowpack vs normal:* Alpha 90%']);
  assert.match(parts[3], /^\*Best day to go:\*/);
  assert.strictEqual(F.snowReportParts(opts).length, 3);
});
