// End to end: report.js against canned data (test/fake-fetch.js), in a temp folder, with --dry so nothing is posted.
'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
const SRC = path.join(__dirname, '..');

// The clock every run sees (test/fake-clock.js): FAKE_NOW, or by default Wednesday Dec 9 2026 at noon Mountain time,
// so "today", the coming weekend and whether the daily report is due never depend on when the suite runs.
// FAKE_NOW=2026-12-12T03:00:00-07:00 node --test test/*.test.js runs the whole suite as if it were 3 AM that Saturday.
const NOW = Date.parse(process.env.FAKE_NOW || '2026-12-09T12:00:00-07:00');
if (Number.isNaN(NOW)) throw new Error(`FAKE_NOW is not a time: ${process.env.FAKE_NOW}`);
const denver = t => new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/Denver' });
const today = () => denver(NOW);
const addDays = (date, n) => { const d = new Date(date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const todayDow = () => new Date(today() + 'T12:00:00Z').getUTCDay();
/** FAKE_NOW for `hour` o'clock Mountain time on the suite's day (MST or MDT, whichever that day is on). */
const at = hour => {
  const t = Date.parse(`${today()}T${String(hour).padStart(2, '0')}:00:00-07:00`);
  const h = +new Date(t).toLocaleString('en-US', { timeZone: 'America/Denver', hour: 'numeric', hour12: false }) % 24;
  return new Date(h === hour ? t : t - 3600e3).toISOString();
};
// A big weekend storm at any hour of any day: 70 mm/6 h ≈ 11"/day. The fake grid starts at the current 6-hour period, so
// late on a Saturday only 19 hours of Sunday's ski day are left: still 8.7", over the 8" weekend threshold, while no
// weekday reaches the 12" weekday one. 9" overnight at the stake.
const STORM = { FAKE_SNOW_MM: '70', FAKE_NEW_IN: '9' };
const MORNING = () => at(7);   // the morning report, due from 6 AM (and tomorrow's ski day still whole in the fake grid)

function run(env, args = ['--dry'], seedState, cfgPatch = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'powder-'));
  for (const f of fs.readdirSync(SRC).filter(f => f.endsWith('.js'))) fs.copyFileSync(path.join(SRC, f), path.join(dir, f));
  if (seedState) { fs.mkdirSync(path.join(dir, 'state')); fs.writeFileSync(path.join(dir, 'state', 'state.json'), JSON.stringify(seedState)); }
  const cfg = JSON.parse(fs.readFileSync(path.join(SRC, 'mountains.json'), 'utf8'));
  cfg.quietHours = { forecastFrom: 0, forecastTo: 0, powderDayFrom: 0, powderDayTo: 0 };   // never quiet, so the test doesn't depend on the clock
  cfg.weekendOutlookDays = [];   // likewise no "This weekend" section unless a test asks for it (it's for Thu/Fri)
  cfg.eveningHeadsUp = null;   // and no evening "powder tomorrow" post (FAKE_NOW may be an evening)
  Object.assign(cfg, cfgPatch);
  fs.writeFileSync(path.join(dir, 'mountains.json'), JSON.stringify(cfg));
  const r = spawnSync(process.execPath, ['--require', path.join(__dirname, 'fake-fetch.js'), 'report.js', ...args],
    { cwd: dir, encoding: 'utf8', env: { ...process.env, GCAL_SA_KEY: '', DISCORD_WEBHOOK_URL: '', RETRY_BASE_MS: '0', FAKE_NOW: new Date(NOW).toISOString(), ...env } });
  const state = JSON.parse(fs.readFileSync(path.join(dir, 'state', 'state.json'), 'utf8'));
  fs.rmSync(dir, { recursive: true, force: true });
  return { out: r.stdout + r.stderr, code: r.status, state };
}

test('quiet week: no alerts, no errors', () => {
  const { out, code } = run({ FAKE_SNOW_MM: '0', FAKE_NEW_IN: '0' });
  assert.strictEqual(code, 0, out);
  assert.match(out, /nothing to alert/);
  assert.doesNotMatch(out, /would post/);
  assert.match(out, /errors: none/);   // a missing resort base depth is logged, not an error
});

