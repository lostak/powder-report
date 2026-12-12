// "This weekend" section for the Thursday / Friday report (weekend.js), from fake forecasts and alerts.
'use strict';
const test = require('node:test'), assert = require('node:assert'), W = require('../weekend'), F = require('../format'), D = require('../discord');

// Thu Dec 17, 2026: the weekend is Sat Dec 19 – Sun Dec 20
const sat = '2026-12-19', sun = '2026-12-20', fri = '2026-12-18';
const THU_NOON = Date.parse('2026-12-17T12:00:00-07:00');
const base = { sat, sun, now: THU_NOON, TZ: 'America/Denver' };
const dry = (lo, hi) => ({ snowMm: 200, liquidMm: 10, lo, hi, gust: 12 });   // 20:1 light dry snow

test('range: a point forecast as the ±20% it usually lands in; small amounts stay one number', () => {
  assert.strictEqual(W.range(7.5), '6–9"');
  assert.strictEqual(W.range(12), '10–14"');
  assert.strictEqual(W.range(2), '2"');
  assert.strictEqual(W.range(1.2), '1"');
});

test('snowy weekend: best mountain each day with its conditions, the others in brief, a one-line verdict', () => {
  const fc = { 'Winter Park': { [sat]: 5, [sun]: 1 }, Steamboat: { [sat]: 7.5, [sun]: 2.2 }, Copper: { [sat]: 4.2 }, Eldora: { [sat]: 0.4 } };
  const wx = { Steamboat: { [sat]: dry(8, 14), [sun]: { lo: 5, hi: 12, gust: 30 } } };
  const text = W.section({ ...base, names: ['Winter Park', 'Steamboat', 'Copper', 'Eldora'], fc, wx });
  assert.strictEqual(text, [
    '*This weekend – Sat, Dec 19 & Sun, Dec 20*',
    '*Sat:* Steamboat 6–9" · 8–14°F, gusts 12 mph, light dry snow · also Winter Park 5", Copper 4"',
    '*Sun:* Steamboat 2–3" · 5–12°F, gusts 30 mph · also Winter Park 1"',
    '*Verdict:* Saturday at Steamboat looks best: 6–9", light dry snow',
  ].join('\n'));
});

