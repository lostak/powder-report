// End to end: report.js against canned data (test/fake-fetch.js), in a temp folder, with --dry so nothing is posted.
'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
const SRC = path.join(__dirname, '..');

function run(env, args = ['--dry'], seedState) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'powder-'));
  for (const f of fs.readdirSync(SRC).filter(f => f.endsWith('.js'))) fs.copyFileSync(path.join(SRC, f), path.join(dir, f));
  if (seedState) { fs.mkdirSync(path.join(dir, 'state')); fs.writeFileSync(path.join(dir, 'state', 'state.json'), JSON.stringify(seedState)); }
  const cfg = JSON.parse(fs.readFileSync(path.join(SRC, 'mountains.json'), 'utf8'));
  cfg.quietHours = { forecastFrom: 0, forecastTo: 0, powderDayFrom: 0, powderDayTo: 0 };   // never quiet, so the test doesn't depend on the clock
  fs.writeFileSync(path.join(dir, 'mountains.json'), JSON.stringify(cfg));
  const r = spawnSync(process.execPath, ['--require', path.join(__dirname, 'fake-fetch.js'), 'report.js', ...args],
    { cwd: dir, encoding: 'utf8', env: { ...process.env, GCAL_SA_KEY: '', DISCORD_WEBHOOK_URL: '', RETRY_BASE_MS: '0', ...env } });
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
  const { out, code, state } = run({ FAKE_SNOW_MM: '30', FAKE_NEW_IN: '9' });   // 30 mm/6 h ≈ 4.7"/day, ~9" Sat+Sun; 9" overnight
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
  const { out, code } = run({ FAKE_SNOW_MM: '30', FAKE_DOWN: '39.487' }, ['--dry', '--report']);   // Copper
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
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Denver' });
const fresh = (extra = {}) => ({ grid: {}, alerts: {}, powderDays: {}, snotel: null, lastReport: today(), ...extra });   // daily report already out
function live(env, { args = [], seed = fresh() } = {}) {
  const logFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'posts-')), 'posts.jsonl');
  const r = run({ DISCORD_WEBHOOK_URL: 'https://discord.test/api/webhooks/1/SECRET', FAKE_POST_LOG: logFile, ...env }, args, seed);
  const posts = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
  fs.rmSync(path.dirname(logFile), { recursive: true, force: true });
  return { ...r, posts, delivered: posts.filter(p => p.status < 300).map(p => p.content) };
}
const STORM = { FAKE_SNOW_MM: '30', FAKE_NEW_IN: '9' };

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
  const yesterday = new Date(Date.now() - 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Denver' });
  const days = [...Array(8)].map((_, i) => new Date(Date.now() + (i - 1) * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Denver' }));
  const quiet = Object.fromEntries(days.map(d => [d, 0]));
  const seed = fresh({ lastReport: yesterday, reportFc: { date: yesterday, fc: { 'Winter Park': quiet, Copper: quiet } } });
  const { code, out, state, delivered } = live({ FAKE_SNOW_MM: '30' }, { seed });   // ~4.7"/day now, nothing yesterday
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
