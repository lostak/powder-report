'use strict';
// Loaded before the tests (npm test): every folder a test makes goes into one folder of this run, and that one goes when the
// run is over. About 20 folders a run stayed on the desktop's E: drive (found Jan 1 2027). The run's first process makes the
// folder; the test files it starts find it in their environment. What a run that was cut short left, a later one takes a day on.
const fs = require('fs');
const os = require('os');
const path = require('path');
const MARK = 'mylife-tests-';
const DAY = 24 * 3600e3;

function ownTemp(env = process.env, base = os.tmpdir(), now = Date.now()) {
  if (env.MYLIFE_TEST_TMP && fs.existsSync(env.MYLIFE_TEST_TMP)) return null;
  const gone = (dir) => { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* a program still holds a file: a later run takes it */ } };
  let old = []; try { old = fs.readdirSync(base).filter((n) => n.startsWith(MARK)); } catch { /* no such folder yet */ }
  for (const n of old) { try { if (now - fs.statSync(path.join(base, n)).mtimeMs > DAY) gone(path.join(base, n)); } catch { /* another run took it */ } }
  fs.mkdirSync(base, { recursive: true });
  const dir = fs.mkdtempSync(path.join(base, MARK));
  env.MYLIFE_TEST_TMP = env.TMP = env.TEMP = env.TMPDIR = dir;
  return { dir, clean: () => gone(dir) };
}
const mine = ownTemp();
if (mine) process.on('exit', mine.clean);

module.exports = { ownTemp };
