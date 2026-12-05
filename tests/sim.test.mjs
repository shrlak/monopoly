// Seeded bot games against server/engine.js (v2: 40 squares, classic mode) with invariants checked after EVERY
// action, plus scripted-dice scenarios. The checker lives in tests/invariants.mjs (shared with endless.test.mjs,
// save-resume.test.mjs and the mass simulator tests/mass-sim.mjs).
// Run: node --test tests/sim.test.mjs        (default 1000 games, ~1–2 min)
//      SIM_GAMES=20000 node --test tests/sim.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { SQUARES, GROUPS, RULES, WILDERNESS } from "../server/board.js";
import * as BOTS from "./bots.mjs";
import { runGameWith, mulberry32, setupGame, unmortgageCost, mortgageFeeOf } from "./bots.mjs";
import { runChecked, newCtx, checkStep, TOTAL_CARDS, SUPPLY, classicGameOpts } from "./invariants.mjs";

const E = await import("../server/engine.js");

const GAMES = Number(process.env.SIM_GAMES || 1000);
const MAX_STEPS = Number(process.env.SIM_MAX_STEPS || 30000);

test(`sim: ${GAMES} seeded classic games, invariants after every action`, { timeout: 60 * 60 * 1000 }, () => {
  const t0 = Date.now();
  const totals = { games: 0, ended: 0, capped: 0, actions: 0, errors: 0, fuzz: 0, unverifiable: 0, reasons: {}, bankrupts: 0, bids: 0, trades: 0, skips: 0, timeouts: 0, debts: 0, pauses: 0, roundTrips: 0, rejoins: 0, botPolls: 0, autoOn: 0 };
  const allFails = [];
  const samples = [];
  const rules = newCtx(0).rules;
  const botErrors = {};
  const crashes = [];
  const knownBugs = [];
  for (let g = 0; g < GAMES; g++) {
    const o = classicGameOpts(g, { maxSteps: MAX_STEPS });
    const { players, settings, seed } = o;
    const { out, ctx, fails, crash, known } = runChecked(E, runGameWith, o, { samples, rules });
    for (const m of known || []) knownBugs.push(`seed ${seed}: ${m}`);
    if (crash) { crashes.push(`seed ${seed} (${players}p ${JSON.stringify(settings)}): ${crash}`); continue; }
    totals.games++;
    const s = out.stats;
    totals.actions += s.steps;
    totals.errors += s.errors;
    totals.fuzz += s.fuzz;
    totals.skips += s.skips;
    totals.timeouts += s.timeouts;
    totals.pauses += s.pauses;
    totals.roundTrips += s.roundTrips;
    totals.rejoins += s.rejoins;
    totals.botPolls += s.botPolls;
    totals.autoOn += s.autoOn;
    totals.unverifiable += ctx.unverifiable;
    for (const [k, n] of Object.entries(s.errorsByAction)) if (!k.startsWith("fuzz:") && !k.startsWith("expected:") && !k.startsWith("stale:") && !k.startsWith("probe:")) botErrors[k] = (botErrors[k] || 0) + n;
    totals.bids += s.actions.bid || 0;
    totals.trades += s.actions.respondTrade || 0;
    totals.debts += (s.actions.payDebt || 0) + (s.actions.bankrupt || 0);
    totals.bankrupts += out.view.players.filter((p) => p.bankrupt).length;
    if (out.ended) {
      totals.ended++;
      const r = out.view.result?.reason;
      totals.reasons[r] = (totals.reasons[r] || 0) + 1;
    } else {
      totals.capped++;
      if (allFails.length < 50) allFails.push(`seed ${seed} (${players}p ${JSON.stringify(settings)}): not ended after ${MAX_STEPS} actions, round ${out.view.turn?.round}`);
    }
    for (const m of fails) if (allFails.length < 200) allFails.push(`seed ${seed} (${players}p): ${m}`);
  }
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`\n[sim] ${totals.games} games, ${totals.actions} actions in ${secs}s` +
    `\n[sim] ended ${totals.ended} (${JSON.stringify(totals.reasons)}), capped ${totals.capped}, crashes ${crashes.length}` +
    `\n[sim] engine errors ${totals.errors} (fuzz ${totals.fuzz}), bids ${totals.bids}, trade answers ${totals.trades}, debt resolutions ${totals.debts}, bankrupt players ${totals.bankrupts}, skipTurn ${totals.skips}, clock jumps ${totals.timeouts}` +
    `\n[sim] pauses ${totals.pauses}, JSON round trips ${totals.roundTrips}, PIN rejoins ${totals.rejoins}, server-bot polls ${totals.botPolls}, auto-play on ${totals.autoOn}` +
    `\n[sim] rule checks: ${JSON.stringify(rules)}` +
    `\n[sim] bot (non-fuzz) errors ${JSON.stringify(botErrors)}` +
    `\n[sim] steps whose events fell out of the 40-event window (not verifiable) ${totals.unverifiable}` +
    `\n[sim] invariant failures ${allFails.length}${allFails.length ? "\n  " + [...new Set(allFails.map((s) => s.replace(/^seed \d+ \(\dp[^)]*\): /, "")))].slice(0, 25).join("\n  ") : ""}`);
  if (knownBugs.length) console.log(`[sim] KNOWN ENGINE BUG (tests/README.md, Bugs found 4) seen ${knownBugs.length}× — not failing this test (STRICT_KNOWN=1 to fail):\n  ${knownBugs.slice(0, 3).join("\n  ")}`);
  if (samples.length) console.log("[sim] first failing steps:\n" + samples.map((s) => JSON.stringify(s)).join("\n"));
  if (crashes.length) console.log("[sim] crashes:\n  " + crashes.slice(0, 10).join("\n  "));
  assert.deepEqual(crashes.slice(0, 10), [], "engine threw");
  assert.equal(allFails.length, 0, "invariants broken (see log above)");
  assert.ok(totals.ended / totals.games > 0.99, `too many games did not end: ${totals.capped}`);
});

