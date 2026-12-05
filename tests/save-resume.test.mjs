// Save & resume (v2): pause/resume, JSON round trips across days, PIN rejoin + lockout, addBot.
// Run: node --test tests/save-resume.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { setupGame, mulberry32, DAY, NAMES, TOKEN_KEYS, GAME_ACTIONS, runGameWith } from "./bots.mjs";
import { runChecked } from "./invariants.mjs";

const E = await import("../server/engine.js");
const SAVED = /저장/;

function scriptedRng(seed) {
  const fallback = mulberry32(seed);
  const q = [];
  const r = () => (q.length ? q.shift() : fallback());
  r.dice = (...faces) => { for (const f of faces) q.push((f - 0.5) / 6); };
  return r;
}
function table(players, settings = {}, seed = 5, bots = 0) {
  const g = setupGame(E, { players, seed, settings, bots });
  const rng = scriptedRng(seed);
  const ids = g.seats.map((p) => p.id);
  const view = (who = ids[0]) => E.viewFor(g.state, who, g.now);
  const tryAct = (pid, action, extra = {}, ms = 1000) => { g.now += ms; return E.applyAction(g.state, { action, playerId: pid, ...extra }, { now: g.now, rng }); };
  const act = (pid, action, extra = {}, ms) => { const r = tryAct(pid, action, extra, ms); assert.ok(!r.error, `${action}: ${r.error}`); return view(); };
  const roundTrip = () => { g.state = JSON.parse(JSON.stringify(g.state)); };
  return { g, rng, ids, view, act, tryAct, roundTrip };
}
const P = (v, id) => v.players.find((p) => p.id === id);

test("pause/resume: host only, only while playing; game actions refused with the 저장 message; allowed actions still work", () => {
  const T = table(3, { auction: false });
  let v = T.view();
  const host = v.hostId;
  const other = T.ids.find((id) => id !== host);
  assert.ok(T.tryAct(other, "pause").error, "non-host can't pause");
  assert.ok(T.tryAct(host, "resume").error, "resume without pause");
  v = T.act(host, "pause");
  assert.ok(v.paused && v.paused.by === host);
  assert.ok(T.tryAct(host, "pause").error, "pause twice");
  const verBefore = T.g.state.v;
  for (const a of ["roll", "endTurn", "buy", "decline", "build", "mortgage", "proposeTrade", "skipTurn", "bankrupt", "payFine"]) {
    const r = T.tryAct(v.turn.playerId, a, { square: 1, toId: other, give: { money: 1 }, get: {} });
    assert.ok(r.error, `${a} refused while paused`);
    if (GAME_ACTIONS.includes(a)) assert.match(r.error, SAVED, `${a}: ${r.error}`);
  }
  // nothing moves, even after a long wait, a bot step or a state poll
  const snap = JSON.stringify(T.g.state.sq) + JSON.stringify(T.g.state.turn) + JSON.stringify(T.g.state.players.map((p) => p.cash));
  T.tryAct(other, "state", {}, 3 * DAY);
  assert.equal(JSON.stringify(T.g.state.sq) + JSON.stringify(T.g.state.turn) + JSON.stringify(T.g.state.players.map((p) => p.cash)), snap);
  // allowed while paused
  for (const a of ["state", "emote", "setAuto"]) {
    const extra = a === "emote" ? { emoji: "🙏" } : a === "setAuto" ? { on: false } : {};
    const r = T.tryAct(other, a, extra);
    assert.ok(!r.error || !SAVED.test(r.error), `${a} must not get the paused refusal: ${r.error}`);
  }
  assert.ok(T.tryAct(other, "resume").error, "non-host can't resume");
  assert.ok(T.g.state.v >= verBefore);
  v = T.act(host, "resume");
  assert.equal(v.paused, null);
  T.rng.dice(1, 2);
  v = T.act(v.turn.playerId, "roll");
  assert.notEqual(v.turn.stage, "roll");
  assert.ok(v.events.some((e) => e.type === "pause") && v.events.some((e) => e.type === "resume"));
});

test("pause in the lobby / after the end is refused", () => {
  const c = E.createState("LOB01", NAMES[0], { now: 1_780_000_000_000, tokenKey: TOKEN_KEYS[0] });
  const r = E.applyAction(c.state, { action: "pause", playerId: c.player.id }, { now: 1_780_000_001_000 });
  assert.ok(r.error);
  const T = table(2);
  T.act(T.view().hostId, "endGame");
  assert.ok(T.tryAct(T.view().hostId, "pause").error);
});

