'use strict';
// Dec 20 2026: My Life for Windows crashed on launch, "Cannot find module './glance'": glance.js was not in
// package.json build.files. These hold the package check (scripts/pkgcheck.js) and the start-up rescue (rescue.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const check = require('../scripts/pkgcheck');

const APP = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8'));

function tmpApp(files) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pkgcheck-'));
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(d, rel)), { recursive: true });
    fs.writeFileSync(path.join(d, rel), typeof body === 'string' ? body : JSON.stringify(body));
  }
  return d;
}

test('the real app: every file it loads is packaged, glance.js included', () => {
  const { problems, reached } = check.checkSource(APP);
  assert.deepStrictEqual(problems, []);
  for (const f of ['boot.js', 'rescue.js', 'main.js', 'glance.js', 'selfupdate.js', 'lite.js', 'menus.js', 'calendar.js', 'preload.js',
    'renderer/index.html', 'renderer/setup.html', 'renderer/theme.js', 'build/tray.png', 'build/icon.ico']) assert.ok(reached.includes(f), `${f} is followed`);
  assert.strictEqual(pkg.main, 'boot.js');
  assert.strictEqual(pkg.build.afterPack, 'scripts/after-pack.js');
});

test('the Dec 18-20 package.json (files listed by name, no glance.js) is caught, naming glance.js', () => {
  const old = { ...pkg, main: 'main.js', build: { ...pkg.build, files: ['main.js', 'preload.js', 'calendar.js', 'selfupdate.js', 'lite.js', 'menus.js', 'renderer/**', 'build/**'] } };
  const d = tmpApp({ 'package.json': old, 'main.js': 'const lite = require("./lite");\nconst glance = require("./glance");\nrequire("./selfupdate");', 'lite.js': '', 'glance.js': '', 'selfupdate.js': '' });
  const { problems } = check.checkSource(d);
  assert.strictEqual(problems.length, 1);
  assert.match(problems[0], /^glance\.js is loaded by the app but is not in package\.json build\.files/);
});

test('modules required by modules, folders with index.js, and comments', () => {
  const d = tmpApp({
    'package.json': { main: 'main.js', build: { files: ['main.js', 'lib/**'] } },
    'main.js': '// require("./commented-out")\n/* require("./also-not") */\nrequire("./lib");',
    'lib/index.js': 'module.exports = require("../helper.js");',
    'helper.js': 'require("./deep")', 'deep.js': '',
  });
  const { problems, reached } = check.checkSource(d);
  assert.deepStrictEqual(reached, ['deep.js', 'helper.js', 'lib/index.js', 'main.js']);
  assert.deepStrictEqual(problems.sort(), [
    'deep.js is loaded by the app but is not in package.json build.files, so the installed app would not have it',
    'helper.js is loaded by the app but is not in package.json build.files, so the installed app would not have it',
  ]);
});

test('a file that does not exist, a page script, an icon picked per platform', () => {
  const d = tmpApp({
    'package.json': { main: 'main.js', build: { files: ['*.js', 'renderer/**', 'build/**'] } },
    'main.js': 'require("./gone");\nwin.loadFile(path.join(__dirname, "renderer", "index.html"));\nicon: path.join(__dirname, "build", process.platform === "win32" ? "icon.ico" : "icon.png")',
    'renderer/index.html': '<!-- <script src="old.js"></script> --><link rel="stylesheet" href="app.css"><script src="app.js?v=2"></script><script src="https://cdn.example/x.js"></script><img src="data:image/png;base64,AA">',
    'renderer/app.js': '', 'build/icon.ico': '',
  });
  const { problems, reached } = check.checkSource(d);
  assert.ok(reached.includes('renderer/app.js') && reached.includes('build/icon.ico'));
  assert.deepStrictEqual(problems.sort(), [
    'main.js loads ./gone, but gone does not exist',
    'main.js loads build/icon.png, but build/icon.png does not exist',
    'renderer/index.html loads app.css, but renderer/app.css does not exist',
  ]);
});