test('big storm: forecast alert and powder day, each recorded in state', () => {
  const { out, code, state } = run(STORM);
  assert.strictEqual(code, 0, out);
  assert.match(out, /POWDER ALERT – .+ weekend/);
  assert.match(out, /POWDER DAY – .+ 9" OVERNIGHT/);
  assert.ok(Object.keys(state.alerts).length >= 1, 'weekend alert remembered');
  assert.ok(Object.keys(state.powderDays).length === 1, 'powder day remembered');
});

test('--report posts the full snow report with a weekend pick', () => {
  const { out, code } = run({ FAKE_SNOW_MM: '5', FAKE_NEW_IN: '2' }, ['--dry', '--report']);
  assert.strictEqual(code, 0, out);
  assert.match(out, /Snow report – /);
  assert.match(out, /Weekend pick:\* \S/);
  assert.match(out, /overnight \+2"/);
});

test("--report: snow from a storm two days ago shows as the stake's 3-day rise, last night's on top of it", () => {
  const { out, code } = run({ FAKE_SNOW_MM: '5', FAKE_NEW_IN: '2', FAKE_EARLIER_IN: '7' }, ['--dry', '--report']);
  assert.strictEqual(code, 0, out);
  assert.match(out, /\| overnight \+2" \| 3 days \+9"/);
  const quiet = run({ FAKE_SNOW_MM: '5', FAKE_NEW_IN: '2' }, ['--dry', '--report']).out;
  assert.match(quiet, /overnight \+2"/);
  assert.doesNotMatch(quiet, /3 days \+/, 'all of it fell last night: no second number saying the same');
});

test('--report on a dry week: one "little or no snow" line and no fake weekend pick', () => {
  const { out, code } = run({ FAKE_SNOW_MM: '0', FAKE_NEW_IN: '0' }, ['--dry', '--report']);
  assert.strictEqual(code, 0, out);
  assert.match(out, /Little or no snow \(under 1" in 7 days\):\* Winter Park/);
  assert.match(out, /Weekend pick:\* no real snow forecast/);
});

test('NWS hiccups (503s) are retried, so no mountain drops out', () => {
  const { out, code } = run({ FAKE_SNOW_MM: '30', FAKE_FLAKY: '2' });
  assert.strictEqual(code, 0, out);
  assert.match(out, /forecasts: 6\/6 mountains/);
  assert.match(out, /errors: none/);
});

test('one mountain\'s forecast down: the rest still alert and report, the gap is named', () => {
  const { out, code } = run({ FAKE_SNOW_MM: STORM.FAKE_SNOW_MM, FAKE_DOWN: '39.487' }, ['--dry', '--report']);   // Copper
  assert.strictEqual(code, 0, out);
  assert.match(out, /forecasts: 5\/6 mountains/);
  assert.match(out, /POWDER ALERT – .+ weekend/);
  assert.match(out, /Copper forecast: 503 .+\(after 3 tries\)/);
  assert.match(out, /couldn't read: Copper forecast\)/);
  assert.doesNotMatch(out, /\*Copper\* /);
});

test('a re-mapped NWS grid (cached URL now 404s) is looked up again', () => {
  const key = '39.8736,-105.7738';   // Winter Park
  const { out, code, state } = run({ FAKE_SNOW_MM: '5' }, ['--dry'], { grid: { [key]: 'https://api.weather.gov/gridpoints/OLD/9,9' }, alerts: {}, powderDays: {}, snotel: null });
  assert.strictEqual(code, 0, out);
  assert.match(out, /forecasts: 6\/6 mountains/);
  assert.match(state.grid[key], /gridpoints\/BOU\//);
});

// ---------- live posting (no --dry): a fake Discord webhook, see FAKE_DISCORD_FAIL in fake-fetch.js ----------
const fresh = (extra = {}) => ({ grid: {}, alerts: {}, powderDays: {}, snotel: null, lastReport: today(), ...extra });   // daily report already out
function live(env, { args = [], seed = fresh(), cfg } = {}) {
  const logFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'posts-')), 'posts.jsonl');
  const r = run({ DISCORD_WEBHOOK_URL: 'https://discord.test/api/webhooks/1/SECRET', FAKE_POST_LOG: logFile, ...env }, args, seed, cfg);
  const posts = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
  fs.rmSync(path.dirname(logFile), { recursive: true, force: true });
  return { ...r, posts, delivered: posts.filter(p => p.status < 300).map(p => p.content) };
}

test('Discord rate-limits (429): the posts are retried and each alert lands once', () => {
  const { out, code, state, posts, delivered } = live({ ...STORM, FAKE_DISCORD_FAIL: '2', FAKE_DISCORD_STATUS: '429' });
  assert.strictEqual(code, 0, out);
  assert.deepStrictEqual(posts.slice(0, 2).map(p => p.status), [429, 429]);
  assert.strictEqual(delivered.filter(c => /POWDER ALERT – .+ weekend/.test(c)).length, 1);
  assert.strictEqual(delivered.filter(c => /POWDER DAY/.test(c)).length, 1);
  assert.match(delivered.find(c => /POWDER DAY/.test(c)), /\*\*POWDER DAY – .+\*\*/, '*bold* becomes Discord **bold**');
  assert.ok(Object.keys(state.alerts).length >= 1);
  assert.strictEqual(state.powderDays[today()].in, 9);
  assert.doesNotMatch(out, /posts failed/);
});

test('Discord down: the run still finishes, nothing is marked sent, and the next run delivers', () => {
  const down = live({ ...STORM, FAKE_DISCORD_FAIL: 'always' }, { args: ['--report'], seed: fresh({ lastReport: '2000-01-01' }) });
  assert.strictEqual(down.code, 0, down.out);
  assert.strictEqual(down.delivered.length, 0);
  assert.deepStrictEqual(down.state.alerts, {}, 'undelivered forecast alert not remembered');
  assert.deepStrictEqual(down.state.powderDays, {}, 'undelivered powder day not remembered');
  assert.strictEqual(down.state.lastReport, '2000-01-01', 'undelivered report not marked done');
  assert.strictEqual(Object.keys(down.state.grid).length, 6, 'the rest of the state is still saved');
  assert.match(down.out, /posts failed: Discord: 503 POST webhook \(after 3 tries\)/);
  assert.match(down.out, /forecast alert for .+ not delivered – retrying next run/);
  assert.doesNotMatch(down.out, /SECRET/, 'the webhook URL is never logged');

  const back = live(STORM, { args: ['--report'], seed: down.state });
  assert.strictEqual(back.code, 0, back.out);
  assert.ok(back.delivered.some(c => /POWDER ALERT/.test(c)));
  assert.ok(back.delivered.some(c => /POWDER DAY/.test(c)));
  assert.ok(back.delivered.some(c => /Snow report – /.test(c)));
  assert.strictEqual(back.state.lastReport, today());
});

test('a delivered alert is not posted again on the next run (same forecast)', () => {
  const first = live(STORM);
  assert.ok(first.delivered.length >= 2, first.out);
  const second = live(STORM, { seed: first.state });
  assert.strictEqual(second.code, 0, second.out);
  assert.deepStrictEqual(second.delivered, []);
  assert.match(second.out, /nothing to alert/);
});

test('a bad webhook (400) is not retried: one try per message', () => {
  const { code, out, posts } = live({ ...STORM, FAKE_DISCORD_FAIL: 'always', FAKE_DISCORD_STATUS: '400' });
  assert.strictEqual(code, 0, out);
  const msgs = new Set(posts.map(p => p.content));
  assert.strictEqual(posts.length, msgs.size);
  assert.match(out, /posts failed: Discord: 400 POST webhook;/);
});

test('the report says how the forecast moved since yesterday, and saves today\'s for tomorrow', () => {
  const yesterday = addDays(today(), -1), days = [...Array(8)].map((_, i) => addDays(today(), i - 1));
  const quiet = Object.fromEntries(days.map(d => [d, 0]));
  const seed = fresh({ lastReport: yesterday, reportFc: { date: yesterday, fc: { 'Winter Park': quiet, Copper: quiet } } });
  const { code, out, state, delivered } = live({ FAKE_SNOW_MM: '30', FAKE_NOW: MORNING() }, { seed });   // ~4.7"/day now, nothing yesterday
  assert.strictEqual(code, 0, out);
  const report = delivered.find(c => /Snow report – /.test(c));
  assert.ok(report, out);
  assert.match(report, /\n\*\*Since yesterday:\*\* (Winter Park|Copper) ↑\d+" · (Winter Park|Copper) ↑\d+"/);
  assert.match(report, /\n\*\*Best day to go:\*\* .+ – .+ \d+"/);
  assert.strictEqual(state.reportFc.date, today());
  assert.strictEqual(Object.keys(state.reportFc.fc).length, 6);
  const copper = Object.values(state.reportFc.fc.Copper);   // today is partly over, so only the days after it are whole
  assert.strictEqual(copper.length, 7);
  assert.ok(copper.slice(1).every(v => v > 4 && v < 5.5), JSON.stringify(state.reportFc.fc.Copper));
});

test('the daily report waits for 6 AM Mountain time, posts once that day, and stops at 9 PM', () => {
  const seed = fresh({ lastReport: addDays(today(), -1) });
  const early = live({ FAKE_SNOW_MM: '5', FAKE_NOW: at(3) }, { seed });
  assert.strictEqual(early.code, 0, early.out);
  assert.ok(!early.delivered.some(c => /Snow report – /.test(c)), 'nothing at 3 AM');
  assert.strictEqual(early.state.lastReport, seed.lastReport);
  const six = live({ FAKE_SNOW_MM: '5', FAKE_NOW: at(6) }, { seed: early.state });
  assert.strictEqual(six.delivered.filter(c => /Snow report – /.test(c)).length, 1, six.out);
  assert.strictEqual(six.state.lastReport, today());
  const again = live({ FAKE_SNOW_MM: '5', FAKE_NOW: at(12) }, { seed: six.state });
  assert.deepStrictEqual(again.delivered, [], 'once a day');
  const late = live({ FAKE_SNOW_MM: '5', FAKE_NOW: at(21) }, { seed });
  assert.ok(!late.delivered.some(c => /Snow report – /.test(c)), 'a day missed until 9 PM is skipped, not posted at night');
});

test('the morning report says where to ski today: the fresh snow at the stake, the day\'s conditions; not once lifts close', () => {
  const { code, out, delivered } = live({ FAKE_SNOW_MM: '5', FAKE_NEW_IN: '7', FAKE_GUST_KMH: '40', FAKE_NOW: MORNING() }, { args: ['--report'] });
  assert.strictEqual(code, 0, out);
  const report = delivered.find(c => /Snow report – /.test(c));
  assert.ok(report, out);
  // the fake data has one stake (Berthoud Summit, 7" overnight) near Winter Park, A-Basin and Eldora: ties go to the first listed
  assert.match(report, /\n\*\*Today:\*\* Winter Park – overnight \+7"(, \d+" more by 4 PM)? · 18°F, gusts 25 mph · also A-Basin \+7", Eldora \+7"\n\*\*Weekend pick:\*\* /, "first in the summary");
  const late = live({ FAKE_SNOW_MM: '5', FAKE_NEW_IN: '7', FAKE_NOW: at(16) }, { args: ['--report'] });
  assert.strictEqual(late.code, 0, late.out);
  assert.doesNotMatch(late.delivered.find(c => /Snow report – /.test(c)) || '', /Today:/, 'an on-demand report at 4 PM has no day left to ski');
});

// ---------- weather on the day and NWS warnings ----------
test('the report leads with NWS warnings and gives the best day\'s temperature, wind and snow quality', () => {
  const { code, out, delivered } = live({ FAKE_SNOW_MM: '30', FAKE_TEMP_C: '-10', FAKE_GUST_KMH: '40', FAKE_SLR: '18', FAKE_NWS_ALERT: 'Winter Storm Warning' }, { args: ['--report'] });
  assert.strictEqual(code, 0, out);
  const report = delivered.find(c => /Snow report – /.test(c));
  assert.ok(report, out);
  const lines = report.split('\n');
  assert.match(lines[2], /^⚠️ \*\*Winter Storm Warning\*\* until \w{3} \d{1,2}(:\d\d)? [AP]M – all your mountains: snowy roads, check cotrip\.org$/);
  assert.strictEqual(lines.filter(l => /Warning/.test(l)).length, 1, 'one line for a warning over every mountain');
  assert.doesNotMatch(report, /Air Quality/, 'alerts that don\'t matter for skiing are left out');
  assert.match(report, /\n\*\*Best day to go:\*\* .+ · 14°F, gusts 25 mph, light dry snow\n/);
  assert.match(report, /\n\*\*Weekend pick:\*\* .+ Sat\+Sun · 14°F, gusts 25 mph, light dry snow/);
});

test('a storm alert says when the wind will shut lifts; a powder day carries the NWS warnings', () => {
  const { code, out, delivered } = live({ ...STORM, FAKE_GUST_KMH: '80', FAKE_NWS_ALERT: 'High Wind Warning', FAKE_NWS_ALERT_AT: '39.634' });   // A-Basin only
  assert.strictEqual(code, 0, out);
  assert.match(delivered.find(c => /POWDER ALERT/.test(c)), /\n\*\*Conditions at .+:\*\* \d+°F, gusts 50 mph \(lift holds likely\)\n/);
  assert.match(delivered.find(c => /POWDER DAY/.test(c)), /\n⚠️ \*\*High Wind Warning\*\* until .+ – A-Basin: lift wind holds likely\n/);
});

test('NWS warnings down: the report still posts and names the gap; runs that post nothing never ask', () => {
  const quiet = live({ FAKE_SNOW_MM: '0', FAKE_ALERTS_DOWN: '1' });
  assert.strictEqual(quiet.code, 0, quiet.out);
  assert.match(quiet.out, /errors: none/, 'no report, no alert: the warnings API isn\'t called');
  const { code, out, delivered } = live({ FAKE_SNOW_MM: '5', FAKE_ALERTS_DOWN: '1' }, { args: ['--report'] });
  assert.strictEqual(code, 0, out);
  const report = delivered.find(c => /Snow report – /.test(c));
  assert.ok(report, out);
  assert.match(report, /\(couldn't read: NWS warnings\)$/);
  assert.doesNotMatch(report, /⚠️/);
});

// ---------- every pass on (17 mountains): a report longer than one Discord message ----------
const ALL = { passes: ['ikon', 'epic', 'local'] };
const NAMES = JSON.parse(fs.readFileSync(path.join(SRC, 'mountains.json'), 'utf8')).mountains.map(m => m.name);
const reportParts = posts => posts.filter(c => /Snow report – /.test(c) || !/POWDER|Powder report could not/.test(c));

test('17 mountains: the report goes out as several messages, split between lines, nothing cut, in order', () => {
  const yesterday = addDays(today(), -1), days = [...Array(8)].map((_, i) => addDays(today(), i - 1));
  const seed = fresh({ lastReport: yesterday, reportFc: { date: yesterday, fc: { Copper: Object.fromEntries(days.map(d => [d, 0])) } } });
  const { code, out, state, delivered } = live({ FAKE_SNOW_MM: '30', FAKE_NWS_ALERT: 'Winter Storm Warning', FAKE_NOW: MORNING() }, { seed, cfg: ALL });
  assert.strictEqual(code, 0, out);
  assert.strictEqual(NAMES.length, 17);
  assert.match(out, /forecasts: 17\/17 mountains/);
  const msgs = reportParts(delivered);
  assert.ok(msgs.length >= 2, `split into ${msgs.length} message(s)`);
  for (const m of msgs) assert.ok(m.length <= 1990, `message of ${m.length} chars`);
  assert.match(msgs[0], /^❄️ \*\*Snow report – .+\*\*\n_Inches per ski day.+_\n⚠️ \*\*Winter Storm Warning\*\*/, 'header and warnings first');
  const lines = msgs.join('\n').split('\n');
  const rows = lines.filter(l => /^\*\*[^*]+\*\* [\d.]+" – /.test(l));
  assert.deepStrictEqual(rows.map(l => l.match(/^\*\*([^*]+)\*\*/)[1]).sort(), [...NAMES].sort(), 'every mountain has a whole row');
  for (const r of rows) assert.match(r, /( · \w{3} \*\*[\d.]+\*\*){6}$/, 'no row is cut mid-line');
  const last = msgs[msgs.length - 1];   // the summary stays together, at the end
  assert.match(last, /\*\*Best day to go:\*\* .+\n\*\*Weekend pick:\*\* .+ Sat\+Sun.*\n\*\*Since yesterday:\*\* Copper ↑\d+"$/);
  assert.strictEqual(state.lastReport, today());
  assert.strictEqual(Object.keys(state.reportFc.fc).length, 17, 'saved once every message is in');
});

test('17 mountains: if one message of the report fails, nothing after it posts and the report isn\'t marked sent', () => {
  const seed = fresh({ lastReport: '2000-01-01', reportFc: { date: '2000-01-01', fc: {} } });
  const env = { FAKE_SNOW_MM: '30', FAKE_DISCORD_FAIL_MATCH: 'Weekend pick', FAKE_NOW: MORNING() };   // Discord refuses the message holding the summary
  const down = live(env, { seed, cfg: ALL });
  assert.strictEqual(down.code, 0, down.out);
  const sent = reportParts(down.delivered);
  assert.ok(sent.length >= 1 && /^❄️ \*\*Snow report/.test(sent[0]), 'the first part went out');
  assert.ok(!sent.some(m => /Weekend pick/.test(m)));
  assert.match(down.out, /Discord post failed \(503 POST webhook \(after 3 tries\)\) at message (\d)\/\1: ❄️ \*Snow report/);
  assert.match(down.out, /full report not delivered – retrying next run/);
  assert.strictEqual(down.state.lastReport, '2000-01-01');
  assert.deepStrictEqual(down.state.reportFc, seed.reportFc, '"since yesterday" baseline kept until the report is delivered');

  const back = live({ FAKE_SNOW_MM: '30', FAKE_NOW: MORNING() }, { seed: down.state, cfg: ALL });
  const msgs = reportParts(back.delivered);
  assert.ok(msgs.length >= 2 && /Weekend pick/.test(msgs[msgs.length - 1]), back.out);
  assert.strictEqual(back.state.lastReport, today());
  assert.strictEqual(Object.keys(back.state.reportFc.fc).length, 17);
});

// ---------- season context (SNOTEL daily): snowpack vs normal, and the weekly forecast check ----------

test('the report says how the snowpack compares with normal, and saves tomorrow\'s forecast for next week\'s check', () => {
  const { code, out, state, delivered } = live({ FAKE_SNOW_MM: '30', FAKE_SWE: '4', FAKE_SWE_MEDIAN: '5', FAKE_NOW: MORNING() }, { args: ['--report'], cfg: { forecastCheckDay: (todayDow() + 3) % 7 } });
  assert.strictEqual(code, 0, out);
  const report = delivered.find(c => /Snow report – /.test(c));
  assert.ok(report, out);
  // Winter Park, A-Basin and Eldora are all within 15 miles of the one fake stake (Berthoud Summit): one entry
  assert.match(report, /\n\*\*Snowpack vs normal:\*\* Winter Park, A-Basin, Eldora 80%\n(\*\*Today:\*\* .+\n)?\*\*Best day to go:\*\*/, 'between the mountains and the summary');
  assert.doesNotMatch(report, /Forecast check/, 'only on the check day');
  const tomorrow = addDays(today(), 1);
  assert.deepStrictEqual(Object.keys(state.dayAhead), [tomorrow]);
  assert.strictEqual(Object.keys(state.dayAhead[tomorrow]).length, 6);
  assert.ok(state.dayAhead[tomorrow].Copper > 4 && state.dayAhead[tomorrow].Copper < 5.5, JSON.stringify(state.dayAhead));
});

test('on the check day the report compares last week\'s forecast with the snow that fell', () => {
  const week = [...Array(7)].map((_, i) => addDays(today(), i - 7));
  const dayAhead = Object.fromEntries(week.map(d => [d, { 'Winter Park': 1, 'A-Basin': 0.5, Eldora: 0, Copper: 9 }]));   // Copper has no stake in range
  const { code, out, delivered } = live({ FAKE_SNOW_MM: '0', FAKE_DAILY_RISE: '2' }, { args: ['--report'], seed: fresh({ dayAhead }), cfg: { forecastCheckDay: todayDow() } });
  assert.strictEqual(code, 0, out);
  const report = delivered.find(c => /Snow report – /.test(c));
  assert.ok(report, out);
  assert.match(report, /\n\*\*Forecast check, [A-Z][a-z]{2} \d{1,2}–([A-Z][a-z]{2} )?\d{1,2}:\*\* more snow fell than NWS forecast – Winter Park 7" forecast → 14" fell · A-Basin 4" → 14" · Eldora 0" → 14"\n/);
  assert.doesNotMatch(report, /Copper \d+" →/);
});

test('SNOTEL daily down: the report still posts, without the snowpack line, and names the gap', () => {
  const { code, out, delivered } = live({ FAKE_SNOW_MM: '5', FAKE_DAILY_DOWN: '1' }, { args: ['--report'] });
  assert.strictEqual(code, 0, out);
  const report = delivered.find(c => /Snow report – /.test(c));
  assert.ok(report, out);
  assert.doesNotMatch(report, /Snowpack/);
  assert.match(report, /\(couldn't read: SNOTEL snowpack\)$/);
});

test('SNOTEL daily in another shape (one bare row, numbers as strings, or wrapped) still gives the snowpack line', () => {
  for (const shape of ['bare', 'wrapped']) {
    const { code, out, delivered } = live({ FAKE_SNOW_MM: '5', FAKE_SWE: '6', FAKE_SWE_MEDIAN: '5', FAKE_DAILY_SHAPE: shape }, { args: ['--report'] });
    assert.strictEqual(code, 0, out);
    assert.match(delivered.find(c => /Snow report – /.test(c)) || '', /\n\*\*Snowpack vs normal:\*\* Winter Park, A-Basin, Eldora 120%\n/, shape);
  }
});

test('SNOTEL daily without medians: no made-up %, and the gap is named so a changed API gets noticed', () => {
  const { code, out, delivered } = live({ FAKE_SNOW_MM: '5', FAKE_DAILY_SHAPE: 'nomedian' }, { args: ['--report'] });
  assert.strictEqual(code, 0, out);
  const report = delivered.find(c => /Snow report – /.test(c));
  assert.ok(report, out);
  assert.doesNotMatch(report, /Snowpack|%/);
  assert.match(report, /\(couldn't read: SNOTEL snowpack\)$/);
  assert.match(out, /errors: SNOTEL snowpack: no medians in the answer/);
});

// ---------- "This weekend" (weekend.js): Thursday and Friday by default, here whichever day the test runs ----------
test('on a weekend-outlook day the report gets a "This weekend" section, from the same forecast and warnings', () => {
  const { code, out, delivered, posts } = live({ FAKE_SNOW_MM: '30', FAKE_TEMP_C: '-10', FAKE_GUST_KMH: '40', FAKE_SLR: '18', FAKE_NWS_ALERT: 'Winter Storm Warning', FAKE_NWS_ALERT_ENDS_H: '400' },
    { args: ['--report'], cfg: { weekendOutlookDays: [todayDow()] } });
  assert.strictEqual(code, 0, out);
  const report = delivered.find(c => /Snow report – /.test(c));
  assert.ok(report, out);
  const lines = report.split('\n'), at = lines.findIndex(l => /^\*\*This weekend – Sat, \w{3} \d{1,2} & Sun, \w{3} \d{1,2}\*\*$/.test(l));
  assert.ok(at > 0, report);
  if (todayDow() !== 6) assert.match(lines[at + 1], /^\*\*Sat:\*\* .+ \d+–\d+" · 14°F, gusts 25 mph, light dry snow · also .+$/);   // run on a Saturday, its lift hours may be over
  else assert.match(lines[at + 1], /^\*\*Sat:\*\* /);
  assert.match(lines[at + 2], /^\*\*Sun:\*\* .+ \d+–\d+" · 14°F, gusts 25 mph, light dry snow · also .+$/);
  assert.match(lines[at + 3], /^⚠️ \*\*Weekend warnings:\*\* Winter Storm Warning until \w{3} \d{1,2}(:\d\d)? [AP]M \(all your mountains\)$/);
  assert.match(lines[at + 4], /^\*\*Verdict:\*\* (Saturday|Sunday) at .+ looks best: \d+–\d+", light dry snow$/);
  assert.doesNotMatch(report, /Weekend pick/, 'the section replaces the one-line pick');
  assert.strictEqual(posts.filter(p => /Snow report/.test(p.content)).length, 1);
  assert.match(out, /errors: none/);
});

test('a warning that misses the weekend is left out of the weekend section; other days have no section', () => {
  // starts 9 days out: after the coming Sunday whatever day this runs (unit tests in weekend.test.js cover the edges)
  const { delivered } = live({ FAKE_SNOW_MM: '30', FAKE_NWS_ALERT: 'High Wind Watch', FAKE_NWS_ALERT_ONSET_H: '216', FAKE_NWS_ALERT_ENDS_H: '240' }, { args: ['--report'], cfg: { weekendOutlookDays: [todayDow()] } });
  const report = delivered.find(c => /Snow report – /.test(c)) || '';
  assert.match(report, /\n⚠️ \*\*High Wind Watch\*\* until /, 'still in the header, as before');
  assert.doesNotMatch(report, /Weekend warnings/);
  assert.match(report, /\*\*This weekend – /);
  const other = live({ FAKE_SNOW_MM: '30' }, { args: ['--report'], cfg: { weekendOutlookDays: [(todayDow() + 1) % 7, (todayDow() + 2) % 7] } });
  const plain = other.delivered.find(c => /Snow report – /.test(c));
  assert.ok(plain, other.out);
  assert.doesNotMatch(plain, /This weekend/);
  assert.match(plain, /\*\*Weekend pick:\*\* .+ Sat\+Sun/);
});

test('17 mountains on a weekend-outlook day: the section rides whole in one message, every message under the limit', () => {
  const { code, out, delivered } = live({ FAKE_SNOW_MM: '30', FAKE_NWS_ALERT: 'Winter Storm Warning', FAKE_NWS_ALERT_ENDS_H: '400' }, { args: ['--report'], cfg: { ...ALL, weekendOutlookDays: [todayDow()] } });
  assert.strictEqual(code, 0, out);
  assert.match(out, /forecasts: 17\/17 mountains/);
  const msgs = reportParts(delivered);
  assert.ok(msgs.length >= 2, `split into ${msgs.length} message(s)`);
  for (const m of msgs) assert.ok(m.length <= 1990, `message of ${m.length} chars`);
  const holder = msgs.filter(m => /This weekend/.test(m));
  assert.strictEqual(holder.length, 1);
  assert.match(holder[0], /\*\*This weekend – .+\*\*\n\*\*Sat:\*\* .+\n\*\*Sun:\*\* .+\n⚠️ \*\*Weekend warnings:\*\* .+\(all your mountains\)\n\*\*Verdict:\*\* .+ looks best: .+/);
  assert.ok(msgs.indexOf(holder[0]) >= msgs.length - 2, 'down by the summary');
  assert.match(msgs[msgs.length - 1], /\*\*Best day to go:\*\* /);
});

// ---------- evening "powder tomorrow" heads-up (tonight.js) ----------
const EVENING = () => new Date(Date.parse(at(19)) + 30 * 60e3).toISOString();   // 7:30 PM Mountain time
// 70 mm / 6 h ≈ 11" a ski day; storm alerts off (thresholds out of reach) so whichever weekday the suite runs on,
// nothing else posts and no Saturday weekend alert covers tomorrow
const HU = { eveningHeadsUp: { from: 19, inches: 6 }, thresholds: { bigWeekendInches: 99, majorWeekdayInches: 99, reAlertInches: 4, powderDayInches: 6 } };

test('evening heads-up: from 7 PM, tomorrow\'s best mountain with the others and conditions, once per ski day', () => {
  const tomorrow = addDays(today(), 1);
  const first = live({ FAKE_SNOW_MM: '70', FAKE_NEW_IN: '0', FAKE_NOW: EVENING(), FAKE_SLR: '18' }, { cfg: HU });
  assert.strictEqual(first.code, 0, first.out);
  assert.strictEqual(first.delivered.length, 1, first.out);
  const lines = first.delivered[0].split('\n');
  assert.match(lines[0], /^🌙 \*\*Powder tomorrow – [A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2} – Winter Park 11"\*\*$/);
  assert.match(lines[1], /^\*\*NWS forecast, 6 PM tonight to 6 PM tomorrow:\*\* Winter Park 11" · \S.+ 11" · .+ 11"/);
  assert.match(lines[2], /^\*\*Conditions at Winter Park \(lift hours\):\*\* 18°F, gusts 12 mph, light dry snow$/);
  assert.strictEqual(lines[lines.length - 1], '_The snow stakes are checked overnight: if 6"+ lands, a POWDER DAY post follows as soon as it does._', 'test config has no quiet hours');
  assert.deepStrictEqual(first.state.headsUp, { day: tomorrow, top: 'Winter Park', in: 11 });
  const again = live({ FAKE_SNOW_MM: '70', FAKE_NEW_IN: '0', FAKE_NOW: EVENING() }, { cfg: HU, seed: fresh({ headsUp: first.state.headsUp }) });
  assert.strictEqual(again.delivered.length, 0, 'not twice for the same day');
});

test('evening heads-up: not before 7 PM, not under the threshold, not in quiet hours; carries NWS warnings', () => {
  assert.strictEqual(live({ FAKE_SNOW_MM: '70', FAKE_NOW: at(15) }, { cfg: HU }).delivered.length, 0, '3 PM');
  const light = live({ FAKE_SNOW_MM: '30', FAKE_NOW: EVENING() }, { cfg: HU });   // ≈ 4.7"
  assert.strictEqual(light.delivered.length, 0, light.out);
  assert.strictEqual(light.state.headsUp, undefined, 'a later run can still post if the forecast grows');
  const quiet = live({ FAKE_SNOW_MM: '70', FAKE_NOW: EVENING() }, { cfg: { ...HU, quietHours: { forecastFrom: 19, forecastTo: 6, powderDayFrom: 22, powderDayTo: 4.5 } } });
  assert.strictEqual(quiet.delivered.length, 0, 'forecast quiet hours win');
  const off = live({ FAKE_SNOW_MM: '70', FAKE_NOW: EVENING() }, { cfg: { ...HU, eveningHeadsUp: null } });
  assert.strictEqual(off.delivered.length, 0, 'eveningHeadsUp: null turns it off');
  const warned = live({ FAKE_SNOW_MM: '70', FAKE_NOW: EVENING(), FAKE_NWS_ALERT: 'Winter Storm Warning' },
    { cfg: { ...HU, quietHours: { forecastFrom: 22, forecastTo: 6, powderDayFrom: 22, powderDayTo: 4.5 } } });
  assert.match(warned.delivered[0] || '', /\n⚠️ \*\*Winter Storm Warning\*\* until .+\n_The snow stakes .+ follows around 4:30 AM\._$/, warned.out);
});

test('evening heads-up: Discord down is retried next run; a storm alert for tomorrow sent within 3 hours stands in for it', () => {
  const down = live({ FAKE_SNOW_MM: '70', FAKE_NOW: EVENING(), FAKE_DISCORD_FAIL: 'always' }, { cfg: HU });
  assert.strictEqual(down.code, 0, down.out);
  assert.strictEqual(down.state.headsUp, undefined);
  assert.match(down.out, /heads-up not delivered – retrying next run/);
  const tomorrow = addDays(today(), 1), alerted = new Date(Date.parse(EVENING()) - 3600e3).toISOString();
  const told = live({ FAKE_SNOW_MM: '70', FAKE_NOW: EVENING() }, { cfg: HU, seed: fresh({ alerts: { [tomorrow]: { in: 13, at: alerted } } }) });
  assert.strictEqual(told.delivered.length, 0, told.out);
  assert.strictEqual(told.state.headsUp.folded, true);
  const old = new Date(Date.parse(EVENING()) - 20 * 3600e3).toISOString();
  assert.strictEqual(live({ FAKE_SNOW_MM: '70', FAKE_NOW: EVENING() }, { cfg: HU, seed: fresh({ alerts: { [tomorrow]: { in: 13, at: old } } }) }).delivered.length, 1, 'an alert from this morning doesn\'t');
});