test("save → JSON → +2 days → resume: an open auction keeps its remaining time; nothing expires while saved", () => {
  for (let seed = 1; seed < 200; seed++) {
    const T = table(3, { auction: true }, seed);
    let v = T.view();
    const A = v.turn.playerId;
    T.rng.dice(1, 2); // → 3
    v = T.act(A, "roll");
    if (v.turn.stage !== "buy") continue;
    v = T.act(A, "decline");
    assert.equal(v.turn.stage, "auction");
    const B = T.ids.find((id) => id !== A);
    v = T.act(B, "bid", { amount: 20 });
    const left = v.auction.endsAt - T.g.now;
    assert.ok(left > 0);
    const host = v.hostId;
    v = T.act(host, "pause", {}, 500);
    const pausedAt = T.g.now;
    T.roundTrip();
    T.g.now += 2 * DAY;
    v = T.view();
    assert.ok(v.auction, "auction still open after 2 days of pause");
    assert.ok(T.tryAct(B, "bid", { amount: 30 }).error, "no bids while saved");
    T.roundTrip();
    T.g.now = pausedAt + 2 * DAY;
    v = T.act(host, "resume", {}, 0);
    assert.ok(v.auction, "auction open right after resume");
    const shifted = v.auction.endsAt - T.g.now;
    assert.equal(T.g.now, pausedAt + 2 * DAY);
    assert.equal(shifted, left - 500, `remaining ${shifted} ms after resume vs ${left - 500} ms at pause`);
    T.g.now += shifted + 10;
    v = T.act(B, "state", {}, 0);
    assert.equal(v.auction, null, "closes after the remaining time");
    assert.equal(v.squares[3].ownerId, B);
    return;
  }
  assert.fail("no auction in 200 seeds");
});

test("PIN: shown only to its owner; rejoin from a new device gives a new token for the same seat", () => {
  const T = table(3);
  const st = T.g.state;
  const [A, B] = T.ids;
  const vA = T.view(A);
  assert.match(vA.myPin, /^\d{4}$/);
  assert.equal(vA.myPin, st.players.find((p) => p.id === A).pin);
  assert.ok(!JSON.stringify(vA.players).includes(st.players.find((p) => p.id === B).pin + '"'), "B's PIN not in A's view");
  assert.equal(E.viewFor(st, null, T.g.now).myPin ?? null, null, "spectator gets no PIN");
  for (const p of vA.players) { assert.equal(p.pin, undefined); assert.equal(p.token, undefined); }
  const pB = st.players.find((p) => p.id === B);
  const oldToken = pB.token;
  T.roundTrip();
  T.g.now += DAY;
  const j = E.joinPlayer(T.g.state, pB.name, null, { now: T.g.now, tokenKey: "new-device", pin: pB.pin });
  assert.ok(!j.error, j.error);
  assert.equal(j.player.id, B);
  assert.notEqual(j.player.token, oldToken);
  assert.ok(j.changed);
  const v = T.view(B);
  assert.ok(v.events.some((e) => e.type === "rejoin" && e.playerId === B));
  assert.equal(P(v, B).cash, P(vA, B).cash, "same seat, same money");
  // name already used, no PIN → refused while playing
  const n = E.joinPlayer(T.g.state, pB.name, null, { now: T.g.now });
  assert.ok(n.error);
});

test("PIN: wrong PIN refused (state changes so the caller saves the count); 5 wrong in 10 min lock even the right PIN; works after 10 min", () => {
  const T = table(2);
  const B = T.ids[1];
  const pB = () => T.g.state.players.find((p) => p.id === B);
  const pin = pB().pin;
  const wrong = String((Number(pin) + 1) % 10000).padStart(4, "0");
  for (let k = 1; k <= 4; k++) {
    T.g.now += 30_000;
    const r = E.joinPlayer(T.g.state, pB().name, null, { now: T.g.now, pin: wrong });
    assert.ok(r.error, "wrong PIN refused");
    assert.equal(r.changed, true, "fail count must be saved");
    T.roundTrip(); // the count survives a save
  }
  T.g.now += 30_000;
  const lock = E.joinPlayer(T.g.state, pB().name, null, { now: T.g.now, pin: wrong });
  assert.ok(lock.error && /10분/.test(lock.error), lock.error);
  T.roundTrip();
  T.g.now += 60_000;
  const right = E.joinPlayer(T.g.state, pB().name, null, { now: T.g.now, pin });
  assert.ok(right.error && /분 뒤/.test(right.error), "right PIN refused while locked: " + right.error);
  T.g.now += 10 * 60_000;
  const ok = E.joinPlayer(T.g.state, pB().name, null, { now: T.g.now, pin });
  assert.ok(!ok.error, ok.error);
  assert.equal(ok.player.id, B);
  // old fails outside the 10-minute window don't count
  const C = table(2, {}, 7);
  const pc = C.g.state.players[1];
  const bad = String((Number(pc.pin) + 3) % 10000).padStart(4, "0");
  for (let k = 0; k < 8; k++) {
    C.g.now += 3 * 60_000; // one wrong PIN every 3 minutes → never 5 within 10 minutes
    const r = E.joinPlayer(C.g.state, pc.name, null, { now: C.g.now, pin: bad });
    assert.ok(r.error && !/여러 번/.test(r.error), `try ${k}: ${r.error}`);
  }
});

