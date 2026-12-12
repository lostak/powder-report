// "Today" line for the morning report (today.js), from fake stake readings and forecasts.
'use strict';
const test = require('node:test'), assert = require('node:assert'), T = require('../today'), F = require('../format');

const d = '2026-12-12';
const inch = x => x * 25.4;
const wx = (o = {}) => ({ lo: 8, hi: 14, gust: 12, ...o });

test('fresh snow wins: overnight at the stake plus what still falls by 4 PM, with the day\'s conditions and the others', () => {
  const fc = { 'Winter Park': {}, Steamboat: {}, Copper: {}, Eldora: {} };
  const obs = { 'Winter Park': { newSnow: 4, threeDay: 4 }, Steamboat: { newSnow: 7.2, threeDay: 7.4 }, Copper: { newSnow: 3, threeDay: 3 }, Eldora: { newSnow: 0.4, threeDay: 0.4 } };
  const w = { Steamboat: { [d]: wx({ daySnowMm: inch(2), snowMm: inch(9), liquidMm: inch(9) / 18 }) }, 'Winter Park': { [d]: wx() } };
  assert.strictEqual(T.line({ today: d, names: Object.keys(fc), fc, obs, wx: w }),
    '*Today:* Steamboat – overnight +7", 2" more by 4 PM · 8–14°F, gusts 12 mph, light dry snow · also Winter Park +4", Copper +3"');
});

test('a snowier mountain on wind hold is listed after the pick, flagged, so the reason is there to read', () => {
  const names = ['Alpha', 'Bravo'], fc = { Alpha: {}, Bravo: {} };
  const obs = { Alpha: { newSnow: 9, threeDay: 9 }, Bravo: { newSnow: 6, threeDay: 6 } };
  const w = { Alpha: { [d]: wx({ gust: 58 }) }, Bravo: { [d]: wx({ gust: 20 }) } };
  assert.strictEqual(T.line({ today: d, names, fc, obs, wx: w }), '*Today:* Bravo – overnight +6" · 8–14°F, gusts 20 mph · also Alpha +9" (wind holds)');
  // windy everywhere: the snowiest still wins and its own conditions say holds are likely; no flag on the others
  const windy = { Alpha: { [d]: wx({ gust: 58 }) }, Bravo: { [d]: wx({ gust: 50 }) } };
  assert.strictEqual(T.line({ today: d, names, fc, obs, wx: windy }), '*Today:* Alpha – overnight +9" · 8–14°F, gusts 58 mph (lift holds likely) · also Bravo +6"');
});

test('a storm that ended a day or two ago still points at the snow (half weight: skied and blown since)', () => {
  const names = ['Alpha', 'Bravo'], fc = { Alpha: {}, Bravo: {} };
  const obs = { Alpha: { newSnow: 0, threeDay: 8 }, Bravo: { newSnow: 3, threeDay: 3 } };
  assert.strictEqual(T.line({ today: d, names, fc, obs }), '*Today:* Alpha – 3 days +8" · also Bravo +3"', '8" two days ago (4) beats 3" last night');
  const both = { Alpha: { newSnow: 2, threeDay: 10 } };
  assert.strictEqual(T.line({ today: d, names: ['Alpha'], fc: {}, obs: both }), '*Today:* Alpha – overnight +2", 3 days +10"');
});

test('no new snow anywhere: the calmest, warmest mountain; nothing read at all: no line', () => {
  const names = ['Alpha', 'Bravo', 'Charlie'], fc = { Alpha: {}, Bravo: {}, Charlie: {} };
  const w = { Alpha: { [d]: wx({ gust: 50 }) }, Bravo: { [d]: wx({ gust: 15, lo: 18, hi: 25 }) }, Charlie: { [d]: wx({ gust: 15, lo: 10, hi: 20 }) } };
  assert.strictEqual(T.line({ today: d, names, fc, obs: { Alpha: { newSnow: 0.3, threeDay: 0.8 } }, wx: w }), '*Today:* no new snow – calmest: Bravo 18–25°F, gusts 15 mph');
  assert.strictEqual(T.line({ today: d, names, fc }), '*Today:* no new snow', 'no weather either: just the fact');
  assert.strictEqual(T.line({ today: d, names, fc: {}, obs: {} }), '');
  assert.strictEqual(T.line({ today: d, names: ['Alpha'], fc: {}, obs: { Alpha: { newSnow: 5, threeDay: null } } }), '*Today:* Alpha – overnight +5"', 'forecast down: the stake alone');
});

test('snow only still to fall today counts too, and the line leads the report\'s summary', () => {
  const fc = { Alpha: { [d]: 6 } }, w = { Alpha: { [d]: wx({ daySnowMm: inch(4.6) }) } };
  const today = T.line({ today: d, names: ['Alpha'], fc, wx: w });
  assert.strictEqual(today, '*Today:* Alpha – 5" more by 4 PM · 8–14°F, gusts 12 mph');
  const days = [...Array(7)].map((_, i) => `2026-12-${12 + i}`);
  const parts = F.snowReportParts({ date: d, days, names: ['Alpha'], fc, sat: d, sun: '2026-12-13', wx: w, today });
  assert.match(parts[parts.length - 1], /^\*Today:\* Alpha .+\n\*Best day to go:\* .+\n\*Weekend pick:\* /);
  assert.doesNotMatch(F.snowReport({ date: d, days, names: ['Alpha'], fc, sat: d, sun: '2026-12-13' }), /Today/, 'no line handed in: none shown');
});
