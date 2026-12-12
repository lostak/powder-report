// Evening "powder tomorrow" heads-up (tonight.js), from fake forecasts.
'use strict';
const test = require('node:test'), assert = require('node:assert'), T = require('../tonight');

const tomorrow = '2026-12-10', names = ['Winter Park', 'Steamboat', 'Copper', 'Eldora', 'Vail', 'A-Basin', 'Monarch'];
const dry = (lo, hi, gust) => ({ snowMm: 250, liquidMm: 12, lo, hi, gust });   // ~21:1 light dry snow

test('clock: quiet-hours ends as a time of day', () => {
  assert.deepStrictEqual([4.5, 6, 19, 0, 12].map(T.clock), ['4:30 AM', '6 AM', '7 PM', '12 AM', '12 PM']);
});

test('heads-up: snowiest mountain first, then the others with 1"+ (at most 4), conditions, how the morning post follows', () => {
  const fc = { 'Winter Park': { [tomorrow]: 7.4 }, Steamboat: { [tomorrow]: 9.2 }, Copper: { [tomorrow]: 4 }, Eldora: { [tomorrow]: 0.4 },
    Vail: { [tomorrow]: 2 }, 'A-Basin': { [tomorrow]: 3 }, Monarch: { [tomorrow]: 1.6 } };
  const hu = T.headsUp({ tomorrow, names, fc, wx: { Steamboat: { [tomorrow]: dry(8, 14, 12) } } });
  assert.strictEqual(hu.top, 'Steamboat');
  assert.strictEqual(hu.inches, 9.2);
  assert.deepStrictEqual(hu.parts, [
    '🌙 *Powder tomorrow – Thu, Dec 10 – Steamboat 9"*\n' +
    '*NWS forecast, 6 PM tonight to 6 PM tomorrow:* Steamboat 9" · Winter Park 7" · Copper 4" · A-Basin 3" · Vail 2"\n' +
    '*Conditions at Steamboat (lift hours):* 8–14°F, gusts 12 mph, light dry snow',
    '_The snow stakes are checked overnight: if 6"+ lands, a POWDER DAY post follows around 4:30 AM._',
  ]);
});

test('heads-up: a mountain on wind hold yields to a calmer one with less snow; no weather, no conditions line', () => {
  const fc = { Steamboat: { [tomorrow]: 10 }, Copper: { [tomorrow]: 7 } };
  const hu = T.headsUp({ tomorrow, names, fc, wx: { Steamboat: { [tomorrow]: dry(5, 10, 55) }, Copper: { [tomorrow]: dry(10, 18, 20) } } });
  assert.strictEqual(hu.top, 'Copper');
  assert.match(hu.parts[0], /\n\*NWS forecast, 6 PM tonight to 6 PM tomorrow:\* Copper 7" · Steamboat 10" \(wind holds\)\n\*Conditions at Copper/);
  const windy = T.headsUp({ tomorrow, names, fc, wx: { Steamboat: { [tomorrow]: dry(5, 10, 55) }, Copper: { [tomorrow]: dry(10, 18, 50) } } });
  assert.match(windy.parts[0], /tomorrow:\* Steamboat 10" · Copper 7"\n\*Conditions at Steamboat \(lift hours\):\* 5–10°F, gusts 55 mph \(lift holds likely\)/, 'wind everywhere: snow decides, the conditions line warns');
  const bare = T.headsUp({ tomorrow, names, fc: { Copper: { [tomorrow]: 6 } }, confirmAt: null, powderDayIn: 8 });
  assert.strictEqual(bare.parts[0].split('\n').length, 2);
  assert.strictEqual(bare.parts[1], '_The snow stakes are checked overnight: if 8"+ lands, a POWDER DAY post follows as soon as it does._');
});

test('heads-up: nothing under the threshold, nothing without forecasts', () => {
  assert.strictEqual(T.headsUp({ tomorrow, names, fc: { Steamboat: { [tomorrow]: 5.9 }, Copper: { '2026-12-11': 12 } } }), null);
  assert.strictEqual(T.headsUp({ tomorrow, names, fc: {} }), null);
  assert.ok(T.headsUp({ tomorrow, names, fc: { Steamboat: { [tomorrow]: 4 } }, minIn: 4 }), 'threshold from config');
});