test('a mountain on wind hold loses to a calmer one with a little less snow; the verdict says when holds are likely', () => {
  const fc = { Alpha: { [sat]: 8 }, Bravo: { [sat]: 6 } };
  const wx = { Alpha: { [sat]: { lo: 10, hi: 20, gust: 60 } }, Bravo: { [sat]: { lo: 12, hi: 22, gust: 20 } } };
  const text = W.section({ ...base, names: ['Alpha', 'Bravo'], fc, wx });
  assert.match(text, /\n\*Sat:\* Bravo 5–7" · 12–22°F, gusts 20 mph · also Alpha 8" \(wind holds\)\n/);
  assert.match(text, /\n\*Verdict:\* Saturday at Bravo looks best: 5–7"$/);
  // windy everywhere: the snowiest still wins, and the verdict warns
  const windy = W.section({ ...base, names: ['Alpha'], fc: { Alpha: { [sun]: 10 } }, wx: { Alpha: { [sun]: { lo: 0, hi: 9, gust: 52, snowMm: 254, liquidMm: 30 } } } });
  assert.match(windy, /\n\*Verdict:\* Sunday at Alpha looks best: 8–12", gusts 52 mph \(lift holds likely\), heavy wet snow$/);
  assert.match(windy, /\n\*Sat:\* little or no snow\n/, 'no snow and no weather for Sat: still a line');
});

test('Sunday wins when it has more; ties go to Saturday', () => {
  const later = W.section({ ...base, names: ['Alpha', 'Bravo'], fc: { Alpha: { [sat]: 3 }, Bravo: { [sun]: 6 } } });
  assert.match(later, /\*Verdict:\* Sunday at Bravo looks best: 5–7"$/);
  const tie = W.section({ ...base, names: ['Alpha', 'Bravo'], fc: { Alpha: { [sat]: 4 }, Bravo: { [sun]: 4 } } });
  assert.match(tie, /\*Verdict:\* Saturday at Alpha looks best: 3–5"$/);
});

test('dry weekend: no snow to rank, so the calmest, warmest mountain each day, and says so', () => {
  const fc = { Alpha: { [sat]: 0.2 }, Bravo: {}, Charlie: {} };
  const wx = {
    Alpha: { [sat]: { lo: 15, hi: 25, gust: 40 }, [sun]: { lo: 20, hi: 30, gust: 50 } },
    Bravo: { [sat]: { lo: 10, hi: 18, gust: 15 }, [sun]: { lo: 18, hi: 28, gust: 15 } },
    Charlie: { [sat]: { lo: 12, hi: 22, gust: 15 }, [sun]: { lo: 5, hi: 12, gust: 8 } },
  };
  const text = W.section({ ...base, names: ['Alpha', 'Bravo', 'Charlie'], fc, wx });
  assert.strictEqual(text, [
    '*This weekend – Sat, Dec 19 & Sun, Dec 20*',
    '*Sat:* little or no snow – calmest: Charlie 12–22°F, gusts 15 mph',
    '*Sun:* little or no snow – calmest: Charlie 5–12°F, calm',
    '*Verdict:* No real snow forecast; Sunday at Charlie looks nicest: 5–12°F, calm',
  ].join('\n'));
  const noWx = W.section({ ...base, names: ['Alpha'], fc: { Alpha: {} } });
  assert.match(noWx, /\n\*Sat:\* little or no snow\n\*Sun:\* little or no snow\n\*Verdict:\* No real snow forecast$/);
});

test('no forecasts at all: no section', () => {
  assert.strictEqual(W.section({ ...base, names: ['Alpha'], fc: {} }), '');
});

test('warnings: only those on between Friday 6 PM and Sunday 4 PM, with when they start if they haven\'t yet', () => {
  const at = (d, h) => `${d}T${String(h).padStart(2, '0')}:00:00-07:00`;
  const alerts = [
    { event: 'Winter Storm Warning', onset: at(fri, 23), ends: at(sun, 5), names: ['Alpha', 'Bravo'] },   // starts later: "Fri 11 PM–Sun 5 AM"
    { event: 'High Wind Watch', onset: at(sat, 6), ends: null, names: ['Alpha', 'Bravo', 'Charlie'] },
    { event: 'Avalanche Warning', onset: null, ends: at(sat, 17), names: ['Charlie'] },   // on now, into the weekend
    { event: 'Wind Advisory', onset: null, ends: at(fri, 12), names: ['Alpha'] },   // over before the weekend
    { event: 'Extreme Cold Watch', onset: at(sun, 18), ends: at('2026-12-21', 9), names: ['Bravo'] },   // after lifts close Sunday
    { event: 'Winter Weather Advisory', onset: null, ends: null, names: ['Bravo'] },   // no times: assume it's on
  ];
  const line = W.warningLine(alerts, sat, sun, { TZ: 'America/Denver', now: THU_NOON, allNames: ['Alpha', 'Bravo', 'Charlie'] });
  assert.strictEqual(line, '⚠️ *Weekend warnings:* Winter Storm Warning Fri 11 PM–Sun 5 AM (Alpha, Bravo) · High Wind Watch from Sat 6 AM (all your mountains) · Avalanche Warning until Sat 5 PM (Charlie) · +1 more');
  const fc = { Alpha: { [sat]: 9 }, Bravo: {}, Charlie: {} };
  const text = W.section({ ...base, names: ['Alpha', 'Bravo', 'Charlie'], fc, alerts: alerts.slice(3, 5) });
  assert.doesNotMatch(text, /⚠️/, 'nothing that misses the weekend');
  assert.match(W.section({ ...base, names: ['Alpha', 'Bravo', 'Charlie'], fc, alerts }), /\n⚠️ \*Weekend warnings:\* .+\n\*Verdict:\*/, 'warnings just above the verdict');
});

test('in the report: its own part just above the summary, in place of the one-line weekend pick', () => {
  const days = ['2026-12-17', fri, sat, sun, '2026-12-21', '2026-12-22', '2026-12-23'];
  const fc = { Alpha: { [sat]: 6 }, Bravo: { [sun]: 2 } };
  const weekend = W.section({ ...base, names: ['Alpha', 'Bravo'], fc });
  const parts = F.snowReportParts({ date: '2026-12-17', days, names: ['Alpha', 'Bravo'], fc, sat, sun, weekend, season: ['*Snowpack vs normal:* Alpha 90%'] });
  assert.strictEqual(parts[parts.length - 2], weekend);
  assert.strictEqual(parts[parts.length - 3], '*Snowpack vs normal:* Alpha 90%');
  assert.strictEqual(parts[parts.length - 1], '*Best day to go:* Sat, Dec 19 – Alpha 6"');
  assert.doesNotMatch(parts.join('\n'), /Weekend pick/);
  assert.match(F.snowReport({ date: '2026-12-17', days, names: ['Alpha', 'Bravo'], fc, sat, sun }), /\*Weekend pick:\* Alpha 6" Sat\+Sun/, 'other days keep the pick');
});

test('17 mountains, a big storm and three warnings: the section stays compact and in one Discord message', () => {
  const names = ['Winter Park', 'Copper', 'A-Basin', 'Eldora', 'Steamboat', 'Aspen Snowmass', 'Aspen Highlands', 'Buttermilk', 'Aspen Mountain',
    'Vail', 'Beaver Creek', 'Breckenridge', 'Keystone', 'Crested Butte', 'Telluride', 'Loveland', 'Monarch'];
  assert.strictEqual(names.length, 17);
  const days = ['2026-12-17', fri, sat, sun, '2026-12-21', '2026-12-22', '2026-12-23'];
  const fc = {}, wx = {};
  names.forEach((n, i) => {
    fc[n] = Object.fromEntries(days.map((d, j) => [d, 3 + ((i + j) % 7)]));
    wx[n] = Object.fromEntries(days.map(d => [d, { lo: 5 + i, hi: 15 + i, gust: 20 + i * 3, snowMm: 250, liquidMm: 14 }]));
  });
  const ends = '2026-12-20T17:00:00-07:00';
  const alerts = [{ event: 'Winter Storm Warning', onset: null, ends, names }, { event: 'High Wind Warning', onset: null, ends, names: names.slice(0, 9) },
    { event: 'Avalanche Warning', onset: null, ends, names: names.slice(9) }, { event: 'Winter Weather Advisory', onset: null, ends, names: ['Monarch'] }];
  const weekend = W.section({ ...base, names, fc, wx, alerts });
  const lines = weekend.split('\n');
  assert.strictEqual(lines.length, 5, weekend);
  assert.match(lines[1], /^\*Sat:\* \S.+ · also [^,]+ \d+"( \(wind holds\))?, [^,]+ \d+"( \(wind holds\))?$/, 'best mountain plus two others, not all 17');
  assert.match(lines[3], /^⚠️ \*Weekend warnings:\* Winter Storm Warning until Sun 5 PM \(all your mountains\) · .+ · \+1 more$/);
  assert.match(lines[4], /^\*Verdict:\* (Saturday|Sunday) at .+ looks best: \d+–\d+"/);
  assert.ok(weekend.length < 700, `${weekend.length} chars`);
  const parts = F.snowReportParts({ date: '2026-12-17', days, names, fc, wx, sat, sun, weekend, warnings: ['⚠️ *Winter Storm Warning* until Sun 5 PM – all your mountains: snowy roads, check cotrip.org'],
    season: ['*Snowpack vs normal:* ' + names.map(n => `${n} 95%`).join(' · ')], extra: () => 'base 40" / summit 52"', obs: Object.fromEntries(names.map(n => [n, { newSnow: 4 }])) });
  const msgs = D.messages(parts);
  assert.ok(msgs.length >= 2, `${msgs.length} message(s)`);
  for (const m of msgs) assert.ok(m.length <= 1990, `message of ${m.length} chars`);
  const holder = msgs.filter(m => m.includes('This weekend'));
  assert.strictEqual(holder.length, 1);
  assert.ok(holder[0].includes(D.bold(weekend)), 'the whole section in one message');
  assert.strictEqual(msgs.join('\n'), D.bold(parts.join('\n')), 'nothing lost or reordered');
});