test("sim: same seed → same game (deterministic with injected rng and clock)", () => {
  const a = runGameWith(E, { players: 4, seed: 77, settings: {}, maxSteps: 3000 });
  const b = runGameWith(E, { players: 4, seed: 77, settings: {}, maxSteps: 3000 });
  const strip = (v) => {
    let js = JSON.stringify({ ...v, serverNow: 0, code: 0, myPin: 0 });
    for (const p of v.players) js = js.split(p.id).join("@" + p.name);
    return js;
  };
  assert.equal(strip(a.view), strip(b.view));
});

test("sim: server bots and auto-play players finish a game with the humans (clock driven by polls)", () => {
  for (const [players, bots, seed] of [[4, 3, 501], [5, 2, 502], [8, 7, 503], [2, 1, 504]]) {
    const { out, fails, crash, ctx } = runChecked(E, runGameWith, { players, bots, seed, settings: { roundLimit: 20, auction: true }, maxSteps: 60000, autoRate: 0.003 });
    assert.equal(crash, null, crash);
    assert.deepEqual(fails.slice(0, 5), [], `seed ${seed}`);
    assert.equal(out.view.phase, "ended", `seed ${seed}: not ended (round ${out.view.turn?.round})`);
    assert.equal(out.view.players.filter((p) => p.isBot).length, bots);
    assert.ok(ctx.rules.botSteps > 0, "server bots moved");
  }
});

