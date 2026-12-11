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
  assert.strictEqual(lines[5], '*Weekend pick:* Bravo 6" Sat+Sun');
  assert.strictEqual(lines.length, 6);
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
