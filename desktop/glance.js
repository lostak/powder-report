// The tray's "Up next" glance (My Life for Windows): what the tray icon's tooltip and the top of its menu say, from the
// calendar the tray already reads every 15 minutes, so it works with no window open (lite mode keeps none). The same
// rules as the Today tab's "Next up" line (web nextUpLine / todayList) and the phone widget (HomeGlance.kt): today's
// timed things, not done, no briefs, logs, to-do lists or alerts, starting from 10 minutes ago on. Plain Node, tested
// against the web page's own answers (test/glance.test.js).
"use strict";
const TZ = "America/Denver";
// the kinds Today leaves out of its list (web K / BRIEFS / ALERT_KINDS), by title
const NOT_TODAY = [/^Personal: morning brief/, /^Personal: betting slate/, /^Personal: betting lesson \d/, /^Personal: ski workout –/,
  /^Personal: pool focus/, /^Personal: ski weekend outlook/, /^Personal: Sunday reset/, /^Personal: bills & renewals/,
  /^Personal: deliveries today/, /^Personal: inbox cleanup/, /^Personal to-do/, / log$|\(log\)$|^Personal: (life settings|golf watch)$/,
  /^Personal: powder (alert|day)/, /^Personal: (ticket drop|game-day ticket drop|Broncos & Avs ticket prices)/,
  /^Personal: (price drop|fare drop|keep watching)/, /^Personal: (show announced|on-sale now|Red Rocks)/];
const ALERT_DESC_TITLE = /^Personal: (ski|ticket|price|show|tee time open|golf courses open)/;
const MARKER = /^[A-Z0-9]+(-[A-Z0-9]+)+$/;
const dayOf = (ms) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);
const clock = (ms) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).format(ms).replace(/\s/g, " ");
const title = (e) => String(e.summary || "").replace(/^✅\s*/, "");
const nice = (e) => (e.as || title(e)).replace(/^Personal:\s*/, "").replace(/ {2,}/g, " ").replace(/^(\W*)(\p{Ll})/u, (m, p, c) => p + c.toUpperCase());
// "now", "in 45 min", "in 1 h 20 min", "in 4 h" (the web's untilText)
const untilText = (ms) => { const m = Math.round(ms / 60e3); if (m <= 0) return "now"; if (m < 60) return `in ${m} min`;
  if (m >= 180) return `in ${Math.round(m / 60)} h`; const h = Math.floor(m / 60), r = m % 60; return `in ${h} h${r ? ` ${r} min` : ""}`; };
function onToday(e) {
  if (/^✅/.test(e.summary || "") || !e.start?.dateTime || NOT_TODAY.some(re => re.test(title(e)))) return false;
  const d = String(e.description || "");
  if (MARKER.test(d.trim().split("\n").pop().trim())) return false;   // a silent log
  if (!/UPKEEP:|YEARLY-DATE:|EXPIRES:|RENEWAL:|APPT:/.test(d) && ALERT_DESC_TITLE.test(title(e))) return false;
  return true;
}
/** The rest of today's timed things, soonest first: [{ id, at, name, label: "3:00 PM  Dentist" }]. */
function upNext(events, now = Date.now()) {
  const t = dayOf(now);
  return events.filter(e => onToday(e) && dayOf(Date.parse(e.start.dateTime)) === t && Date.parse(e.start.dateTime) >= now - (/^Personal: ✈/.test(title(e)) ? 0 : 10 * 60e3))   // a flight has gone the minute it leaves
    .sort((a, b) => Date.parse(a.start.dateTime) - Date.parse(b.start.dateTime))
    .map(e => { const at = Date.parse(e.start.dateTime); return { id: e.id, at, name: nice(e), label: `${clock(at)}  ${nice(e)}` }; });
}
/** The tray icon's tooltip: "My Life · Next: Dentist, 3:00 PM (in 1 h 20 min)" / "My Life · Nothing else timed today". */
function tip(list, now = Date.now()) {
  const n = list[0]; if (!n) return "My Life · Nothing else timed today";
  return `My Life · ${n.at <= now ? `Now: ${n.name}, since ${clock(n.at)}` : `Next: ${n.name}, ${clock(n.at)} (${untilText(n.at - now)})`}`.slice(0, 127);
}
/** The top of the tray menu: a heading and up to 4 rows (each opens My Life on its card), or one "nothing" row. */
function menuItems(list, open, now = Date.now()) {
  if (!list.length) return [{ label: "Nothing else timed today", enabled: false }];
  return [{ label: `Up next today (${list.length})`, enabled: false },
    ...list.slice(0, 4).map(x => ({ label: x.label + (x === list[0] ? `  ·  ${untilText(x.at - now)}` : ""), click: () => open("ev:" + x.id) }))];
}
module.exports = { upNext, tip, menuItems, untilText, onToday };