test("sim: 13 s after the last bid the auction closes on the next call", () => {
  for (let seed = 1; seed < 300; seed++) {
    const g = setupGame(E, { players: 3, seed, settings: { auction: true } });
    const ids = g.seats.map((p) => p.id);
    for (let k = 0; k < 200; k++) {
      const v = E.viewFor(g.state, ids[0], g.now);
      if (v.phase !== "playing") break;
      const cur = v.turn.playerId;
      let body;
      if (v.turn.stage === "buy") body = { action: "decline" };
      else if (v.turn.stage === "roll" || v.turn.stage === "wilderness") body = { action: "roll" };
      else if (v.turn.stage === "done") body = { action: "endTurn" };
      else if (v.turn.stage === "auction") {
        const bidder = ids.find((id) => id !== cur);
        g.now += 1000;
        const r = E.applyAction(g.state, { action: "bid", playerId: bidder, amount: 10 }, { now: g.now, rng: g.rng });
        assert.ok(!r.error, r.error);
        const mid = E.viewFor(g.state, ids[0], g.now);
        assert.equal(mid.auction.highBidderId, bidder);
        assert.ok(mid.auction.endsAt >= g.now + 11000 && mid.auction.endsAt <= g.now + 13000, `endsAt ${mid.auction.endsAt - g.now}ms after bid`);
        g.now += 13000;
        E.applyAction(g.state, { action: "state", playerId: ids[0] }, { now: g.now, rng: g.rng });
        const end = E.viewFor(g.state, ids[0], g.now);
        assert.equal(end.auction, null, "auction closed by time");
        assert.equal(end.squares[mid.auction.square]?.ownerId, bidder);
        const ev = end.events.find((e) => e.type === "auctionEnd");
        assert.ok(ev && ev.winnerId === bidder && ev.amount === 10);
        return;
      } else if (v.turn.stage === "debt") body = { action: "bankrupt" };
      else break;
      g.now += 1000;
      E.applyAction(g.state, { ...body, playerId: v.debt ? v.debt.playerId : cur }, { now: g.now, rng: g.rng });
    }
  }
  assert.fail("no auction happened in 300 seeds");
});

// ---------- scripted-dice scenarios ----------
// die = 1 + floor(rng*6), so face f comes from (f - 0.5) / 6
function scriptedRng(seed) {
  const fallback = mulberry32(seed);
  const q = [];
  const r = () => (q.length ? q.shift() : fallback());
  r.dice = (...faces) => { for (const f of faces) q.push((f - 0.5) / 6); };
  return r;
}
export function table(players, settings, seed = 5) {
  const g = setupGame(E, { players, seed, settings });
  const rng = scriptedRng(seed);
  const ids = g.seats.map((p) => p.id);
  const view = (who = ids[0]) => E.viewFor(g.state, who, g.now);
  const act = (pid, action, extra = {}) => {
    g.now += 1000;
    const r = E.applyAction(g.state, { action, playerId: pid, ...extra }, { now: g.now, rng });
    assert.ok(!r.error, `${action}: ${r.error}`);
    return view();
  };
  const tryAct = (pid, action, extra = {}) => { g.now += 1000; return E.applyAction(g.state, { action, playerId: pid, ...extra }, { now: g.now, rng }); };
  return { g, rng, ids, view, act, tryAct };
}
const evSince = (v, id) => v.events.filter((e) => e.id > id);
const lastId = (v) => v.events.at(-1)?.id ?? 0;
const P = (v, id) => v.players.find((p) => p.id === id);

