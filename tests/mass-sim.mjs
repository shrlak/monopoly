#!/usr/bin/env node
// Mass simulator: tens of thousands of seeded games across worker threads, every invariant checked after every
// action (same checker as tests/sim.test.mjs and tests/endless.test.mjs).
//
//   node tests/mass-sim.mjs --games 50000 --mode classic
//   node tests/mass-sim.mjs --games 20000 --mode endless --rounds 120
//   node tests/mass-sim.mjs --games 100 --mode multiday --rounds 1500      (1000+ rounds, days of saves/rejoins)
//
// Options: --games N  --mode classic|endless|multiday  --rounds R (endless/multiday round cap, default 120/1500)
//          --workers W (default: CPU count)  --from I (first game index, default 0)  --chunk C (games per task)
//          --max-steps S (classic action cap, default 30000)  --full (no light mode: token-leak scan every step)
//          --json out.json (write the merged summary)  --md out.md (append a markdown report)  --quiet
// Game #i always uses the same seed, player count (2–8) and settings combo, so any failure printed as
// "seed S" can be replayed with runOne(mode, i, opts) from tests/worker.mjs.
import { Worker } from "node:worker_threads";
import os from "node:os";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { emptySummary } from "./worker.mjs";
import { econTable, CLASSIC_COMBOS, ENDLESS_COMBOS } from "./invariants.mjs";

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf("--" + name); return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : def; };
const flag = (name) => args.includes("--" + name);
const mode = opt("mode", "classic");
if (!["classic", "endless", "multiday"].includes(mode)) { console.error("--mode classic|endless|multiday"); process.exit(2); }
const games = Number(opt("games", mode === "multiday" ? 100 : 1000));
const rounds = Number(opt("rounds", mode === "multiday" ? 1500 : 120));
const workers = Number(opt("workers", os.cpus().length));
const from = Number(opt("from", 0));
const maxSteps = Number(opt("max-steps", 30000));
const chunk = Number(opt("chunk", mode === "multiday" ? 1 : mode === "endless" ? 20 : 50));
const light = !flag("full");
const quiet = flag("quiet");

function merge(a, b) {
  for (const k of ["games", "actions", "rounds", "ms", "capped", "failCount", "failGames", "unverifiable"]) a[k] += b[k];
  for (const k of ["ended", "players", "settingsSeen", "rules", "stats", "botErrors", "failKinds"]) for (const [x, n] of Object.entries(b[k])) a[k][x] = (a[k][x] || 0) + n;
  for (const [rd, e] of Object.entries(b.econ)) { const t = (a.econ[rd] ||= { n: 0 }); for (const [x, n] of Object.entries(e)) t[x] = (t[x] || 0) + n; }
  a.crashes.push(...b.crashes.slice(0, Math.max(0, 20 - a.crashes.length)));
  a.fails.push(...b.fails.slice(0, Math.max(0, 60 - a.fails.length)));
  a.maxCash = Math.max(a.maxCash, b.maxCash);
  a.spanDays = Math.max(a.spanDays, b.spanDays);
  a.slowestGameMs = Math.max(a.slowestGameMs, b.slowestGameMs);
  a.maxActions = Math.max(a.maxActions, b.maxActions);
  return a;
}

const t0 = Date.now();
const total = emptySummary();
const tasks = [];
for (let i = from; i < from + games; i += chunk) tasks.push({ mode, from: i, to: Math.min(from + games, i + chunk), rounds, maxSteps, light });
let done = 0;
let lastPrint = 0;
const fmt = (s) => (s < 90 ? `${s.toFixed(0)}s` : `${(s / 60).toFixed(1)}min`);
function progress(force) {
  const now = Date.now();
  if (!force && now - lastPrint < 15000) return;
  lastPrint = now;
  const secs = (now - t0) / 1000;
  const rate = done / secs;
  if (!quiet) console.log(`[mass:${mode}] ${done}/${games} games, ${total.actions} actions, ${(total.actions / secs).toFixed(0)} actions/s, ${rate.toFixed(1)} games/s, ETA ${fmt((games - done) / Math.max(rate, 1e-9))}, failing games ${total.failGames}, crashes ${total.crashes.length}`);
}

