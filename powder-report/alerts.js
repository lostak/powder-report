// NWS watches, warnings and advisories that matter for a ski day (api.weather.gov/alerts/active?point=…, public,
// no key): winter storms and blizzards (the drive: chain law, I-70 closures), high wind (lift holds), avalanche
// warnings (NWS relays the Colorado Avalanche Information Center's) and dangerous cold. One request per mountain,
// made only when a report or powder-day alert is about to post.
'use strict';

// [pattern, what it means for the day]; earlier = more important
const KINDS = [
  [/Blizzard/i, 'roads may close, check cotrip.org'],
  [/Ice Storm|Snow Squall|Winter Storm/i, 'snowy roads, check cotrip.org'],
  [/Avalanche/i, 'stay out of avalanche terrain'],
  [/High Wind|Wind Advisory/i, 'lift wind holds likely'],
  [/Winter Weather/i, 'slick roads, check cotrip.org'],
  [/Extreme Cold|Wind Chill|Cold Weather/i, 'frostbite cold, cover skin'],
];
const kind = event => KINDS.findIndex(([re]) => re.test(event || ''));
const level = event => /Warning/i.test(event) ? 0 : /Watch/i.test(event) ? 1 : 2;   // warnings before watches before advisories

/** Active ski-relevant NWS alerts for each mountain → { list: [{ event, onset, ends, names: [mountain, …] }], failed: [{ name, error }] }.
 *  One entry per kind of alert (a Winter Storm Warning over several mountains, even from different NWS offices, is one
 *  line), from the earliest of their start times to the latest of their end times (null = not given).
 *  getJSON(url) is net.js's (with retries). */
async function active(mountains, getJSON) {
  const byKey = new Map(), failed = [];
  for (const m of mountains) {
    let fc;
    try { fc = await getJSON(`https://api.weather.gov/alerts/active?point=${m.lat},${m.lng}`); } catch (e) { failed.push({ name: m.name, error: e.message }); continue; }
    for (const f of (fc && fc.features) || []) {
      const p = f.properties || {};
      if (p.status !== 'Actual' || p.messageType === 'Cancel' || kind(p.event) < 0) continue;
      const ends = p.ends || p.expires || null, onset = p.onset || p.effective || null;
      if (!byKey.has(p.event)) byKey.set(p.event, { event: p.event, onset, ends, names: [] });
      const a = byKey.get(p.event);
      if (ends && a.ends && Date.parse(ends) > Date.parse(a.ends)) a.ends = ends;
      if (a.onset && (!onset || Date.parse(onset) < Date.parse(a.onset))) a.onset = onset;   // no start time = already on
      if (!a.names.includes(m.name)) a.names.push(m.name);
    }
  }
  const list = [...byKey.values()].sort((a, b) => kind(a.event) - kind(b.event) || level(a.event) - level(b.event) || b.names.length - a.names.length);
  return { list, failed };
}

const until = (iso, TZ) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(new Date(iso)).map(x => [x.type, x.value]));
  return `${p.weekday} ${p.hour}${p.minute !== '00' ? ':' + p.minute : ''} ${p.dayPeriod}`;
};

/** Report lines: '⚠️ *Winter Storm Warning* until Sun 5 AM – Steamboat, Winter Park: snowy roads, check cotrip.org'.
 *  allNames: every mountain in the report (an alert over all of them says "all your mountains"). At most `max` lines. */
function lines(list, { TZ = 'America/Denver', allNames = [], max = 3 } = {}) {
  const out = list.slice(0, max).map(a => {
    const where = allNames.length > 1 && allNames.every(n => a.names.includes(n)) ? 'all your mountains' : a.names.join(', ');
    return `⚠️ *${a.event}*${a.ends ? ` until ${until(a.ends, TZ)}` : ''} – ${where}: ${KINDS[kind(a.event)][1]}`;
  });
  if (list.length > max) out.push(`⚠️ +${list.length - max} more NWS alert${list.length - max > 1 ? 's' : ''} (weather.gov)`);
  return out;
}

module.exports = { active, lines, until };