test("scenario: third doubles → 광야; three failed tries → fine and forced move; doubles in 광야 → leave without extra roll", () => {
  const T = table(2, { auction: false });
  let v = T.view();
  const A = v.turn.playerId;
  const B = v.players.find((p) => p.id !== A).id;
  T.rng.dice(2, 2); // 0 → 4 감사 헌금 (150), roll again
  v = T.act(A, "roll");
  assert.equal(P(v, A).pos, 4);
  assert.equal(P(v, A).cash, 1600 - SQUARES[4].amount);
  assert.equal(v.turn.stage, "roll");
  T.rng.dice(4, 4); // → 12 야곱의 우물, decline (auction off) → roll again
  v = T.act(A, "roll");
  assert.equal(v.turn.stage, "buy");
  assert.deepEqual(v.pendingBuy, { square: 12, price: SQUARES[12].price });
  v = T.act(A, "decline");
  assert.equal(v.turn.stage, "roll");
  assert.equal(v.squares[12], undefined);
  let mark = lastId(v);
  T.rng.dice(5, 5); // third doubles → 광야, no move by dice, turn ends
  v = T.act(A, "roll");
  assert.equal(P(v, A).pos, WILDERNESS);
  assert.equal(P(v, A).inWilderness, true);
  assert.equal(v.turn.stage, "done");
  let ev = evSince(v, mark);
  assert.ok(ev.some((e) => e.type === "wilderness" && e.reason === "doubles"));
  assert.ok(!ev.some((e) => e.type === "salary"));
  v = T.act(A, "endTurn");
  assert.equal(v.turn.playerId, B);
  const quietB = () => { T.rng.dice(1, 2); let w = T.act(B, "roll"); if (w.turn.stage === "buy") w = T.act(B, "decline"); assert.equal(w.turn.stage, "done", JSON.stringify(w.turn)); return T.act(B, "endTurn"); };
  v = quietB(); // B → 3
  assert.equal(v.turn.stage, "wilderness");
  assert.ok(T.tryAct(A, "endTurn").error, "must act in 광야 first");
  T.rng.dice(1, 2);
  v = T.act(A, "roll");
  assert.equal(P(v, A).pos, WILDERNESS);
  assert.equal(P(v, A).wildernessTries, 1);
  assert.equal(v.turn.stage, "done");
  v = T.act(A, "endTurn");
  v = quietB(); // B → 6
  T.rng.dice(2, 3);
  v = T.act(A, "roll");
  assert.equal(P(v, A).wildernessTries, 2);
  v = T.act(A, "endTurn");
  v = quietB(); // B → 9
  mark = lastId(v);
  const cashBefore = P(v, A).cash;
  T.rng.dice(1, 3); // third failed try: pay 50, move 10 → 14 실로
  v = T.act(A, "roll");
  assert.equal(P(v, A).inWilderness, false);
  assert.equal(P(v, A).pos, 14);
  assert.equal(P(v, A).cash, cashBefore - RULES.wildernessFine);
  assert.ok(evSince(v, mark).some((e) => e.type === "leaveWilderness" && e.how === "forced"));
  assert.equal(v.turn.stage, "buy");
  v = T.act(A, "decline");
  assert.equal(v.turn.stage, "done");
  v = T.act(A, "endTurn");
  v = quietB(); // B → 12
  T.rng.dice(6, 5); // 14 → 25 갈릴리 호숫길, decline
  v = T.act(A, "roll");
  if (v.turn.stage === "buy") v = T.act(A, "decline");
  v = T.act(A, "endTurn");
  v = quietB(); // B → 15
  T.rng.dice(2, 3); // 25 → 30 고래 뱃속
  mark = lastId(v);
  v = T.act(A, "roll");
  assert.equal(P(v, A).pos, WILDERNESS);
  assert.equal(P(v, A).inWilderness, true);
  ev = evSince(v, mark);
  assert.ok(ev.some((e) => e.type === "wilderness" && e.reason === "whale"));
  assert.ok(!ev.some((e) => e.type === "salary"), "no salary on the way to 광야");
  v = T.act(A, "endTurn");
  v = quietB(); // B → 18
  T.rng.dice(3, 3); // doubles in 광야 → leave, 10 → 16 라마, no extra roll
  mark = lastId(v);
  v = T.act(A, "roll");
  assert.equal(P(v, A).inWilderness, false);
  assert.equal(P(v, A).pos, 16);
  assert.ok(evSince(v, mark).some((e) => e.type === "leaveWilderness" && e.how === "doubles"));
  if (v.turn.stage === "buy") v = T.act(A, "decline");
  assert.equal(v.turn.stage, "done", "no extra roll after leaving 광야 with doubles");
});

test("scenario: payFine and useCard in 광야, then a normal roll", () => {
  const T = table(2, { auction: false }, 9);
  let v = T.view();
  const A = v.turn.playerId;
  const B = v.players.find((p) => p.id !== A).id;
  T.rng.dice(5, 5); // → 10 (visiting), roll again
  v = T.act(A, "roll");
  assert.equal(P(v, A).inWilderness, false);
  T.rng.dice(6, 5); // → 21 니느웨
  v = T.act(A, "roll");
  if (v.turn.stage === "buy") v = T.act(A, "decline");
  v = T.act(A, "endTurn");
  T.rng.dice(1, 2); v = T.act(B, "roll"); if (v.turn.stage === "buy") v = T.act(B, "decline");
  v = T.act(B, "endTurn");
  T.rng.dice(4, 5); // 21 → 30 고래 뱃속 → 광야
  v = T.act(A, "roll");
  assert.equal(P(v, A).inWilderness, true);
  v = T.act(A, "endTurn");
  T.rng.dice(1, 2); v = T.act(B, "roll"); if (v.turn.stage === "buy") v = T.act(B, "decline");
  v = T.act(B, "endTurn");
  assert.ok(T.tryAct(A, "useCard").error, "no card → error");
  const cash = P(v, A).cash;
  v = T.act(A, "payFine");
  assert.equal(P(v, A).cash, cash - 50);
  assert.equal(P(v, A).inWilderness, false);
  assert.equal(v.turn.stage, "roll");
  T.rng.dice(1, 2);
  v = T.act(A, "roll");
  assert.equal(P(v, A).pos, 13);
});