const workerUrl = new URL("./worker.mjs", import.meta.url);
await new Promise((resolve) => {
  let alive = 0;
  const n = Math.max(1, Math.min(workers, tasks.length));
  for (let w = 0; w < n; w++) {
    const wk = new Worker(fileURLToPath(workerUrl), { workerData: { isWorker: true } });
    alive++;
    const next = () => { const t = tasks.shift(); if (t) wk.postMessage(t); else wk.postMessage({ type: "exit" }); };
    wk.on("message", (m) => {
      if (m.type === "ready") return next();
      if (m.type === "chunk") { merge(total, m.summary); done += m.to - m.from; progress(false); next(); }
    });
    wk.on("error", (e) => { total.crashes.push("worker error: " + (e.stack || e.message)); });
    wk.on("exit", () => { if (--alive === 0) resolve(); });
  }
});
progress(true);

const secs = (Date.now() - t0) / 1000;
const combos = mode === "classic" ? CLASSIC_COMBOS.length : ENDLESS_COMBOS.length;
const top = (o, n = 12) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k} ${v}`).join(", ");
const actionsLine = top(Object.fromEntries(Object.entries(total.stats).filter(([k]) => k.startsWith("a:")).map(([k, v]) => [k.slice(2), v])), 40);
const lines = [
  `## ${mode} — ${total.games} games${mode !== "classic" ? `, up to ${rounds} rounds each` : ""} (${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC)`,
  "",
  `- command: \`node tests/mass-sim.mjs ${args.join(" ")}\``,
  `- wall time ${fmt(secs)} on ${Math.min(workers, tasks.length + workers)} worker threads (${os.cpus().length} CPUs, Node ${process.version}); ${total.actions.toLocaleString("en")} engine calls (${(total.actions / secs).toFixed(0)}/s), ${total.rounds.toLocaleString("en")} rounds; slowest game ${(total.slowestGameMs / 1000).toFixed(1)} s, longest game ${total.maxActions} calls`,
  `- player counts: ${Object.entries(total.players).sort().map(([k, v]) => `${k} ${v}`).join(", ")}; settings combos used ${Object.keys(total.settingsSeen).length} of ${combos} (${mode === "classic" ? "auction × pot × evenBuild × roundLimit 0/10/20/30 × doubleSalary × wildernessRent × startMoney 1000/1600/3000" : "auction × pot × evenBuild × doubleSalary × wildernessRent × startMoney, roundLimit 30 on 1/8 of games"}); some tables with server bots and auto-play`,
  `- ended: ${JSON.stringify(total.ended)}; not ended ${total.capped}`,
  `- **invariant failures: ${total.failCount} in ${total.failGames} games; crashes: ${total.crashes.length}**`,
  ...Object.entries(total.failKinds || {}).sort((x, y) => y[1] - x[1]).map(([m, n]) => `  - ${n}× ${m}`),
  `- rule checks: ${top(total.rules, 40)}`,
  `- chaos: ${top(Object.fromEntries(Object.entries(total.stats).filter(([k]) => !k.startsWith("a:"))), 20)}`,
  `- engine calls by action: ${actionsLine}`,
  `- driver (non-fuzz) actions the engine refused: ${top(total.botErrors) || "none"}; steps not verifiable (events beyond the 40-event window): ${total.unverifiable}`,
];
if (mode !== "classic" || Object.keys(total.econ).length) {
  lines.push(`- richest player ever: ${total.maxCash}${total.spanDays ? `; longest game spanned ${total.spanDays.toFixed(1)} days of fake clock` : ""}`, "", "Economy (means over games at round checkpoints):", "", econTable(total.econ));
}
if (total.fails.length) lines.push("", "Failures (first ones):", "", "```", ...total.fails, "```");
if (total.crashes.length) lines.push("", "Crashes:", "", "```", ...total.crashes, "```");
const report = lines.join("\n");
console.log("\n" + report + "\n");
if (opt("json")) fs.writeFileSync(opt("json"), JSON.stringify({ mode, games, rounds, secs, total }, null, 1));
if (opt("md")) fs.appendFileSync(opt("md"), "\n" + report + "\n");
process.exit(total.failCount || total.crashes.length ? 1 : 0);
