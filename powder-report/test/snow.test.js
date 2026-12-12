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
  assert.deepStrictEqual(S.newSnow(v), { newSnow: 8, threeDay: null, depth: 38, at: '2026-12-11 05:00' }, 'only 30 h of data: no 3-day total');
});
test('overnight: a one-hour sensor dip a day ago uses the 6-reading low, settling never goes negative', () => {
  const v = hourly('2026-12-10T00:00', [30, 30, 30, 27, 30, 30, ...Array(24).fill(32)]);
  assert.strictEqual(S.newSnow(v).newSnow, 5, 'low of the window (27) is the base');
  assert.strictEqual(S.newSnow(hourly('2026-12-10T00:00', [...Array(26).fill(40), 38])).newSnow, 0);
});
test('3 days: a storm that ended two days ago still counts, last night included; never under the overnight rise', () => {
  // 80 h: 30" until 2½ days ago, +10" then, +4" overnight
  const v = hourly('2026-12-08T00:00', [...Array(20).fill(30), ...Array(36).fill(40), ...Array(24).fill(44)]);
  assert.deepStrictEqual(S.newSnow(v), { newSnow: 4, threeDay: 14, depth: 44, at: '2026-12-11 07:00' });
  // a sensor dip 3 days ago uses the 6-reading low, like overnight
  const dip = hourly('2026-12-08T00:00', [...Array(5).fill(30), 28, ...Array(74).fill(33)]);
  assert.strictEqual(S.newSnow(dip).threeDay, 5);
  // the old snow settled 3" while 6" fell last night: the net 3-day rise is 3", but 6" fell, so it says 6"
  const settled = hourly('2026-12-08T00:00', [...Array(56).fill(40), ...Array(24).fill(43)].map((x, i) => i < 56 ? x - (i >= 20 ? 3 : 0) : x));
  assert.deepStrictEqual([S.newSnow(settled).newSnow, S.newSnow(settled).threeDay], [6, 6]);
});
test('overnight: too little data or null readings', () => {
  assert.strictEqual(S.newSnow([]), null);
  assert.strictEqual(S.newSnow([{ date: '2026-12-11 05:00', value: 30 }, { date: '2026-12-11 06:00', value: null }]), null);
  assert.strictEqual(S.newSnow(hourly('2026-12-11T00:00', [30, 32])).newSnow, 2, 'under a day of data: rise from the lowest');
});

// ---------- dayWeather: lift-hours temperature / gusts and snow-to-liquid from the same NWS grid ----------
test('weather: temperature and gusts count only in lift hours (9 AM–4 PM local), converted to °F / mph', () => {
  const w = S.dayWeather({
    // Dec 12 MST: 7–9 AM -20 °C (before lifts), 9 AM–noon -10 °C, noon–4 PM -5 °C, 4–8 PM 5 °C (after lifts)
    temperature: { uom: 'wmoUnit:degC', values: [
      { validTime: '2026-12-12T14:00:00+00:00/PT2H', value: -20 }, { validTime: '2026-12-12T16:00:00+00:00/PT3H', value: -10 },
      { validTime: '2026-12-12T19:00:00+00:00/PT4H', value: -5 }, { validTime: '2026-12-12T23:00:00+00:00/PT4H', value: 5 }] },
    windGust: { uom: 'wmoUnit:km_h-1', values: [{ validTime: '2026-12-12T16:00:00+00:00/PT6H', value: 50 }, { validTime: '2026-12-13T01:00:00+00:00/PT6H', value: 120 }] },
  }, TZ);
  assert.deepStrictEqual(Object.keys(w), ['2026-12-12']);
  assert.strictEqual(r1(w['2026-12-12'].lo), 14);
  assert.strictEqual(r1(w['2026-12-12'].hi), 23);
  assert.strictEqual(r1(w['2026-12-12'].gust), 31.1, '50 km/h; the 120 km/h gust is overnight');
});
test('weather: other units (°F, m/s, knots) and null values', () => {
  const w = S.dayWeather({
    temperature: { uom: 'wmoUnit:degF', values: [{ validTime: '2026-12-12T17:00:00+00:00/PT1H', value: 10 }, { validTime: '2026-12-12T18:00:00+00:00/PT1H', value: null }] },
    windGust: { uom: 'wmoUnit:m_s-1', values: [{ validTime: '2026-12-12T17:00:00+00:00/PT1H', value: 20 }] },
  }, TZ)['2026-12-12'];
  assert.deepStrictEqual([w.lo, w.hi, r1(w.gust)], [10, 10, 44.7]);
  assert.strictEqual(r1(S.dayWeather({ windGust: { uom: 'wmoUnit:kn', values: [{ validTime: '2026-12-12T17:00:00+00:00/PT1H', value: 40 }] } }, TZ)['2026-12-12'].gust), 46);
  assert.deepStrictEqual(S.dayWeather(undefined, TZ), {});
  assert.deepStrictEqual(S.dayWeather({}, TZ), {});
});
test('weather: daySnowMm is the snow still to fall from 6 AM to 4 PM (on top of what the stake saw overnight)', () => {
  // Dec 12 MST, 25.4 mm an hour: 3–6 AM (overnight, before the stake is read), 6 AM–4 PM (10 h), 4–6 PM (after lifts)
  const w = S.dayWeather({ snowfallAmount: { uom: 'wmoUnit:mm', values: [{ validTime: '2026-12-12T10:00:00+00:00/PT15H', value: 15 * 25.4 }] } }, TZ)['2026-12-12'];
  assert.strictEqual(r1(w.daySnowMm / 25.4), 10);
  assert.strictEqual(r1(w.snowMm / 25.4), 15, 'the ski day still counts all of it');
  assert.strictEqual(S.dayWeather({ snowfallAmount: { uom: 'wmoUnit:mm', values: [{ validTime: '2026-12-12T01:00:00+00:00/PT6H', value: 150 }] } }, TZ)['2026-12-12'].daySnowMm, undefined, 'all overnight');
});
test('weather: snow and liquid water use the ski-day buckets, so their ratio is NWS\'s snow density for the day', () => {
  // 6 PM Dec 11 – midnight MST: 150 mm snow from 10 mm water (15:1) → all on Dec 12
  const w = S.dayWeather({
    snowfallAmount: { uom: 'wmoUnit:mm', values: [{ validTime: '2026-12-12T01:00:00+00:00/PT6H', value: 150 }] },
    quantitativePrecipitation: { uom: 'wmoUnit:mm', values: [{ validTime: '2026-12-12T01:00:00+00:00/PT6H', value: 10 }] },
  }, TZ);
  assert.deepStrictEqual(Object.keys(w), ['2026-12-12']);
  assert.deepStrictEqual([r1(w['2026-12-12'].snowMm), r1(w['2026-12-12'].liquidMm)], [150, 10]);
  assert.strictEqual(S.dayWeather({ snowfallAmount: { uom: 'wmoUnit:cm', values: [{ validTime: '2026-12-12T01:00:00+00:00/PT6H', value: 15 }] } }, TZ)['2026-12-12'].snowMm, 150);
});
