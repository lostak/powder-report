// Powder report. Every run: (1) 7-day snowfall forecast per mountain from the National Weather Service grid,
// (2) overnight new snow from the nearest SNOTEL station (USDA), and posts urgent Discord alerts when thresholds hit.
// Read-only public data, no keys. State (what was already alerted) lives in state/state.json.
const fs = require('fs');
const cfg = JSON.parse(fs.readFileSync('mountains.json', 'utf8'));
const STATE = 'state/state.json';
const DRY = process.argv.includes('--dry');
const REPORT = process.argv.includes('--report');   // post the full snow report (every mountain, 7 days + overnight) regardless of thresholds
const DEBUG = process.argv.includes('--debug') || process.env.DEBUG === '1';
const TZ = cfg.timezone || 'America/Denver';
const T = cfg.thresholds, Q = cfg.quietHours;
const UA = 'powder-report (github.com/lostak/powder-report)';
const log = (...a) => console.log(...a);
const dbg = (...a) => { if (DEBUG) console.log('  [debug]', ...a); };
const state = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : { grid: {}, alerts: {}, powderDays: {}, snotel: null };

const gcal = require('./gcal');
const Snow = require('./snow');
const Format = require('./format');   // the full snow report text
const Season = require('./season');   // snowpack vs normal and the weekly forecast check (SNOTEL daily)
const Alerts = require('./alerts');   // NWS winter storm / wind / avalanche warnings for the report and powder-day post
const Weekend = require('./weekend');   // "This weekend" section, Thursday and Friday reports
const Tonight = require('./tonight');   // evening "powder tomorrow" heads-up
const Today = require('./today');   // "Today": where the fresh snow is this morning, in the report's summary
const Base = require('./base');   // resort-reported base depth (skiresort.info), cached 3 h   // Bradley's calendar: PASSES/MOUNTAINS from "Personal: life settings"; alert events for the app and morning brief
let mountains = cfg.mountains.filter(m => (cfg.passes || []).includes(m.pass) || (cfg.extra || []).includes(m.name));
const calEvent = async (summary, description) => { if (DRY || !gcal.ready) return; try { await gcal.insert({ summary, description, when: gcal.nextQuarter() }); } catch (e) { log('Calendar event failed: ' + e.message.slice(0, 120)); } };
const localParts = (d = new Date()) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' }).formatToParts(d).map(x => [x.type, x.value])); return { date: `${p.year}-${p.month}-${p.day}`, hour: +p.hour + (+p.minute) / 60, weekday: p.weekday }; };
const now = localParts();
const addDays = (dateStr, n) => { const d = new Date(dateStr + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dow = dateStr => new Date(dateStr + 'T12:00:00Z').getUTCDay();
const nice = dateStr => new Date(dateStr + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const inQuiet = (from, to) => (from > to) ? (now.hour >= from || now.hour < to) : (now.hour >= from && now.hour < to);
const rnd = x => Math.round(x * 10) / 10;

const Net = require('./net');   // retries 5xx / 429 / timeouts with a short backoff
const Discord = require('./discord');   // *bold* → **bold**, long posts split into several messages
const getJSON = (url, headers = {}) => Net.getJSON(url, { headers: { 'User-Agent': UA, Accept: 'application/json, application/geo+json', ...headers } });

// ---------- NWS forecast: inches per "ski day" (snow from 6 PM the evening before through 6 PM) ----------
async function forecastFor(m) {
  const key = `${m.lat},${m.lng}`;
  const resolve = async () => { const pt = await getJSON(`https://api.weather.gov/points/${m.lat},${m.lng}`); state.grid[key] = pt.properties.forecastGridData; };
  const cached = !!state.grid[key];
  if (!cached) await resolve();
  let g;
  try { g = await getJSON(state.grid[key]); } catch (e) {
    // NWS occasionally re-maps its grids; a cached gridpoint URL then answers 404. Look the point up again, once.
    if (!cached || !(e.status >= 400 && e.status < 500)) throw e;
    dbg(`${m.name}: cached grid ${e.message} – looking it up again`);
    await resolve();
    g = await getJSON(state.grid[key]);
  }
  return { days: Snow.skiDays((g.properties.snowfallAmount && g.properties.snowfallAmount.values) || [], TZ), wx: Snow.dayWeather(g.properties, TZ) };
}

// ---------- SNOTEL: overnight new snow = rise in snow depth over the last 24 h (and 72 h) at the nearest station ----------
const miles = (a, b) => { const r = Math.PI / 180, dl = (b.lng - a.lng) * r * Math.cos((a.lat + b.lat) / 2 * r), dp = (b.lat - a.lat) * r; return 3959 * Math.sqrt(dl * dl + dp * dp); };
async function snotelStations() {
  if (state.snotel && Date.now() - state.snotel.at < 30 * 864e5) return state.snotel.list;
  const list = await getJSON('https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/stations?stationTriplets=*:CO:SNTL&activeOnly=true');
  state.snotel = { at: Date.now(), list: list.map(s => ({ id: s.stationTriplet, name: s.name, lat: s.latitude, lng: s.longitude, elev: s.elevation })) };
  return state.snotel.list;
}
// the nearest SNOTEL station within 15 miles of each mountain: { name: { s: station, d: miles } }
async function nearestStations(ms) {
  const stations = await snotelStations();
  const pick = {};
  for (const m of ms) { const best = stations.map(s => ({ s, d: miles(m, s) })).sort((a, b) => a.d - b.d)[0]; if (best && best.d <= 15) pick[m.name] = best; }
  return pick;
}
async function overnightSnow(ms) {
  const pick = await nearestStations(ms);
  const ids = [...new Set(Object.values(pick).map(x => x.s.id))];
  if (!ids.length) return {};
  // 72 h for the 3-day total plus slack: AWDB reads these UTC times as the station's local time (7 h earlier in winter) and
  // the latest reading lags an hour or two, so 80 h only reached back 71 h live (and the old 30 h never reached a full day)
  const end = new Date(), begin = new Date(end.getTime() - 96 * 3600e3);
  const f = d => d.toISOString().slice(0, 16).replace('T', ' ');
  const data = await getJSON(`https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/data?stationTriplets=${encodeURIComponent(ids.join(','))}&elements=SNWD&duration=HOURLY&beginDate=${encodeURIComponent(f(begin))}&endDate=${encodeURIComponent(f(end))}&periodRef=END`);
  const depth = {};
  for (const row of data) for (const el of row.data || []) {
    const n = Snow.newSnow(el.values);
    if (n) depth[row.stationTriplet] = n;
  }
  const out = {};
  for (const [name, { s, d }] of Object.entries(pick)) if (depth[s.id]) out[name] = { ...depth[s.id], station: s.name, miles: Math.round(d) };
  return out;
}

// ---------- SNOTEL daily (season.js): snowpack vs normal, and on the check day how last week's forecast did ----------
// A SNOTEL answer with no usable snow water medians is named in `errors` (it means the response changed shape).
async function seasonLines(ms, checkDay, errors = []) {
  const near = await nearestStations(ms), pick = Object.fromEntries(Object.entries(near).map(([n, x]) => [n, x.s.id]));
  const ids = [...new Set(Object.values(pick))];
  if (!ids.length) return [];
  const rows = await getJSON(`https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/data?stationTriplets=${encodeURIComponent(ids.join(','))}&elements=WTEQ,SNWD&duration=DAILY&beginDate=${addDays(now.date, -9)}&endDate=${now.date}&centralTendencyType=MEDIAN`);
  const data = Season.byStation(rows), line = Season.snowpackLine(pick, data), gap = line ? '' : Season.snowpackGap(pick, data);
  if (gap) errors.push(`SNOTEL snowpack: ${gap}`);
  dbg(`SNOTEL daily: ${Object.keys(data).length} station(s); ${line || gap || 'no snowpack line (stakes bare or medians under 0.5")'}`);
  return [line, dow(now.date) === checkDay ? Season.forecastCheck(now.date, state.dayAhead, pick, data) : ''].filter(Boolean);
}

// Post to Discord (DISCORD_WEBHOOK_URL). *bold* becomes Discord **bold**. (Slack was retired Nov 9, 2026.)
// `text` is a string or an array of parts (see discord.js): a post over Discord's limit goes out as several messages,
// in order, split between parts / lines – never mid-line – so nothing at the bottom is cut off.
// Retries 429 (honoring Discord's Retry-After), 5xx and timeouts. Never throws: a post that still fails is logged and
// returns false, so the caller leaves that alert unmarked (the next run, 5 minutes later, tries again) and the rest of
// the run — other alerts, the state file — still goes through. true only once every message of the post is accepted.
const postErrors = [];
async function discord(text) {
  const parts = [].concat(text), msgs = Discord.messages(parts);
  if (DRY) { log(`  (dry) would post${msgs.length > 1 ? ` as ${msgs.length} Discord messages` : ''}:\n` + parts.join('\n').split('\n').map(l => '    ' + l).join('\n')); return true; }
  const url = process.env.DISCORD_WEBHOOK_URL;
  for (let i = 0; i < msgs.length; i++) {
    try {
      if (!url) throw new Error('DISCORD_WEBHOOK_URL not set');
      await Net.request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: msgs[i] }) });
    } catch (e) {
      const msg = String(e.message).replace(/https:\/\/\S+/g, 'webhook');   // never log the webhook URL (it is the secret)
      postErrors.push(`Discord: ${msg.slice(0, 80)}`);
      log(`Discord post failed (${msg.slice(0, 80)})${msgs.length > 1 ? ` at message ${i + 1}/${msgs.length}` : ''}: ${parts[0].split('\n')[0].slice(0, 80)}`);
      return false;   // stop here so the messages never arrive out of order; the whole post is retried next run
    }
  }
  return true;
}

