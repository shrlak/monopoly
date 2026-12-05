#!/usr/bin/env node
// Plays full bot games against the LIVE promised-land function (real HTTP), to smoke-test a deploy.
// Not part of `node --test`.
//   node tests/live-bots.mjs --games 3 --players 4 [--seed 1] [--max-steps 4000] [--round-limit 10]
//                            [--auction on|off] [--pot on|off] [--delay 0] [--url <fnUrl>] [--key <anon>] [--quiet]
// Reads fnUrl / anonKey from web/config.js (window.BACKEND) unless --url/--key are given.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { nextMove, mulberry32, NAMES, TOKEN_KEYS } from "./bots.mjs";

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf("--" + name);
  if (i < 0) return def;
  const v = args[i + 1];
  return v === undefined || v.startsWith("--") ? true : v;
};
if (opt("help", false)) {
  console.log(readFileSync(new URL(import.meta.url)).toString().split("\n").slice(1, 6).join("\n"));
  process.exit(0);
}
const GAMES = Number(opt("games", 3));
const PLAYERS = Math.min(8, Math.max(2, Number(opt("players", 4))));
const SEED = Number(opt("seed", Date.now() % 100000));
const MAX_STEPS = Number(opt("max-steps", 4000));
const ROUND_LIMIT = Number(opt("round-limit", 10));
const onOff = (v, d) => (v === undefined ? d : v === true || v === "on" || v === "true" || v === "1");
const AUCTION = onOff(opt("auction"), true);
const POT = onOff(opt("pot"), false);
const DELAY = Number(opt("delay", 0));
const QUIET = !!opt("quiet", false);

function readBackend() {
  const src = readFileSync(new URL("../web/config.js", import.meta.url), "utf8");
  const ctx = { window: {} };
  vm.runInNewContext(src, ctx);
  return ctx.window.BACKEND || {};
}
const B = readBackend();
const FN_URL = opt("url", B.fnUrl);
const KEY = opt("key", B.anonKey);
if (!FN_URL || !KEY) {
  console.error("No function URL / anon key (web/config.js BACKEND or --url/--key).");
  process.exit(2);
}

const timings = [];
const errors = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function post(body, label) {
  const t0 = performance.now();
  let res, j;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      res = await fetch(FN_URL, {
        method: "POST",
        headers: { "content-type": "application/json", apikey: KEY },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(20000),
      });
      j = await res.json().catch(() => ({ ok: false, error: `bad json (HTTP ${res.status})` }));
      break;
    } catch (e) {
      j = { ok: false, error: "network: " + e.message, network: true };
      await sleep(500 * (attempt + 1));
    }
  }
  const ms = performance.now() - t0;
  timings.push({ action: body.action, ms });
  if (!j.ok) errors.push({ label, action: body.action, status: res?.status, error: j.error, errorKey: j.errorKey });
  return j;
}

function stats(list) {
  if (!list.length) return { n: 0 };
  const s = [...list].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return { n: s.length, median: Math.round(q(0.5)), p90: Math.round(q(0.9)), p99: Math.round(q(0.99)), max: Math.round(s.at(-1)) };
}

