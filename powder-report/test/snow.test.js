// Forecast bucketing and overnight snow math (snow.js). Run: node --test test/*.test.js
const test = require('node:test'), assert = require('node:assert'), S = require('../snow');
const TZ = 'America/Denver', r1 = x => Math.round(x * 10) / 10;

test('ski day: snow after 6 PM counts toward the next day', () => {
  // 6 h from 6 PM MST Dec 10 (01:00Z Dec 11), 6" total → all on Dec 11
  assert.deepStrictEqual(Object.entries(S.skiDays([{ validTime: '2026-12-11T01:00:00+00:00/PT6H', value: 6 * 25.4 }], TZ)).map(([d, v]) => [d, r1(v)]), [['2026-12-11', 6]]);
});
test('ski day: a period spanning 6 PM is split by the hour', () => {
  // 12 h from noon MST Dec 11, 12" → 6" on Dec 11 (noon–6 PM) and 6" on Dec 12 (6 PM–midnight)
  const d = S.skiDays([{ validTime: '2026-12-11T19:00:00+00:00/PT12H', value: 12 * 25.4 }], TZ);
  assert.deepStrictEqual([r1(d['2026-12-11']), r1(d['2026-12-12'])], [6, 6]);
});
test('ski day: day-long durations (P1DT6H) and empty values', () => {
  const d = S.skiDays([{ validTime: '2026-12-13T07:00:00+00:00/P1DT6H', value: 30 * 25.4 }, { validTime: '2026-12-20T07:00:00+00:00/PT6H', value: null }], TZ);
  assert.strictEqual(r1(Object.values(d).reduce((a, b) => a + b, 0)), 30, '30 h spread, nothing lost');
  assert.strictEqual(d['2026-12-20'], 0);
  assert.deepStrictEqual(S.skiDays(undefined, TZ), {});
});

const hourly = (from, depths) => depths.map((v, i) => ({ date: new Date(Date.parse(from + 'Z') + i * 3600e3).toISOString().slice(0, 16).replace('T', ' '), value: v }));
test('overnight: latest depth minus the low point of the readings a day earlier', () => {
  const v = hourly('2026-12-10T00:00', [...Array(25).fill(30), 31, 33, 35, 37, 38]);
  assert.deepStrictEqual(S.newSnow(v), { newSnow: 8, depth: 38, at: '2026-12-11 05:00' });
});
test('overnight: a one-hour sensor dip a day ago uses the 6-reading low, settling never goes negative', () => {
  const v = hourly('2026-12-10T00:00', [30, 30, 30, 27, 30, 30, ...Array(24).fill(32)]);
  assert.strictEqual(S.newSnow(v).newSnow, 5, 'low of the window (27) is the base');
  assert.strictEqual(S.newSnow(hourly('2026-12-10T00:00', [...Array(26).fill(40), 38])).newSnow, 0);
});
test('overnight: too little data or null readings', () => {
  assert.strictEqual(S.newSnow([]), null);
  assert.strictEqual(S.newSnow([{ date: '2026-12-11 05:00', value: 30 }, { date: '2026-12-11 06:00', value: null }]), null);
  assert.strictEqual(S.newSnow(hourly('2026-12-11T00:00', [30, 32])).newSnow, 2, 'under a day of data: rise from the lowest');
});
