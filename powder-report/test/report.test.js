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