test("addBot: host only, lobby only, named 'AI 순례자 N', ready, kickable, max 8 seats", () => {
  let now = 1_780_000_000_000;
  const c = E.createState("BOT01", NAMES[0], { now, tokenKey: TOKEN_KEYS[0] });
  const st = c.state;
  const host = c.player;
  const j = E.joinPlayer(st, NAMES[1], null, { now: ++now, tokenKey: TOKEN_KEYS[1] });
  const act = (pid, body) => E.applyAction(st, { ...body, playerId: pid }, { now: (now += 500) });
  assert.ok(act(j.player.id, { action: "addBot" }).error, "non-host");
  for (let k = 0; k < 6; k++) assert.ok(!act(host.id, { action: "addBot" }).error);
  assert.equal(st.players.length, 8);
  assert.ok(act(host.id, { action: "addBot" }).error, "max 8");
  const bots = st.players.filter((p) => p.isBot);
  assert.deepEqual(bots.map((p) => p.name), [1, 2, 3, 4, 5, 6].map((k) => `AI 순례자 ${k}`));
  assert.ok(bots.every((p) => p.ready));
  assert.ok(!act(host.id, { action: "kick", targetId: bots[1].id }).error);
  assert.equal(st.players.length, 7);
  assert.ok(!act(host.id, { action: "addBot" }).error);
  assert.ok(st.players.some((p) => p.name === "AI 순례자 2"), "freed name is reused");
  assert.ok(act(host.id, { action: "setAuto", targetId: bots[0].id, on: true }).error, "bots are always automatic");
  act(j.player.id, { action: "ready", ready: true });
  assert.ok(!act(host.id, { action: "start" }).error);
  assert.ok(act(host.id, { action: "addBot" }).error, "not after start");
});

test("1 human + 3 AI: the game finishes, the bots move on polls, invariants hold", () => {
  for (const mode of ["classic", "endless"]) {
    const settings = mode === "endless" ? { mode, roundLimit: 15 } : { roundLimit: 25 };
    const { out, fails, crash } = runChecked(E, runGameWith, { players: 4, bots: 3, seed: 314 + mode.length, settings, maxSteps: 80000, fuzzRate: 0 });
    assert.equal(crash, null, crash);
    assert.deepEqual(fails, []);
    assert.equal(out.view.phase, "ended", `${mode}: ended`);
    assert.ok(out.stats.botPolls > 0);
  }
});

test("multi-day: pause → JSON → 1–3 day jumps → PIN rejoin / auto-play → resume, 300 rounds of endless", () => {
  const { out, fails, crash, tracker } = runChecked(E, runGameWith, {
    players: 5, seed: 4242, settings: { mode: "endless" }, maxRounds: 300, maxSteps: 300 * 5 * 60, fuzzRate: 0.01,
    days: { every: [20, 40] }, roundTripRate: 0.002, rejoinRate: 0.001, rareRate: 0,
  }, { light: true });
  assert.equal(crash, null, crash);
  assert.deepEqual(fails.slice(0, 5), []);
  assert.equal(out.view.phase, "ended");
  assert.ok(tracker.rounds >= 300, `rounds ${tracker.rounds}`);
  assert.ok(out.stats.dayJumps >= 5, `day jumps ${out.stats.dayJumps}`);
  assert.ok(out.stats.rejoins > 0 && out.stats.autoOn > 0);
  assert.ok(!out.view.players.some((p) => p.bankrupt));
});
