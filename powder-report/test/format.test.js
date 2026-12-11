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
