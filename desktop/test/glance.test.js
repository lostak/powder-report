// The tray's Up next (glance.js): hand-checked times and words. Its list is also held to the web page's own Today list
// (appcheck/unit.test.js "tray Up next").
"use strict";
const test = require("node:test"), assert = require("node:assert");
const g = require("../glance");
const at = (s) => Date.parse(s);
const ev = (id, summary, start, extra = {}) => ({ id, summary, description: "", start: { dateTime: start }, end: { dateTime: start }, ...extra });
const EVS = [
  ev("a", "Personal: Dentist", "2026-12-15T15:00:00-07:00"),
  ev("b", "Personal: call mom", "2026-12-15T13:35:00-07:00"),                 // started 5 min ago: still "now"
  ev("c", "Personal: standup", "2026-12-15T09:00:00-07:00"),                  // over
  ev("d", "✅ Personal: gym", "2026-12-15T17:00:00-07:00"),                   // done
  ev("e", "Personal: morning brief", "2026-12-15T16:00:00-07:00"),            // a brief
  ev("f", "Personal: powder alert – 9 in at Vail", "2026-12-15T16:30:00-07:00"), // an alert
  ev("g", "Personal: dinner", "2026-12-16T18:00:00-07:00"),                   // tomorrow
  ev("h", "Personal: oil change log", "2026-12-15T18:00:00-07:00"),           // a log
  ev("i", "Personal: synthetic check", "2026-12-15T19:00:00-07:00", { description: "ran\nAPP-CHECK" }), // a silent log
  { id: "j", summary: "Personal: trash day", description: "", start: { date: "2026-12-15" }, end: { date: "2026-12-16" } },  // all day
  ev("k", "Personal: ⛳ tee time – Kennedy 4:10 PM", "2026-12-15T16:10:00-07:00"),
];
const NOW = at("2026-12-15T13:40:00-07:00");
test("Up next: today's timed things from 10 minutes ago on, soonest first; no done, briefs, alerts, logs, all-day or tomorrow", () => {
  assert.deepStrictEqual(g.upNext(EVS, NOW).map(x => x.id), ["b", "a", "k"]);
  assert.deepStrictEqual(g.upNext(EVS, NOW).map(x => x.label), ["1:35 PM  Call mom", "3:00 PM  Dentist", "4:10 PM  ⛳ Tee time – Kennedy 4:10 PM"]);
  assert.deepStrictEqual(g.upNext(EVS, at("2026-12-15T13:46:00-07:00")).map(x => x.id), ["a", "k"], "11 minutes after it started, it's gone");
  assert.deepStrictEqual(g.upNext(EVS, at("2026-12-15T23:00:00-07:00")), []);
  // a flight is gone the minute it leaves; rebooked, it has its new name
  const fly = [ev("f1", "Personal: ✈ Test Air  DEN→LGA", "2026-12-15T13:35:00-07:00", { as: "✈ Test Air DEN→ORD→LGA" })];
  assert.deepStrictEqual(g.upNext(fly, at("2026-12-15T13:35:00-07:00")).map(x => x.name), ["✈ Test Air DEN→ORD→LGA"]); assert.deepStrictEqual(g.upNext(fly, at("2026-12-15T13:36:00-07:00")), []);
});
test("Up next: the tooltip and the menu say it the way Today does", () => {
  assert.strictEqual(g.tip(g.upNext(EVS, NOW), NOW), "My Life · Now: Call mom, since 1:35 PM");
  const later = at("2026-12-15T13:41:00-07:00"), l2 = g.upNext(EVS.filter(e => e.id !== "b"), later);
  assert.strictEqual(g.tip(l2, later), "My Life · Next: Dentist, 3:00 PM (in 1 h 19 min)");
  assert.strictEqual(g.tip([], later), "My Life · Nothing else timed today");
  const opened = [], items = g.menuItems(l2, (w) => opened.push(w), later);
  assert.deepStrictEqual(items.map(i => [i.label, i.enabled !== false]), [["Up next today (2)", false], ["3:00 PM  Dentist  ·  in 1 h 19 min", true], ["4:10 PM  ⛳ Tee time – Kennedy 4:10 PM", true]]);
  items[2].click(); assert.deepStrictEqual(opened, ["ev:k"]);
  assert.deepStrictEqual(g.menuItems([], () => {}), [{ label: "Nothing else timed today", enabled: false }]);
  // at most 4 rows; the tooltip fits Windows' 127 characters
  const many = Array.from({ length: 7 }, (_, i) => ev("m" + i, "Personal: " + "x".repeat(150), `2026-12-15T${14 + i}:00:00-07:00`));
  assert.strictEqual(g.menuItems(g.upNext(many, NOW), () => {}, NOW).length, 5);
  assert.ok(g.tip(g.upNext(many, NOW), NOW).length <= 127);
});
test("Up next: the countdown words match Today's (\"in 45 min\", \"in 1 h 20 min\", \"in 4 h\")", () => {
  assert.deepStrictEqual([0, 45, 80, 120, 179, 240].map(m => g.untilText(m * 60e3)), ["now", "in 45 min", "in 1 h 20 min", "in 2 h", "in 2 h 59 min", "in 4 h"]);
});
