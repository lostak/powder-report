// Splitting a long post into Discord messages (discord.js).
'use strict';
const test = require('node:test'), assert = require('node:assert'), D = require('../discord'), F = require('../format');

test('a short post is one message, *bold* made Discord **bold**', () => {
  assert.deepStrictEqual(D.messages('🚨 *POWDER DAY – Vail 9"*\n_go_'), ['🚨 **POWDER DAY – Vail 9"**\n_go_']);
  assert.deepStrictEqual(D.messages(['a', '', null, 'b']), ['a\nb']);
});

test('parts are packed in order; one that doesn\'t fit starts the next message whole', () => {
  const a = 'a'.repeat(40), b = 'b'.repeat(40), sum = 'Best day\nWeekend pick';
  const msgs = D.split([a, b, sum], 90);
  assert.deepStrictEqual(msgs, [`${a}\n${b}`, sum], 'the two-line summary is not torn across messages');
  assert.strictEqual(msgs.join('\n'), [a, b, sum].join('\n'), 'nothing lost, nothing reordered');
});

test('a part bigger than a message flows line by line, never mid-line', () => {
  const rows = [...Array(30)].map((_, i) => `row ${i} ` + 'x'.repeat(50));
  const msgs = D.split([rows.join('\n')], 200);
  assert.ok(msgs.length > 5);
  for (const m of msgs) { assert.ok(m.length <= 200); for (const l of m.split('\n')) assert.ok(rows.includes(l), l); }
  assert.strictEqual(msgs.join('\n'), rows.join('\n'));
});

test('one line longer than a message breaks at " · " or a space, so a link is never cut', () => {
  const link = 'https://www.example-resort.test/the-mountain/mountain-report?with=a-long-query';
  const line = [...Array(12)].map((_, i) => `Mountain${i} +${i}"`).join(' · ') + ' ' + link;
  const msgs = D.split(line, 120);
  for (const m of msgs) assert.ok(m.length <= 120, m);
  assert.ok(msgs.some(m => m.includes(link)), 'the link is whole in one message');
  assert.ok(msgs.slice(0, -1).every(m => /"$/.test(m)), 'broken after a mountain, at the " · "');
  assert.strictEqual(msgs.join(' · ').replace(` · ${link}`, ` ${link}`), line);
  assert.deepStrictEqual(D.splitLine('x'.repeat(25), 10), ['x'.repeat(10), 'x'.repeat(10), 'x'.repeat(5)], 'no space at all: hard cut, nothing lost');
});

test('limit counts the Discord text (after *bold* doubles its stars)', () => {
  const rows = [...Array(20)].map((_, i) => `*M${i}* ` + '*4* · '.repeat(10));
  for (const m of D.messages(rows, 150)) assert.ok(m.length <= 150, `${m.length}`);
});

test('a synthetic 17-mountain report: several messages under 1990, header first, summary whole at the end', () => {
  const days = ['2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17'];
  const names = ['Winter Park', 'Copper', 'A-Basin', 'Eldora', 'Steamboat', 'Aspen Snowmass', 'Vail', 'Beaver Creek', 'Breckenridge',
    'Keystone', 'Crested Butte', 'Loveland', 'Monarch', 'Ski Cooper', 'Wolf Creek', 'Sunlight', 'Echo Mountain'];
  const fc = Object.fromEntries(names.map((n, i) => [n, Object.fromEntries(days.map((d, j) => [d, 3 + ((i + j) % 5) * 1.3]))]));
  const opts = { date: days[0], days, names, fc, sat: days[1], sun: days[2], obs: { Vail: { newSnow: 7 } }, extra: () => 'base 41" / summit 52"',
    warnings: ['⚠️ *Winter Storm Warning* until Sun 5 AM – all your mountains: snowy roads, check cotrip.org', '⚠️ *Avalanche Warning* until Sat 5 PM – Vail: stay out of avalanche terrain'],
    errors: ['SNOTEL: timeout'] };
  const parts = F.snowReportParts(opts);
  assert.strictEqual(parts.join('\n'), F.snowReport(opts));
  assert.strictEqual(parts.length, 1 + 17 + 1, 'header, one part per mountain, summary');
  const msgs = D.messages(parts);
  assert.ok(msgs.length >= 2, `${msgs.length}`);
  for (const m of msgs) assert.ok(m.length <= 1990, `${m.length}`);
  assert.match(msgs[0], /^❄️ \*\*Snow report – Fri, Dec 11\*\*\n.+\n⚠️ \*\*Winter Storm Warning\*\*.+\n⚠️ \*\*Avalanche Warning\*\*/);
  assert.match(msgs[msgs.length - 1], /\n\*\*Best day to go:\*\* .+\n\*\*Weekend pick:\*\* .+\n\(couldn't read: SNOTEL\)$/);
  assert.strictEqual(msgs.join('\n'), D.bold(F.snowReport(opts)), 'every line, in order');
});

test('a powder-day post with every pass on and several NWS warnings splits between its parts', () => {
  const rows = [...Array(17)].map((_, i) => `Mountain ${i} +${20 - i}" (base 4${i}")`).join(' · ');
  const warn = [...Array(4)].map((_, i) => `⚠️ *Warning ${i}* until Sun 5 AM – ${'Somewhere, '.repeat(30)}: check cotrip.org`);
  const link = 'https://www.vail.com/the-mountain/mountain-conditions/snow-and-weather-report.aspx';
  const parts = [`🚨 *POWDER DAY – Mountain 0 20" OVERNIGHT*\n*Snow stake nearest each mountain (SNOTEL, last 24 h):* ${rows}`, ...warn, `${link}\n_Confirm on the resort's snow report, then go._`];
  const msgs = D.messages(parts);
  assert.ok(msgs.length >= 2);
  for (const m of msgs) assert.ok(m.length <= 1990);
  assert.match(msgs[msgs.length - 1], new RegExp(`${link.replace(/[.?]/g, '\\$&')}\\n_Confirm on the resort's snow report, then go\\._$`));
  assert.strictEqual(msgs.join('\n'), D.bold(parts.join('\n')));
});
