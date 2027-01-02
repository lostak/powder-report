// Entry point of the installed app (package.json "main"). Loads main.js; if that fails (say a file is missing from a
// build), rescue.js keeps the app able to update itself instead of showing an error box at every sign-in.
"use strict";
// What started it may close the line its messages go to (a script that ended): writing there is not a fault, and must not show an error box.
for (const line of [process.stdout, process.stderr]) { try { line.on("error", () => {}); } catch { /* a window app has no such line */ } }
require("./rescue").run(() => require("./main"));
