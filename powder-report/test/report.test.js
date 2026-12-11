// End to end: report.js against canned data (test/fake-fetch.js), in a temp folder, with --dry so nothing is posted.
'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
const SRC = path.join(__dirname, '..');

function run(env, args = ['--dry']) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'powder-'));
  for (const f of ['report.js', 'snow.js', 'base.js', 'gcal.js']) fs.copyFileSync(path.join(SRC, f), path.join(dir, f));
  const cfg = JSON.parse(fs.readFileSync(path.join(SRC, 'mountains.json'), 'utf8'));
  cfg.quietHours = { forecastFrom: 0, forecastTo: 0, powderDayFrom: 0, powderDayTo: 0 };   // never quiet, so the test doesn't depend on the clock
  fs.writeFileSync(path.join(dir, 'mountains.json'), JSON.stringify(cfg));
  const r = spawnSync(process.execPath, ['--require', path.join(__dirname, 'fake-fetch.js'), 'report.js', ...args],
    { cwd: dir, encoding: 'utf8', env: { ...process.env, GCAL_SA_KEY: '', DISCORD_WEBHOOK_URL: '', ...env } });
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