test('packages: devDependencies are not packaged, builtins and electron are always there', () => {
  const d = tmpApp({
    'package.json': { main: 'main.js', dependencies: { 'electron-updater': '1' }, devDependencies: { electron: '1', playwright: '1' } },
    'main.js': 'require("electron"); require("node:fs"); require("path"); require("electron-updater/out/x"); require("playwright"); require("@scope/thing/sub");',
  });
  assert.deepStrictEqual(check.checkSource(d).problems, [
    'main.js requires "playwright", which is only a devDependency (not packaged)',
    'main.js requires "@scope/thing", which is not in dependencies',
  ]);
});

test('files patterns behave like electron-builder: *, **, folders, !excludes, last match wins', () => {
  const f = ['*.js', 'renderer/**', '!renderer/**/*.map', 'build/icon.{ico,png}', 'docs'];
  assert.ok(check.isPacked('glance.js', f));
  assert.ok(!check.isPacked('scripts/pkgcheck.js', f), '*.js is the top folder only');
  assert.ok(check.isPacked('renderer/a/b.css', f));
  assert.ok(!check.isPacked('renderer/a/b.js.map', f));
  assert.ok(check.isPacked('build/icon.png', f) && !check.isPacked('build/tray.png', f));
  assert.ok(check.isPacked('docs/x.md', f));
  assert.ok(check.isPacked('package.json', ['main.js']));
});

test('after the build: the packed app.asar is read and a missing file stops the build', async () => {
  const asar = require('@electron/asar');
  const make = async (files) => {
    const src = tmpApp(files);
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'pkgout-'));
    fs.mkdirSync(path.join(out, 'resources'));
    await asar.createPackage(src, path.join(out, 'resources', 'app.asar'));
    return { appOutDir: out, electronPlatformName: 'win32', packager: { appInfo: { productFilename: 'My Life' } } };
  };
  const good = await make({ 'package.json': { main: 'boot.js' }, 'boot.js': 'require("./main")', 'main.js': 'require("./glance"); require("electron-updater")', 'glance.js': '', 'node_modules/electron-updater/package.json': { main: 'x.js' } });
  await check.afterPack(good);
  const bad = await make({ 'package.json': { main: 'boot.js' }, 'boot.js': 'require("./main")', 'main.js': 'require("./glance"); require("electron-updater")' });
  await assert.rejects(check.afterPack(bad), (e) => {
    assert.match(e.message, /main\.js loads \.\/glance, but glance is not in the package/);
    assert.match(e.message, /node_modules\/electron-updater is not in the package/);
    return true;
  });
});

test('the build runs the check: afterPack points at a hook that calls pkgcheck', () => {
  const hook = require('../scripts/after-pack.js');
  assert.strictEqual(typeof hook.default, 'function');
  assert.match(fs.readFileSync(path.join(APP, 'scripts', 'after-pack.js'), 'utf8'), /pkgcheck"\)\.afterPack\(context\)/);
  assert.match(pkg.scripts.test, /^node scripts\/pkgcheck\.js && /);
});

test('"pkgcheck": { "devOnly" } skips flag-only test scripts, before and after the build', async () => {
  const files = {
    'package.json': { main: 'main.js', build: { files: ['main.js'] }, pkgcheck: { devOnly: ['scripts/**'] } },
    'main.js': 'if (process.env.SHOTS) require("./scripts/shots");\nrequire("./real");',
    'scripts/shots.js': 'require("./fake")', 'real.js': '',
  };
  const d = tmpApp(files);
  assert.deepStrictEqual(check.checkSource(d).problems, ['real.js is loaded by the app but is not in package.json build.files, so the installed app would not have it']);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'pkgdev-'));
  const app = path.join(out, 'resources', 'app');
  fs.mkdirSync(app, { recursive: true });
  fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ main: 'main.js' })); // electron-builder may drop custom keys
  fs.writeFileSync(path.join(app, 'main.js'), files['main.js']);
  fs.writeFileSync(path.join(app, 'real.js'), '');
  await check.afterPack({ appOutDir: out, electronPlatformName: 'win32', packager: { projectDir: d } });
  await assert.rejects(check.afterPack({ appOutDir: out, electronPlatformName: 'win32', packager: { projectDir: out } }), /scripts\/shots is not in the package/);
});
