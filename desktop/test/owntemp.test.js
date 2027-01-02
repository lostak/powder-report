'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const HELPER = path.join(__dirname, 'helpers', 'owntemp.js');
const { ownTemp } = require(HELPER);

test('a run leaves nothing in the temp folder, takes yesterday\'s leftovers and touches nothing else', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'base-')), make = (n, h) => { const d = path.join(base, n); fs.mkdirSync(d); fs.writeFileSync(path.join(d, 'x'), 'x'); const t = (Date.now() - h * 3600e3) / 1000; fs.utimesSync(d, t, t); };
  make('mylife-tests-old', 30); make('mylife-tests-running', 2); make('his-folder', 900);
  const env = { ...process.env, TMP: base, TEMP: base, TMPDIR: base };
  delete env.MYLIFE_TEST_TMP; delete env.NODE_TEST_CONTEXT;
  const inside = execFileSync(process.execPath, ['--require', HELPER, '-e', "const fs=require('fs'),os=require('os'),p=require('path');fs.writeFileSync(p.join(fs.mkdtempSync(p.join(os.tmpdir(),'t-')),'f'),'1');console.log(os.tmpdir())"], { env, encoding: 'utf8' }).trim();
  assert.strictEqual(path.dirname(inside), base, 'the test wrote into the run\'s own folder');
  assert.deepStrictEqual(fs.readdirSync(base).sort(), ['his-folder', 'mylife-tests-running']);
});

test('a file the run starts uses the run\'s folder and leaves it to the run', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'run-'));
  assert.strictEqual(ownTemp({ MYLIFE_TEST_TMP: dir }), null);
  assert.ok(fs.existsSync(dir));
});