test("scenario: auction — anyone incl. the decliner bids; ≥ 10 and above the high bid; within cash; all others passing ends it", () => {
  const T = table(3, { auction: true }, 21);
  let v = T.view();
  const A = v.turn.playerId;
  const [B, C] = v.players.filter((p) => p.id !== A).map((p) => p.id);
  T.rng.dice(1, 2); // 0 → 3 브엘세바
  v = T.act(A, "roll");
  assert.equal(v.turn.stage, "buy");
  v = T.act(A, "decline");
  assert.equal(v.turn.stage, "auction");
  assert.equal(v.auction.square, 3);
  assert.ok(T.tryAct(B, "bid", { amount: 5 }).error, "below 10");
  assert.ok(T.tryAct(B, "bid", { amount: 99999 }).error, "more than cash");
  v = T.act(B, "bid", { amount: 40 });
  assert.ok(T.tryAct(C, "bid", { amount: 40 }).error, "must beat the high bid");
  v = T.act(C, "bid", { amount: 41 }); // a step of 1 is fine
  v = T.act(A, "bid", { amount: 45 }); // the player who declined may bid too
  assert.equal(v.auction.highBidderId, A);
  assert.ok(T.tryAct(A, "proposeTrade", { toId: B, give: { money: 10 }, get: {} }).error, "no trades during auction");
  v = T.act(B, "passBid");
  assert.ok(v.auction, "C has not passed yet");
  v = T.act(C, "passBid");
  assert.equal(v.auction, null);
  assert.equal(v.squares[3].ownerId, A);
  assert.equal(P(v, A).cash, 1600 - 45);
  assert.equal(v.turn.playerId, A);
  assert.equal(v.turn.stage, "done");
});