async function playGame(gi) {
  const rng = mulberry32(SEED + gi * 7919);
  const label = `game ${gi + 1}`;
  const t0 = Date.now();
  const host = await post({ action: "create", name: NAMES[0], tokenKey: TOKEN_KEYS[0] }, label);
  if (!host.ok) throw new Error("create failed: " + host.error);
  const code = host.code;
  const seats = [{ playerId: host.playerId, token: host.token, name: NAMES[0] }];
  for (let k = 1; k < PLAYERS; k++) {
    const j = await post({ action: "join", code, name: NAMES[k], tokenKey: TOKEN_KEYS[k] }, label);
    if (!j.ok) throw new Error(`join ${NAMES[k]} failed: ${j.error}`);
    seats.push({ playerId: j.playerId, token: j.token, name: NAMES[k] });
  }
  const byId = Object.fromEntries(seats.map((s) => [s.playerId, s]));
  const act = (s, action, extra = {}) => post({ action, code, playerId: s.playerId, token: s.token, ...extra }, label);
  let r = await act(seats[0], "settings", { settings: { auction: AUCTION, pot: POT, roundLimit: ROUND_LIMIT } });
  if (!r.ok) throw new Error("settings failed: " + r.error);
  for (const s of seats.slice(1)) {
    r = await act(s, "ready", { ready: true });
    if (!r.ok) throw new Error("ready failed: " + r.error);
  }
  r = await act(seats[0], "start");
  if (!r.ok) throw new Error("start failed: " + r.error);
  if (!QUIET) console.log(`${label}: room ${code}, ${PLAYERS} players, started`);
  let view = r.view;
  let steps = 0;
  let stuck = 0;
  while (view && view.phase === "playing" && steps < MAX_STEPS) {
    steps++;
    const mv = nextMove(view, rng, { chaos: 0.5, allowTimeouts: false });
    let reply;
    if (!mv || mv.body.action === "state") {
      // nothing to do (e.g. waiting for an auction clock): poll like a phone does
      await sleep(mv?.advanceMs ? 1000 : 300);
      const s = seats[Math.floor(rng() * seats.length)];
      reply = await act(s, "state");
      if (++stuck > 60) throw new Error("stuck: no move for 60 polls; stage " + view.turn?.stage);
    } else {
      stuck = 0;
      const s = byId[mv.actorId];
      reply = await act(s, mv.body.action, Object.fromEntries(Object.entries(mv.body).filter(([k]) => k !== "action")));
      if (!reply.ok && reply.kicked) throw new Error(`${s.name} was kicked: ${reply.error}`);
    }
    if (reply.view) view = reply.view;
    else if (!reply.ok) {
      const s = await act(seats[0], "state");
      if (s.view) view = s.view;
    }
    if (DELAY) await sleep(DELAY);
    if (!QUIET && steps % 100 === 0) console.log(`${label}: ${steps} actions, round ${view.turn?.round}, v ${view.v}`);
  }
  if (view.phase !== "ended") {
    if (!QUIET) console.log(`${label}: step cap hit, host ends the game`);
    const e = await act(seats[0], "endGame");
    if (e.view) view = e.view;
  }
  const res = view.result;
  const name = (id) => view.players.find((p) => p.id === id)?.name ?? id;
  return {
    code, steps, secs: ((Date.now() - t0) / 1000).toFixed(1), reason: res?.reason, winner: res?.winnerId ? name(res.winnerId) : null,
    ranking: (res?.ranking || []).map((x) => `${name(x.id)} ${x.worth}`).join(", "), rounds: view.turn?.round,
  };
}

console.log(`live bots → ${FN_URL}\ngames ${GAMES}, players ${PLAYERS}, seed ${SEED}, roundLimit ${ROUND_LIMIT}, auction ${AUCTION}, pot ${POT}`);
const results = [];
for (let g = 0; g < GAMES; g++) {
  try {
    const r = await playGame(g);
    results.push(r);
    console.log(`game ${g + 1}: ${r.reason} after ${r.steps} actions in ${r.secs}s (room ${r.code}) — winner ${r.winner ?? "-"} | ${r.ranking}`);
  } catch (e) {
    results.push({ failed: e.message });
    console.log(`game ${g + 1}: FAILED — ${e.message}`);
  }
}
const all = stats(timings.map((t) => t.ms));
console.log(`\nrequests ${all.n}: median ${all.median} ms, p90 ${all.p90} ms, p99 ${all.p99} ms, max ${all.max} ms`);
const byAction = {};
for (const t of timings) (byAction[t.action] ||= []).push(t.ms);
for (const [a, l] of Object.entries(byAction).sort((x, y) => y[1].length - x[1].length)) {
  const s = stats(l);
  console.log(`  ${a.padEnd(13)} n=${String(s.n).padStart(5)} median ${s.median} ms  max ${s.max} ms`);
}
const errCount = {};
for (const e of errors) {
  const k = `${e.action}: ${e.error}${e.status && e.status !== 200 ? ` (HTTP ${e.status})` : ""}`;
  errCount[k] = (errCount[k] || 0) + 1;
}
console.log(`\nerrors ${errors.length}${errors.length ? "" : " (none)"}`);
for (const [k, n] of Object.entries(errCount).sort((a, b) => b[1] - a[1]).slice(0, 30)) console.log(`  ${n}× ${k}`);
const failed = results.filter((r) => r.failed).length;
const hard = errors.filter((e) => e.status >= 500 || /network|bad json/.test(e.error || "")).length;
console.log(`\nsummary: ${results.length - failed}/${results.length} games finished, ${hard} server/network errors`);
process.exit(failed || hard ? 1 : 0);