(async () => {
  const errors = [], summary = [];
  if (gcal.ready) {   // app Settings → which mountains: PASSES line (ikon/epic/local/all) and/or MOUNTAINS line (names)
    try {
      const st = await gcal.findByTitle('Personal: life settings', 'life settings', { back: 730 });
      const d = st ? st.description || '' : '';
      const passes = ((d.match(/^\s*PASSES:\s*(.+)$/m) || [])[1] || '').toLowerCase();
      const names = ((d.match(/^\s*MOUNTAINS:\s*(.+)$/m) || [])[1] || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
      const byPass = passes ? cfg.mountains.filter(m => passes.includes('all') || passes.includes(m.pass)) : [];
      const byName = names.length ? cfg.mountains.filter(m => names.some(n => m.name.toLowerCase().includes(n) || n.includes(m.name.toLowerCase()) || (m.aliases || []).some(a => n.includes(a)))) : [];
      const chosen = [...new Map([...byPass, ...byName].map(m => [m.name, m])).values()];
      if (chosen.length) { mountains = chosen; log(`Mountains from calendar settings (${passes || 'passes unset'}): ${mountains.map(m => m.name).join(', ')}`); }
      const missing = names.filter(n => !cfg.mountains.some(m => m.name.toLowerCase().includes(n) || n.includes(m.name.toLowerCase()) || (m.aliases || []).some(a => n.includes(a))));
      if (missing.length) log('No forecast point configured for: ' + missing.join(', '));
    } catch (e) { log('Calendar settings read failed: ' + e.message.slice(0, 120)); }
  }
  // 1) forecasts
  const fc = {}, wx = {};   // wx: lift-hours temperature / gusts and snow-to-liquid per day (snow.dayWeather)
  for (const m of mountains) { try { ({ days: fc[m.name], wx: wx[m.name] } = await forecastFor(m)); } catch (e) { errors.push(`${m.name} forecast: ${e.message.slice(0, 80)}`); } }
  // NWS warnings (winter storm, high wind, avalanche…): read at most once a run, and only when something posts
  let warned = null;
  const warnings = async () => {
    if (!warned) {
      warned = { lines: [], list: [] };
      try {
        const { list, failed } = await Alerts.active(mountains, getJSON);
        warned.list = list;
        warned.lines = Alerts.lines(list, { TZ, allNames: mountains.map(m => m.name) });
        if (failed.length) errors.push(`NWS warnings: ${failed.map(f => f.name).join(', ')} ${failed[0].error.slice(0, 60)}`);
        dbg(`NWS warnings: ${list.map(a => `${a.event} (${a.names.join(', ')})`).join('; ') || 'none'}`);
      } catch (e) { errors.push(`NWS warnings: ${e.message.slice(0, 80)}`); }
    }
    return warned.lines;
  };
  const horizon = [...Array(8)].map((_, i) => addDays(now.date, i));
  const line = m => horizon.map(d => `${nice(d).slice(0, 3)} ${rnd(fc[m.name]?.[d] || 0)}`).join(' · ');
  for (const m of mountains) if (fc[m.name]) dbg(`${m.name}: ${line(m)}`);
  // the coming weekend (today if Sat/Sun counts as "this weekend")
  const sat = horizon.find(d => dow(d) === 6) || addDays(now.date, 7 - ((dow(now.date) + 1) % 7)), sun = addDays(sat, 1);
  const storms = []; // { key, label, best:{name,in}, perMountain:{} }
  const wk = {}; for (const m of mountains) if (fc[m.name]) wk[m.name] = (fc[m.name][sat] || 0) + (fc[m.name][sun] || 0);
  const wkBest = Object.entries(wk).sort((a, b) => b[1] - a[1])[0];
  if (wkBest && wkBest[1] >= T.bigWeekendInches) storms.push({ key: sat, days: [sat, sun], label: `${nice(sat)} weekend`, best: { name: wkBest[0], in: wkBest[1] }, per: wk });
  for (const d of horizon.slice(0, 8)) {
    if (dow(d) === 0 || dow(d) === 6) continue;
    const per = {}; for (const m of mountains) if (fc[m.name]) per[m.name] = fc[m.name][d] || 0;
    const best = Object.entries(per).sort((a, b) => b[1] - a[1])[0];
    if (best && best[1] >= T.majorWeekdayInches) storms.push({ key: d, days: [d], label: nice(d), best: { name: best[0], in: best[1] }, per });
  }
  for (const k of Object.keys(state.alerts)) if (k < addDays(now.date, -1)) delete state.alerts[k];
  for (const s of storms) {
    const prev = state.alerts[s.key];
    if (prev && s.best.in < prev.in + T.reAlertInches) continue;
    if (inQuiet(Q.forecastFrom, Q.forecastTo)) { summary.push(`holding forecast alert for ${s.label} until morning`); continue; }
    const rows = Object.entries(s.per).filter(([, v]) => v >= 1).sort((a, b) => b[1] - a[1]).map(([n, v]) => `${n} ${rnd(v)}"`).join(' · ');
    const cond = Format.conditions(Format.mergeWx(s.days.map(d => wx[s.best.name] && wx[s.best.name][d])));
    if (!await discord(`🚨 *POWDER ${prev ? 'UPDATE' : 'ALERT'} – ${s.label} – ${s.best.name} ${Math.round(s.best.in)}"*\n*Forecast (NWS):* ${rows}${cond ? `\n*Conditions at ${s.best.name}:* ${cond}` : ''}\n_Overnight snow counts toward the next day. Check the resort report the morning of._`)) { summary.push(`forecast alert for ${s.label} not delivered – retrying next run`); continue; }
    state.alerts[s.key] = { in: s.best.in, at: new Date().toISOString() };
    summary.push(`alerted ${s.label}: ${s.best.name} ${rnd(s.best.in)}"`);
    await calEvent(`Personal: powder alert${prev ? ' UPDATE' : ''} – ${s.label} – ${s.best.name} ${Math.round(s.best.in)}"`, `FORECAST: ${s.best.name} ${rnd(s.best.in)}"\n${rows}\nBEST DAY TO GO: ${s.label}\nPOWDER-ALERT: ${s.key}\nSource: NWS gridpoint snowfall`);
  }
  // 2) overnight new snow (powder day)
  let obs = {};
  try { obs = await overnightSnow(mountains); } catch (e) { errors.push(`SNOTEL: ${e.message.slice(0, 80)}`); }
  for (const [n, o] of Object.entries(obs)) dbg(`${n}: +${rnd(o.newSnow)}"${o.threeDay != null ? `, 3 days +${rnd(o.threeDay)}"` : ', no 72 h of readings'} (depth ${o.depth}" at ${o.station}, ${o.miles} mi, ${o.at})`);
  let base = {};
  try { base = await Base.bases(mountains, state, dbg); } catch (e) { errors.push(`base depth: ${e.message.slice(0, 80)}`); }
  for (const [n, b] of Object.entries(base)) dbg(`${n}: ${Base.label(b) || (b.closed ? 'closed / no report' : 'no base reported')}${b.asOf ? ' (as of ' + b.asOf + ')' : ''}`);
  const pow = Object.entries(obs).filter(([, o]) => o.newSnow >= T.powderDayInches).sort((a, b) => b[1].newSnow - a[1].newSnow);
  for (const k of Object.keys(state.powderDays)) if (k < addDays(now.date, -2)) delete state.powderDays[k];
  if (pow.length && !state.powderDays[now.date] && !inQuiet(Q.powderDayFrom, Q.powderDayTo)) {
    const [top, o] = pow[0];
    const rows = Object.entries(obs).filter(([, x]) => x.newSnow >= 3).sort((a, b) => b[1].newSnow - a[1].newSnow).map(([n, x]) => `${n} +${Math.round(x.newSnow)}"${Base.current(base[n]) ? ` (base ${base[n].base}")` : ''}`).join(' · ');
    const link = (mountains.find(m => m.name === top) || {}).snowReport || '';
    const warn = await warnings();
    // in parts, so a long post (every pass on, several warnings) splits between them, never inside one
    if (await discord([`🚨 *POWDER DAY – ${top} ${Math.round(o.newSnow)}" OVERNIGHT*\n*Snow stake nearest each mountain (SNOTEL, last 24 h):* ${rows}`, ...warn, `${link ? link + '\n' : ''}_Confirm on the resort's snow report, then go._`])) {
      state.powderDays[now.date] = { top, in: o.newSnow };
      summary.push(`powder day: ${top} +${rnd(o.newSnow)}"`);
      await calEvent(`Personal: powder day – ${top} ${Math.round(o.newSnow)}" overnight`, `${rows}\n${link}\nPOWDER-DAY: ${now.date}\nSource: SNOTEL snow depth change, last 24 h`);
    } else summary.push('powder day not delivered – retrying next run');
  }
  // 2a) evening heads-up: tomorrow looks like a powder day. First run from eveningHeadsUp.from (7 PM) until forecast quiet
  //     hours, once per ski day; not when a storm alert for tomorrow went out in the last 3 hours (it said the same).
  const HU = cfg.eveningHeadsUp === undefined ? { from: 19, inches: T.powderDayInches } : cfg.eveningHeadsUp;
  const tomorrow = addDays(now.date, 1);
  if (HU && now.hour >= HU.from && !inQuiet(Q.forecastFrom, Q.forecastTo) && (state.headsUp || {}).day !== tomorrow) {
    const hu = Tonight.headsUp({ tomorrow, names: mountains.map(m => m.name), fc, wx, minIn: HU.inches ?? T.powderDayInches, powderDayIn: T.powderDayInches,
      confirmAt: Q.powderDayFrom === Q.powderDayTo ? null : Q.powderDayTo });
    const covers = k => k === tomorrow || (dow(k) === 6 && addDays(k, 1) === tomorrow);   // a weekend alert is keyed by its Saturday
    const told = Object.entries(state.alerts).some(([k, a]) => covers(k) && Date.now() - Date.parse(a.at) < 3 * 3600e3);
    if (hu && told) { state.headsUp = { day: tomorrow, top: hu.top, in: rnd(hu.inches), folded: true }; summary.push(`heads-up for ${nice(tomorrow)} left to the storm alert`); }
    else if (hu) {
      if (await discord([hu.parts[0], ...await warnings(), hu.parts[1]])) {
        state.headsUp = { day: tomorrow, top: hu.top, in: rnd(hu.inches) };
        summary.push(`heads-up for ${nice(tomorrow)}: ${hu.top} ${rnd(hu.inches)}"`);
      } else summary.push('heads-up not delivered – retrying next run');
    }
  }
  // 2b) full report on demand (Pocket / Discord "snow report") or on the daily schedule
  // Daily report: the first run after 6 AM each day (robust to late/missed runs), or on demand (--report).
  const hourNow = +new Date().toLocaleString('en-US', { timeZone: 'America/Denver', hour: 'numeric', hour12: false }) % 24;
  const dailyDue = !DRY && hourNow >= 6 && hourNow < 21 && state.lastReport !== now.date;
  if (REPORT || dailyDue) {
    const days = horizon.slice(0, 7), names = mountains.map(m => m.name), warn = await warnings();
    let season = [];
    try { season = await seasonLines(mountains, cfg.forecastCheckDay ?? 1, errors); } catch (e) { errors.push(`SNOTEL snowpack: ${e.message.slice(0, 80)}`); }
    // Thursday and Friday (weekendOutlookDays): Sat/Sun at a glance, from the forecast and warnings already in hand
    const weekend = (cfg.weekendOutlookDays ?? [4, 5]).includes(dow(now.date)) ? Weekend.section({ sat, sun, names, fc, wx, alerts: warned.list, TZ }) : '';
    // where to ski today (fresh snow at the stakes + still to fall, wind holds): until 3 PM, while there's a day left to ski
    const today = now.hour < 15 ? Today.line({ today: now.date, names, fc, obs, wx }) : '';
    if (await discord(Format.snowReportParts({ date: now.date, days, names, fc, obs, extra: n => Base.label(base[n]), sat, sun, errors, prev: state.reportFc, wx, warnings: warn, season, weekend, today }))) {
      if (!DRY) {   // only once it's actually delivered; otherwise the next run tries again
        state.lastReport = now.date;
        if (Object.keys(fc).length) state.reportFc = Format.snapshot(now.date, days, names, fc);   // for "Since yesterday:" in the next report
        state.dayAhead = Season.remember(state.dayAhead, now.date, fc);   // tomorrow's forecast (the first one made), for next week's forecast check
      }
      summary.push('full report posted');
    } else summary.push('full report not delivered – retrying next run');
  }
  // 3) errors (once a day at most)
  if (errors.length && !DRY && process.env.DISCORD_WEBHOOK_URL && !Object.keys(fc).length && state.lastErrorDay !== now.date) {
    if (await discord('⚠️ Powder report could not read any forecasts: ' + errors.join('; '))) state.lastErrorDay = now.date;
  }
  const most = mountains.filter(m => fc[m.name]).map(m => ({ n: m.name, v: Math.max(...horizon.map(d => fc[m.name][d] || 0)) })).sort((a, b) => b.v - a.v)[0];
  log(`forecasts: ${Object.keys(fc).length}/${mountains.length} mountains; snotel: ${Object.keys(obs).length}; ${summary.join('; ') || 'nothing to alert'}; most in 7 days: ${most ? `${most.n} ${rnd(most.v)}"` : '–'}; errors: ${errors.join('; ') || 'none'}${postErrors.length ? `; posts failed: ${postErrors.join('; ')}` : ''}`);
  fs.mkdirSync('state', { recursive: true });
  fs.writeFileSync(STATE, JSON.stringify(state, null, 1));
})().catch(e => { console.error(e); process.exit(1); });
