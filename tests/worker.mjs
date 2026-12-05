// Worker thread for tests/mass-sim.mjs: runs a range of seeded games with every invariant checked and posts a
// summary of the chunk back to the main thread. Messages in: {mode, from, to, rounds, maxSteps, light}.
// Messages out: {type: "chunk", summary} | {type: "ready"}.
import { parentPort, workerData } from "node:worker_threads";
import { runGameWith, DAY } from "./bots.mjs";
import { runChecked, classicGameOpts, endlessGameOpts, multiDayOpts, startOf } from "./invariants.mjs";

const E = await import(workerData?.engine || "../server/engine.js");

export function emptySummary() {
  return {
    games: 0, actions: 0, rounds: 0, ms: 0, ended: {}, capped: 0, crashes: [], fails: [], failCount: 0, failGames: 0, failKinds: {},
    players: {}, settingsSeen: {}, rules: {}, stats: {}, econ: {}, maxCash: 0, spanDays: 0, slowestGameMs: 0, maxActions: 0,
    unverifiable: 0, botErrors: {},
  };
}
const add = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };

export function runOne(mode, g, { rounds, maxSteps, light }) {
  const o = mode === "classic" ? classicGameOpts(g, { maxSteps: maxSteps || 30000 })
    : mode === "endless" ? endlessGameOpts(g, { rounds })
    : multiDayOpts(g, { rounds });
  const t0 = Date.now();
  const r = runChecked(E, runGameWith, o, { light: !!light });
  r.ms = Date.now() - t0;
  r.seed = o.seed;
  r.opts = o;
  r.fails.unshift(...(r.known || [])); // mass runs report known engine bugs as failures too
  if (r.crash) return r;
  const v = r.out.view;
  const st = r.out.stats;
  if (mode === "classic") {
    // lobby: the game ended and a (fuzz) restart was accepted in the same call — the game did end
    if (v.phase !== "ended" && !(v.phase === "lobby" && r.ctx.rules.restartedInCall)) r.fails.push(`not ended after ${st.steps} actions (round ${v.turn?.round}, phase ${v.phase})`);
  } else {
    const want = o.settings.roundLimit ? Math.min(o.settings.roundLimit, rounds) : rounds;
    if (v.phase !== "ended") r.fails.push(`not ended: round ${v.turn?.round} after ${st.steps} steps (stuck?)`);
    else if (r.tracker.rounds < want && v.result?.reason !== "lastStanding" && !st.rare) r.fails.push(`ended early in round ${r.tracker.rounds} (${v.result?.reason})`);
    if (v.players.some((p) => p.bankrupt && !r.ctx.kicked.has(p.id))) r.fails.push("a player went bankrupt in endless mode");
    if (mode === "multiday") {
      r.spanDays = (r.out.now - startOf(o.seed)) / DAY;
      if (st.dayJumps < Math.floor(rounds / 60)) r.fails.push(`only ${st.dayJumps} day jumps in ${rounds} rounds`);
    }
  }
  return r;
}

export function addResult(sum, r) {
  const o = r.opts;
  if (r.crash) { if (sum.crashes.length < 20) sum.crashes.push(`seed ${r.seed} (${o.players}p ${JSON.stringify(o.settings)}): ${r.crash}`); return sum; }
  sum.games++;
  sum.ms += r.ms;
  sum.slowestGameMs = Math.max(sum.slowestGameMs, r.ms);
  const st = r.out.stats;
  sum.actions += st.steps;
  sum.maxActions = Math.max(sum.maxActions, st.steps);
  sum.rounds += r.tracker ? r.tracker.rounds : 0;
  add(sum.players, o.players + "p");
  add(sum.settingsSeen, JSON.stringify(o.settings));
  const why = r.out.view.phase === "lobby" ? "ended, then restarted in the same call" : r.out.view.result?.reason || "not ended";
  add(sum.ended, why);
  if (r.out.view.phase === "playing") sum.capped++;
  for (const [k, n] of Object.entries(r.ctx.rules)) add(sum.rules, k, n);
  for (const k of ["fuzz", "errors", "timeouts", "skips", "rare", "roundTrips", "pauses", "pausedRefusals", "rejoins", "wrongPins", "autoOn", "botPolls", "dayJumps", "claims", "botErrors"]) add(sum.stats, k, st[k] || 0);
  for (const [k, n] of Object.entries(st.actions)) add(sum.stats, "a:" + k, n);
  for (const [k, n] of Object.entries(st.errorsByAction)) if (!k.startsWith("fuzz:") && !k.startsWith("expected:") && !k.startsWith("stale:") && !k.startsWith("probe:")) add(sum.botErrors, k, n);
  sum.unverifiable += r.ctx.unverifiable;
  if (r.tracker) {
    sum.maxCash = Math.max(sum.maxCash, r.tracker.maxCash);
    for (const [rd, e] of Object.entries(r.tracker.econ)) {
      const a = (sum.econ[rd] ||= { n: 0 });
      a.n++;
      for (const [k, x] of Object.entries(e)) a[k] = (a[k] || 0) + x;
    }
  }
  if (r.spanDays) sum.spanDays = Math.max(sum.spanDays, r.spanDays);
  if (r.fails.length) {
    sum.failGames++;
    sum.failCount += r.fails.length;
    // kinds: the message with numbers and ids blanked, cut short — to see at a glance how many different problems
    for (const m of r.fails) add(sum.failKinds, m.replace(/\[.*$/, "").replace(/\bp(?=[A-Za-z0-9]*[A-Z0-9])[A-Za-z0-9]{7}\b/g, "P").replace(/\d+/g, "N").slice(0, 110));
    for (const m of r.fails.slice(0, 3)) if (sum.fails.length < 40) sum.fails.push(`seed ${r.seed} (${o.players}p ${JSON.stringify(o.settings)}${o.bots ? `, ${o.bots} bots` : ""}): ${m}`);
    for (const s of r.ctx.samples.slice(0, 1)) if (sum.fails.length < 40) sum.fails.push("  sample " + JSON.stringify(s).slice(0, 900));
  }
  return sum;
}

if (parentPort && workerData?.isWorker) {
  parentPort.on("message", (msg) => {
    if (msg.type === "exit") process.exit(0);
    const sum = emptySummary();
    for (let g = msg.from; g < msg.to; g++) addResult(sum, runOne(msg.mode, g, msg));
    parentPort.postMessage({ type: "chunk", from: msg.from, to: msg.to, summary: sum });
  });
  parentPort.postMessage({ type: "ready" });
}