test("scenario: build needs the whole group, evenly, from the stock; sells evenly; mortgage blocked by buildings", () => {
  const T = table(2, { auction: false }, 33);
  let v = T.view();
  const A = v.turn.playerId;
  const B = v.players.find((p) => p.id !== A).id;
  assert.deepEqual(v.supply, SUPPLY);
  T.rng.dice(1, 2); v = T.act(A, "roll"); v = T.act(A, "buy"); // → 3 브엘세바
  assert.ok(T.tryAct(A, "build", { square: 3 }).error, "needs whole group");
  v = T.act(A, "endTurn");
  const quietB = () => { T.rng.dice(1, 2); let w = T.act(B, "roll"); if (w.turn.stage === "buy") w = T.act(B, "decline"); return T.act(B, "endTurn"); };
  T.rng.dice(2, 3); v = T.act(B, "roll"); if (v.turn.stage === "buy") v = T.act(B, "decline"); v = T.act(B, "endTurn"); // B → 5
  T.rng.dice(6, 5); v = T.act(A, "roll"); if (v.turn.stage === "buy") v = T.act(A, "decline"); v = T.act(A, "endTurn"); // A 3 → 14
  v = quietB(); // B → 8
  T.rng.dice(6, 5); v = T.act(A, "roll"); if (v.turn.stage === "buy") v = T.act(A, "decline"); v = T.act(A, "endTurn"); // 14 → 25
  v = quietB(); // B → 11
  T.rng.dice(4, 3); v = T.act(A, "roll"); if (v.turn.stage === "buy") v = T.act(A, "decline"); v = T.act(A, "endTurn"); // 25 → 32
  v = quietB(); // B → 14
  T.rng.dice(4, 5); v = T.act(A, "roll"); // 32 → 1 (passes 0: +200)
  assert.equal(P(v, A).pos, 1);
  v = T.act(A, "buy");
  const cash0 = P(v, A).cash;
  v = T.act(A, "build", { square: 1 });
  assert.equal(v.squares[1].level, 1);
  assert.equal(v.supply.house, SUPPLY.house - 1);
  assert.equal(P(v, A).cash, cash0 - GROUPS.patriarchs.build);
  assert.ok(T.tryAct(A, "build", { square: 1 }).error, "even building: 3 first");
  v = T.act(A, "build", { square: 3 });
  v = T.act(A, "build", { square: 3 });
  assert.equal(v.supply.house, SUPPLY.house - 3);
  assert.ok(T.tryAct(A, "sell", { square: 1 }).error, "even selling: 3 first");
  assert.ok(T.tryAct(A, "mortgage", { square: 1 }).error, "no mortgage with buildings in group");
  assert.ok(T.tryAct(B, "build", { square: 1 }).error, "not owner");
  const c1 = P(T.view(), A).cash;
  v = T.act(A, "sell", { square: 3 });
  assert.equal(v.squares[3].level, 1);
  assert.equal(v.supply.house, SUPPLY.house - 2);
  assert.equal(P(v, A).cash, c1 + GROUPS.patriarchs.build / 2);
  v = T.act(A, "sell", { square: 3 });
  v = T.act(A, "sell", { square: 1 });
  assert.equal(v.supply.house, SUPPLY.house);
  v = T.act(A, "mortgage", { square: 1 });
  assert.equal(v.squares[1].mortgaged, true);
  assert.ok(T.tryAct(A, "build", { square: 3 }).error, "no building with a mortgaged square in the group");
  const c2 = P(v, A).cash;
  v = T.act(A, "unmortgage", { square: 1 });
  assert.equal(P(v, A).cash, c2 - unmortgageCost(1));
});

test("scenario: receiving a mortgaged square → fee choice (keep: 10 % now and full 110 % later; lift: 110 % now); blocks roll/trade", () => {
  const T = table(2, { auction: false }, 41);
  let v = T.view();
  const A = v.turn.playerId;
  const B = v.players.find((p) => p.id !== A).id;
  T.rng.dice(1, 2); v = T.act(A, "roll"); v = T.act(A, "buy"); // A owns 3 브엘세바 (mortgage 35)
  v = T.act(A, "mortgage", { square: 3 });
  const m = SQUARES[3].mortgage;
  v = T.act(A, "proposeTrade", { toId: B, give: { squares: [3], money: 0, cards: 0 }, get: { squares: [], money: 10, cards: 0 } });
  const tr = v.trades.at(-1);
  const b0 = P(v, B).cash;
  v = T.act(B, "respondTrade", { tradeId: tr.id, accept: true });
  assert.equal(v.squares[3].ownerId, B);
  assert.equal(v.squares[3].mortgaged, true, "a traded square stays mortgaged");
  assert.deepEqual(v.mortgageFees.map((f) => ({ ...f })), [{ playerId: B, square: 3, fee: mortgageFeeOf(3), liftCost: unmortgageCost(3) }]);
  assert.equal(mortgageFeeOf(3), Math.ceil(m / 10));
  v = T.act(A, "endTurn");
  assert.equal(v.turn.playerId, B);
  assert.ok(T.tryAct(B, "roll").error, "pending fee blocks roll");
  assert.ok(T.tryAct(B, "proposeTrade", { toId: A, give: { money: 10 }, get: {} }).error, "pending fee blocks trade offers");
  assert.ok(T.tryAct(B, "mortgageFee", { square: 1, lift: false }).error, "no fee pending on another square");
  v = T.act(B, "mortgageFee", { square: 3, lift: false });
  assert.equal(P(v, B).cash, b0 - 10 - mortgageFeeOf(3));
  assert.equal(v.squares[3].mortgaged, true);
  assert.deepEqual(v.mortgageFees, []);
  const ev = v.events.filter((e) => e.type === "mortgageFee").at(-1);
  assert.ok(ev && ev.playerId === B && ev.square === 3 && ev.lift === false && ev.amount === mortgageFeeOf(3), JSON.stringify(ev));
  T.rng.dice(1, 2); v = T.act(B, "roll"); if (v.turn.stage === "buy") v = T.act(B, "decline");
  const b1 = P(v, B).cash;
  v = T.act(B, "unmortgage", { square: 3 });
  assert.equal(P(v, B).cash, b1 - unmortgageCost(3), "a later unmortgage still pays the full 110 %");
  // lift variant: B mortgages again and hands it back; A lifts at once
  v = T.act(B, "mortgage", { square: 3 });
  v = T.act(B, "proposeTrade", { toId: A, give: { squares: [3], money: 0, cards: 0 }, get: { squares: [], money: 1, cards: 0 } });
  v = T.act(A, "respondTrade", { tradeId: v.trades.at(-1).id, accept: true });
  const a0 = P(v, A).cash;
  v = T.act(A, "mortgageFee", { square: 3, lift: true });
  assert.equal(P(v, A).cash, a0 - unmortgageCost(3));
  assert.equal(v.squares[3].mortgaged, false);
});

