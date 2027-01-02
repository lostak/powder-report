// Written by scripts/sync-web.js from web/index.html: change it there, not here.
"use strict";
const title = (e) => String(e.summary || "").replace(/^✅\s*/, "");
const kindOf = (e) => (FLIGHT_RE.test(title(e)) ? "travel" : "");
const HOME_AP = "DEN", HOME_CITY = "Denver";
// [city, time zone] by airport; a flight's own arrival time zone (the calendar keeps it) wins over this
const AIRPORTS = {
  VIE: ["Vienna", "Europe/Vienna"], SZG: ["Salzburg", "Europe/Vienna"], INN: ["Innsbruck", "Europe/Vienna"], GRZ: ["Graz", "Europe/Vienna"],
  MUC: ["Munich", "Europe/Berlin"], FRA: ["Frankfurt", "Europe/Berlin"], BER: ["Berlin", "Europe/Berlin"], ZRH: ["Zurich", "Europe/Zurich"],
  GVA: ["Geneva", "Europe/Zurich"], LHR: ["London", "Europe/London"], LGW: ["London", "Europe/London"], DUB: ["Dublin", "Europe/Dublin"],
  CDG: ["Paris", "Europe/Paris"], AMS: ["Amsterdam", "Europe/Amsterdam"], FCO: ["Rome", "Europe/Rome"], MXP: ["Milan", "Europe/Rome"],
  VCE: ["Venice", "Europe/Rome"], BCN: ["Barcelona", "Europe/Madrid"], MAD: ["Madrid", "Europe/Madrid"], LIS: ["Lisbon", "Europe/Lisbon"],
  CPH: ["Copenhagen", "Europe/Copenhagen"], PRG: ["Prague", "Europe/Prague"], BUD: ["Budapest", "Europe/Budapest"], ATH: ["Athens", "Europe/Athens"],
  IST: ["Istanbul", "Europe/Istanbul"], KEF: ["Reykjavik", "Atlantic/Reykjavik"], NRT: ["Tokyo", "Asia/Tokyo"], HND: ["Tokyo", "Asia/Tokyo"],
  CUN: ["Cancún", "America/Cancun"], SJD: ["Los Cabos", "America/Mazatlan"], PVR: ["Puerto Vallarta", "America/Mexico_City"], MEX: ["Mexico City", "America/Mexico_City"],
  YVR: ["Vancouver", "America/Vancouver"], YYC: ["Calgary", "America/Edmonton"], YYZ: ["Toronto", "America/Toronto"], NAS: ["Nassau", "America/Nassau"],
  SJU: ["San Juan", "America/Puerto_Rico"], HNL: ["Honolulu", "Pacific/Honolulu"], OGG: ["Maui", "Pacific/Honolulu"], LAX: ["Los Angeles", "America/Los_Angeles"],
  SFO: ["San Francisco", "America/Los_Angeles"], SAN: ["San Diego", "America/Los_Angeles"], SEA: ["Seattle", "America/Los_Angeles"], PDX: ["Portland", "America/Los_Angeles"],
  LAS: ["Las Vegas", "America/Los_Angeles"], PHX: ["Phoenix", "America/Phoenix"], SLC: ["Salt Lake City", "America/Denver"], DFW: ["Dallas", "America/Chicago"],
  AUS: ["Austin", "America/Chicago"], ORD: ["Chicago", "America/Chicago"], MSP: ["Minneapolis", "America/Chicago"], MSY: ["New Orleans", "America/Chicago"],
  ATL: ["Atlanta", "America/New_York"], JFK: ["New York", "America/New_York"], LGA: ["New York", "America/New_York"], EWR: ["New York", "America/New_York"],
  BOS: ["Boston", "America/New_York"], DCA: ["Washington", "America/New_York"], IAD: ["Washington", "America/New_York"], MCO: ["Orlando", "America/New_York"],
  MIA: ["Miami", "America/New_York"], TPA: ["Tampa", "America/New_York"],
};
// time zones where a US passport stays home (the packing list asks for one everywhere else)
const DOMESTIC_TZ = /^(America\/(New_York|Chicago|Denver|Phoenix|Los_Angeles|Anchorage|Detroit|Boise|Puerto_Rico|Indiana\/|Kentucky\/)|Pacific\/Honolulu)/;
const TRIP_SOON_MS = 21 * 864e5, TRIP_BACK_MS = 36 * 3600e3;
// "Personal: ✈ Austrian Airlines  DEN→VIE" → { airline, from, to, dep, arr, zone (where it lands) }
const FLIGHT_RE = /^Personal: ✈\s*(.*?)\s*\b([A-Z]{3})\s*(?:→|->)\s*([A-Z]{3})\b/;
function flightOf(e) {
  const m = title(e).match(FLIGHT_RE); if (!m || !e.start?.dateTime) return null;
  const dep = +new Date(e.start.dateTime), arr = e.end?.dateTime ? +new Date(e.end.dateTime) : dep;
  return { e, airline: m[1].trim(), from: m[2], to: m[3], dep, arr: Math.max(dep, arr), zone: e.end?.timeZone || "", zoneFrom: e.start?.timeZone || "" };
}
// every flight an event stands for: itself, or what it became on Google's own flight events (rebooked, a change of planes)
const flightsOf = (e) => e.legs ? e.legs.map(l => ({ ...l, e })) : [flightOf(e)].filter(Boolean);
// ---- Rebooked, moved or delayed. Google puts each flight from your airline's emails on the calendar by itself ("Flight to
// Washington (OS 941)", at "Vienna VIE") and keeps its times right, while our own "✈ VIE→DEN" stays as it was first booked.
// Where Google's flights, one after the other, go from the same airport to the same airport within a day of ours, theirs are
// the real ones: our event gets their takeoff and landing, and e.legs says which flights it is made of. Only on the screen:
// the calendar keeps its own. Part of the way (one flight of two) changes nothing. Where the airline or the way there is
// another one, e.as is its name now; "check in for …" moves along, to a day before the real takeoff. Same as Android's liveFlights
// (LiveFlight.kt); both answer appcheck/fixtures/live-cases.json ----
const LIVE_RE = /^Flight to (.+?) \(([A-Z][A-Z\d]|\d[A-Z]) ?(\d{1,4})\)$/, LIVE_NEAR = 24 * 3600e3;
const LIVE_AIR = { OS: "Austrian Airlines", UA: "United Airlines", LH: "Lufthansa", LX: "SWISS", SN: "Brussels Airlines", AA: "American Airlines", DL: "Delta Air Lines", WN: "Southwest Airlines", F9: "Frontier Airlines", AS: "Alaska Airlines", B6: "JetBlue", AC: "Air Canada", BA: "British Airways", AF: "Air France", KL: "KLM", FR: "Ryanair", U2: "easyJet", EW: "Eurowings", FI: "Icelandair" };
// legs that follow on from each other: out of where the last one landed, within a day
function flyRuns(legs) {
  const runs = [];
  for (const l of [...legs].sort((a, b) => a.dep - b.dep)) { const r = runs.find(x => { const p = x.at(-1); return p.to === l.from && l.dep >= p.arr && l.dep - p.arr < LIVE_NEAR; }); r ? r.push(l) : runs.push([l]); }
  return runs;
}
function liveLegs(found) {
  const seen = new Set(), all = found.map(e => { const m = String(e.summary || "").match(LIVE_RE), at = String(e.location || "").match(/^(.*?)\s*\b([A-Z]{3})$/); if (!m || !at || !e.start?.dateTime || !e.end?.dateTime) return null;
    return { no: `${m[2]} ${m[3]}`, airline: LIVE_AIR[m[2]] || "", city: m[1], town: at[1], from: at[2], dep: +new Date(e.start.dateTime), arr: +new Date(e.end.dateTime), off: e.start.dateTime, on: e.end.dateTime }; })
    .filter(l => l && l.arr > l.dep && !seen.has(l.no + l.dep) && seen.add(l.no + l.dep)).sort((a, b) => a.dep - b.dep);
  // it names the city it lands in, not the airport: the one the next flight leaves from, or (a list) the ones of that city we know
  return all.map(l => { const on = all.find(x => x.town === l.city && x.dep >= l.arr && x.dep - l.arr < LIVE_NEAR); return { ...l, to: on ? on.from : "", may: l.city === HOME_CITY ? [HOME_AP] : Object.keys(AIRPORTS).filter(k => AIRPORTS[k][0] === l.city) }; });
}
function liveFlights(events, found) {
  const G = liveLegs(found || []); if (!G.length) return events;
  const ours = events.filter(e => kindOf(e) === "travel").map(flightOf).filter(l => l && l.arr > l.dep), key = (l) => l.from + l.to + l.dep, one = new Map(ours.map(l => [key(l), l]));
  const swap = new Map(), used = new Set(), moved = [];
  for (const J of flyRuns(one.values())) {
    const a = J[0], z = J.at(-1), K = G.filter(l => l.from === a.from && Math.abs(l.dep - a.dep) <= LIVE_NEAR && !used.has(l)).sort((x, y) => Math.abs(x.dep - a.dep) - Math.abs(y.dep - a.dep)).map(l => {
      const run = [l]; for (let p = l; p.to && p.to !== z.to;) { const n = G.find(x => x.from === p.to && x.dep >= p.arr && x.dep - p.arr < LIVE_NEAR); if (!n) break; run.push(p = n); }
      const end = run.at(-1); return end.to === z.to || (!end.to && end.may.includes(z.to)) ? run : null; }).find(Boolean); if (!K) continue;
    K.forEach(l => used.add(l));
    moved.push({ old: a.dep, by: K[0].dep - a.dep, air: K[0].airline, was: ours.filter(l => key(l) === key(a)).map(l => l.airline.toLowerCase()) });
    const zone = (ap) => J.find(x => x.from === ap && x.zoneFrom)?.zoneFrom || J.find(x => x.to === ap && x.zone)?.zone || AIRPORTS[ap]?.[1] || "";
    const legs = K.map((l, i) => { const to = i === K.length - 1 ? z.to : l.to, was = J.find(x => x.from === l.from && x.to === to);
      return { airline: l.airline || (was || a).airline, no: l.no, from: l.from, to, dep: l.dep, arr: l.arr, zoneFrom: zone(l.from), zone: zone(to), key: l.from + to + (was || a).dep, kept: !!was && Math.abs(was.dep - l.dep) <= 3 * 3600e3, off: l.off, on: l.on }; });
    // the same flights as ours: each takes its own times. Others: the first of ours stands for them all
    const same = legs.length === J.length && legs.every((l, i) => l.to === J[i].to);
    J.forEach((l, i) => swap.set(key(l), same ? [legs[i]] : i ? null : legs));
  }
  return !swap.size ? events : events.flatMap(e => {
    if (LIVE_IN.test(title(e)) && e.start?.dateTime) return [liveIn(e, moved)];
    const l = kindOf(e) === "travel" && flightOf(e), to = l ? swap.get(key(l)) : undefined; if (to === undefined) return [e]; if (!to) return [];
    return [{ ...e, start: { ...e.start, dateTime: to[0].off }, end: { ...e.end, dateTime: to.at(-1).on }, legs: to.map(({ off, on, ...x }) => x), ...(to.length > 1 || to[0].airline.toLowerCase() !== l.airline.toLowerCase() ? { as: `✈ ${to[0].airline ? to[0].airline + " " : ""}${[to[0].from, ...to.map(x => x.to)].join("→")}` } : {}) }];
  });
}
// "check in for Austrian Airlines": as far before the real takeoff as it was before the first one, if that brings it closer
// to a day before (so one you moved yourself stays), and by the name of the airline you fly now
const LIVE_IN = /^(Personal: check[ -]?in for )(.+)$/i;
function liveIn(e, moved) {
  const s = +new Date(e.start.dateTime), m = moved.filter(x => s <= x.old && x.old - s <= 49 * 3600e3).sort((a, b) => a.old - b.old)[0]; if (!m) return e;
  const from = m.old + m.by - LIVE_NEAR, by = Math.abs(s + m.by - from) < Math.abs(s - from) ? m.by : 0, [, pre, air] = title(e).match(LIVE_IN);
  const as = m.air && air.toLowerCase() !== m.air.toLowerCase() && m.was.includes(air.trim().toLowerCase()) ? pre + m.air : "";
  const on = (t) => ({ ...t, dateTime: new Date(+new Date(t.dateTime) + by).toISOString() });
  return by || as ? { ...e, ...(by ? { start: on(e.start), ...(e.end?.dateTime ? { end: on(e.end) } : {}) } : {}), ...(as ? { as } : {}) } : e;
}
module.exports = { liveFlights, flightsOf };
