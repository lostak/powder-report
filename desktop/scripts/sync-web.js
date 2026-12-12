// Copies the shared My Life page (every file in ../web: index.html, life-ext.js, bets-ext.js, the css/js add-ons)
// into the desktop app's renderer/. Runs by itself before `npm start` and `npm run dist` (prestart/predist), and in
// scripts/publish-update.sh, so a build always has the current web screens.
//   node scripts/sync-web.js           copy
//   node scripts/sync-web.js --check   copy nothing; list the files that differ and exit 1 if any do
// Outside this repo (the powder-report build branch carries only desktop/) there is no ../web: it does nothing.
'use strict';
const fs = require('node:fs'), path = require('node:path');
const WEB = path.join(__dirname, '..', '..', 'web'), OUT = path.join(__dirname, '..', 'renderer');

function webFiles() {
  return fs.readdirSync(WEB, { withFileTypes: true }).filter(d => d.isFile() && !d.name.startsWith('.')).map(d => d.name).sort();
}
function stale() {
  return webFiles().filter(f => { const o = path.join(OUT, f); return !fs.existsSync(o) || !fs.readFileSync(o).equals(fs.readFileSync(path.join(WEB, f))); });
}

if (require.main === module) {
  if (!fs.existsSync(path.join(WEB, 'index.html'))) { console.log('no ../web here; renderer/ is used as is'); process.exit(0); }
  if (process.argv.includes('--check')) {
    const s = stale();
    if (s.length) { console.error(`renderer/ is out of date with web/: ${s.join(', ')}. Run: node desktop/scripts/sync-web.js`); process.exit(1); }
    console.log('renderer/ matches web/');
  } else {
    fs.mkdirSync(OUT, { recursive: true });
    for (const f of webFiles()) { fs.copyFileSync(path.join(WEB, f), path.join(OUT, f)); console.log(`Copied web/${f} → renderer/${f}`); }
  }
}
module.exports = { webFiles, stale, WEB, OUT };
