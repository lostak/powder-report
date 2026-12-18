// Offline test of calendar.js with a fake Google API.
const assert = require("node:assert/strict");
const { Calendar, rfc } = require("../calendar");
assert.equal(rfc("2026-11-05T18:00:00"), "2026-11-05T18:00:00-07:00");
assert.equal(rfc("2026-07-05T18:00:00"), "2026-07-05T18:00:00-06:00");
// DST mornings (2027): the offset Denver has at that wall time, not the one it had at the same hour UTC
assert.equal(rfc("2027-03-14T06:00:00"), "2027-03-14T06:00:00-06:00", "after spring-forward: MDT");
assert.equal(rfc("2027-03-14T01:30:00"), "2027-03-14T01:30:00-07:00", "before the jump: MST");
assert.equal(rfc("2027-11-07T05:00:00"), "2027-11-07T05:00:00-07:00", "after fall-back: MST");
assert.equal(rfc("2027-11-07T01:30:00"), "2027-11-07T01:30:00-06:00", "1:30 AM twice: the first (MDT)");
assert.equal(Date.parse(rfc("2027-03-14T02:30:00")), Date.parse("2027-03-14T03:30:00-06:00"), "a skipped 2:30 AM is 3:30 AM MDT");
// and every wall time in the shared calendar cases (web, Windows and Android answer the same file)
const shared = require("node:path").join(__dirname, "..", "..", "appcheck", "fixtures", "calendar-cases.json");
if (require("node:fs").existsSync(shared)) for (const c of require(shared).denver) assert.equal(new Date(rfc(c.local)).toISOString().replace(".000Z", "Z"), c.utc, `${c.local}: ${c.why}`);
let cfg = { clientId: "id", clientSecret: "sec", refreshToken: "rt" };
const calls = [];
const fake = async (url, init = {}) => {
  calls.push([init.method || "GET", String(url), init.body]);
  const J = (o, s = 200) => ({ ok: s < 300, status: s, json: async () => o, text: async () => JSON.stringify(o) });
  if (String(url).includes("oauth2.googleapis.com/token")) return J({ access_token: "at", expires_in: 3600 });
  if ((init.method || "GET") === "GET") return J({ items: [{ id: "e1", summary: "Personal: pool log", start: { dateTime: "2026-11-05T09:00:00-07:00" } }], nextPageToken: "p2" });
  return J({ id: "new" });
};
const cal = new Calendar({ get: () => ({ ...cfg }), set: (o) => { cfg = o; } }, () => {}, fake);
(async () => {
  const l = await cal.list_events({ fullText: "POOL-LOG", startTime: "2025-11-05T18:00:00", endTime: "2026-11-06T18:00:00", pageSize: 250, orderBy: "startTime" });
  assert.equal(l.events[0].id, "e1"); assert.equal(l.nextPageToken, "p2");
  const g = new URL(calls.find(c => c[1].includes("/events?"))[1]);
  assert.equal(g.searchParams.get("q"), "POOL-LOG"); assert.equal(g.searchParams.get("timeMin"), "2025-11-05T18:00:00-07:00"); assert.equal(g.searchParams.get("singleEvents"), "true");
  await cal.create_event({ summary: "Claude: personal practiced pool", description: "x", startTime: "2026-11-05T19:00:00", endTime: "2026-11-05T19:15:00", useDefaultReminders: false });
  const c = JSON.parse(calls.find(c => c[0] === "POST" && c[1].includes("/events"))[2]);
  assert.deepEqual(c.reminders, { useDefault: false, overrides: [] }); assert.equal(c.start.timeZone, "America/Denver");
  await cal.update_event({ eventId: "e1", summary: "✅ Personal: x", useDefaultReminders: false });
  const u = calls.find(c => c[0] === "PATCH"); assert.ok(u[1].includes("/events/e1")); assert.equal(JSON.parse(u[2]).summary, "✅ Personal: x");
  // moving an event: a timed one keeps its local times in Denver; an all-day one goes as whole days
  await cal.update_event({ eventId: "m1", startTime: "2026-12-13T19:00:00", endTime: "2026-12-13T19:30:00" });
  const m1 = JSON.parse(calls.filter(c => c[0] === "PATCH" && c[1].includes("/events/m1"))[0][2]);
  assert.deepEqual([m1.start, m1.end], [{ dateTime: "2026-12-13T19:00:00", timeZone: "America/Denver", date: null }, { dateTime: "2026-12-13T19:30:00", timeZone: "America/Denver", date: null }]);
  assert.equal(m1.summary, undefined, "a move changes nothing else");
  await cal.update_event({ eventId: "m2", allDay: true, startTime: "2026-12-13T00:00:00", endTime: "2026-12-14T00:00:00" });
  const m2 = JSON.parse(calls.filter(c => c[0] === "PATCH" && c[1].includes("/events/m2"))[0][2]);
  assert.deepEqual([m2.start, m2.end], [{ date: "2026-12-13", dateTime: null }, { date: "2026-12-14", dateTime: null }]);
  // a quick add: all day, repeating monthly; Undo deletes it
  await cal.create_event({ summary: "Personal: pay rent", allDay: true, startTime: "2027-01-01T00:00:00", endTime: "2027-01-02T00:00:00", recurrenceData: ["RRULE:FREQ=MONTHLY"] });
  const q = JSON.parse(calls.filter(c => c[0] === "POST" && c[1].includes("/events?"))[1][2]);
  assert.deepEqual([q.start, q.end, q.recurrence], [{ date: "2027-01-01" }, { date: "2027-01-02" }, ["RRULE:FREQ=MONTHLY"]]);
  assert.equal(q.reminders, undefined, "the calendar's own reminders");
  // fall-back night: the page sends the second 1:00 AM with its offset (a bare 1:00 AM is the first); it goes as sent
  await cal.create_event({ summary: "Personal: flight", startTime: "2027-11-07T01:30:00", endTime: "2027-11-07T01:00:00-07:00" });
  const fb = JSON.parse(calls.filter(c => c[0] === "POST" && c[1].includes("/events?"))[2][2]);
  assert.deepEqual([fb.start, fb.end], [{ dateTime: "2027-11-07T01:30:00", timeZone: "America/Denver" }, { dateTime: "2027-11-07T01:00:00-07:00", timeZone: "America/Denver" }]);
  assert.equal(Date.parse(rfc(fb.end.dateTime)) - Date.parse(rfc(fb.start.dateTime)), 30 * 60e3, "30 minutes, not an end before the start");
  await cal.update_event({ eventId: "m3", startTime: "2027-11-07T01:30:00-07:00", endTime: "2027-11-07T02:00:00" });
  const m3 = JSON.parse(calls.filter(c => c[0] === "PATCH" && c[1].includes("/events/m3"))[0][2]);
  assert.equal(m3.start.dateTime, "2027-11-07T01:30:00-07:00", "a move onto the second 1:30 AM keeps its offset");
  assert.deepEqual(await cal.delete_event({ eventId: "q1" }), { deleted: "q1" });
  assert.ok(calls.some(c => c[0] === "DELETE" && c[1].includes("/events/q1")));
  assert.equal(calls.filter(c => c[1].includes("token")).length, 1, "token cached");
  // an expired sign-in (invalid_grant) must sign out, so the app shows the sign-in screen (Nov 17: stuck "signed in")
  let c2 = { clientId: "id", clientSecret: "sec", refreshToken: "dead" };
  const dead = new Calendar({ get: () => ({ ...c2 }), set: (o) => { c2 = o; } }, () => {},
    async () => ({ ok: false, status: 400, json: async () => ({ error: "invalid_grant", error_description: "Token has been expired or revoked." }) }));
  await assert.rejects(dead.list_events({}), (e) => e.code === "needs_reauth");
  assert.equal(dead.signedIn, false, "expired sign-in forgotten");
  console.log("calendar.js: all tests passed");
})().catch(e => { console.error(e); process.exit(1); });