test("scenario: trade swaps squares, money and 구원의 손길; max 3 open offers", () => {
  for (let seed = 1; seed < 400; seed++) {
    const T = table(3, { auction: false }, seed);
    let v = T.view();
    let found = null;
    for (let k = 0; k < 600 && v.phase === "playing" && !found; k++) {
      const cur = v.turn.playerId;
      if (v.turn.stage === "buy") v = T.act(cur, P(v, cur).cash > v.pendingBuy.price + 200 ? "buy" : "decline");
      else if (v.turn.stage === "roll" || v.turn.stage === "wilderness") v = T.act(cur, "roll");
      else if (v.turn.stage === "done") v = T.act(cur, "endTurn");
      else if (v.turn.stage === "debt") { const d = v.debt.playerId; v = T.act(d, P(v, d).cash >= v.debt.amount ? "payDebt" : "bankrupt"); }
      else break;
      const holder = v.players.find((p) => p.freeCards > 0 && !p.bankrupt);
      const other = holder && v.players.find((p) => p.id !== holder.id && !p.bankrupt && Object.values(v.squares).some((s) => s.ownerId === p.id && !s.mortgaged));
      if (holder && other && v.phase === "playing" && !v.debt && !v.auction && !v.mortgageFees.length) found = { holder, other };
    }
    if (!found) continue;
    const { holder, other } = found;
    const sq = Number(Object.keys(v.squares).find((k) => v.squares[k].ownerId === other.id && !v.squares[k].level && !v.squares[k].mortgaged));
    if (!Number.isInteger(sq)) continue;
    const h0 = holder.cash, o0 = other.cash;
    const r = T.tryAct(holder.id, "proposeTrade", { toId: other.id, give: { squares: [], money: 30, cards: 1 }, get: { squares: [sq], money: 0, cards: 0 } });
    assert.ok(!r.error, r.error);
    v = T.view();
    const tr = v.trades.at(-1);
    assert.equal(tr.fromId, holder.id);
    assert.ok(T.tryAct(holder.id, "respondTrade", { tradeId: tr.id, accept: true }).error, "proposer can't accept own offer");
    v = T.act(other.id, "respondTrade", { tradeId: tr.id, accept: true });
    assert.equal(v.squares[sq].ownerId, holder.id);
    assert.equal(P(v, holder.id).cash, h0 - 30);
    assert.equal(P(v, other.id).cash, o0 + 30);
    assert.equal(P(v, other.id).freeCards, other.freeCards + 1);
    assert.equal(v.trades.length, 0);
    for (let i = 0; i < 3; i++) assert.ok(!T.tryAct(holder.id, "proposeTrade", { toId: other.id, give: { money: 10 }, get: {} }).error);
    assert.ok(T.tryAct(holder.id, "proposeTrade", { toId: other.id, give: { money: 10 }, get: {} }).error, "4th open offer refused");
    const t0 = T.view().trades[0];
    assert.ok(T.tryAct(other.id, "cancelTrade", { tradeId: t0.id }).error);
    assert.ok(!T.tryAct(holder.id, "cancelTrade", { tradeId: t0.id }).error);
    assert.ok(T.tryAct(holder.id, "proposeTrade", { toId: other.id, give: {}, get: {} }).error, "empty");
    assert.ok(T.tryAct(holder.id, "proposeTrade", { toId: other.id, give: { money: 1e9 }, get: {} }).error, "more money than cash");
    assert.ok(T.tryAct(holder.id, "proposeTrade", { toId: holder.id, give: { money: 1 }, get: {} }).error, "self");
    return;
  }
  assert.fail("no game produced a 구원의 손길 holder");
});

test("restart: ended → lobby with same players, fresh money and stock; a second game plays to the end with invariants", () => {
  const out = runGameWith(E, { players: 4, seed: 4242, settings: { roundLimit: 10 }, maxSteps: MAX_STEPS });
  assert.equal(out.view.phase, "ended");
  const st = out.state;
  const host = out.view.hostId;
  let now = out.now + 1000;
  const others = out.view.players.filter((p) => p.id !== host);
  assert.ok(E.applyAction(st, { action: "restart", playerId: others[0].id }, { now }).error, "only host restarts");
  const vBefore = st.v;
  const r = E.applyAction(st, { action: "restart", playerId: host }, { now });
  assert.ok(!r.error, r.error);
  let v = E.viewFor(st, host, now);
  assert.equal(v.phase, "lobby");
  assert.ok(v.v > vBefore);
  assert.equal(v.players.length, 4);
  assert.deepEqual(v.squares, {});
  assert.equal(v.result, null);
  assert.deepEqual(v.supply, SUPPLY);
  for (const p of v.players) { assert.equal(p.cash, 1600); assert.equal(p.bankrupt, false); assert.equal(p.freeCards, 0); }
  assert.equal(v.decks.grace + v.decks.word, TOTAL_CARDS);
  for (const p of others) { now += 100; assert.ok(!E.applyAction(st, { action: "ready", ready: true, playerId: p.id }, { now }).error); }
  const rng = mulberry32(99);
  now += 100;
  assert.ok(!E.applyAction(st, { action: "start", playerId: host }, { now, rng }).error);
  v = E.viewFor(st, host, now);
  assert.equal(v.phase, "playing");
  const ctx = newCtx(4242);
  const fails = [];
  ctx.tokens = st.players.map((p) => p.token);
  ctx.lastEventId = v.events.at(-1).id;
  const byId = Object.fromEntries(st.players.map((p) => [p.id, p]));
  for (let step = 0; step < MAX_STEPS && v.phase === "playing"; step++) {
    const mv = BOTS.nextMove(v, rng) || { actorId: v.turn.playerId, body: { action: "state" }, advanceMs: 16000 };
    now += mv.advanceMs ?? 1500;
    const res = E.applyAction(st, { ...mv.body, playerId: mv.actorId, token: byId[mv.actorId].token }, { now, rng }) || {};
    const after = E.viewFor(st, host, now);
    checkStep({ step, body: mv.body, res, before: v, after, now }, ctx, fails);
    v = after;
  }
  assert.equal(v.phase, "ended");
  assert.deepEqual(fails.slice(0, 5), []);
});

test("viewFor is pure (does not change the state), hides tokens and other players' PINs for every viewer", () => {
  const out = runGameWith(E, { players: 5, seed: 3131, settings: { pot: true }, maxSteps: 400 });
  const before = JSON.stringify(out.state);
  for (const p of out.state.players) {
    const v = E.viewFor(out.state, p.id, out.now);
    assert.equal(v.meId, p.id);
    assert.equal(String(v.myPin), String(p.pin));
    const js = JSON.stringify(v);
    for (const q of out.state.players) assert.ok(!js.includes(q.token));
    for (const vp of v.players) assert.ok(!("pin" in vp));
  }
  const stranger = E.viewFor(out.state, "stranger", out.now);
  assert.ok(stranger.myPin == null, "a stranger gets no PIN");
  E.viewFor(out.state, null, out.now);
  assert.equal(JSON.stringify(out.state), before);
});
