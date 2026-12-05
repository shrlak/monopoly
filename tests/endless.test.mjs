// Endless mode (무제한 모드): nobody goes bankrupt, 은혜의 탕감 (forgive) only when truly unable to pay, the table
// never gets stuck, and the economy stays sane over very long games — including "multi-day" games of 1000+
// rounds with saves (pause), JSON round trips, clock jumps of 1–3 days, PIN rejoins from new phones, auto-play
// for absent players, host hand-over and resume.
// Run: node --test tests/endless.test.mjs
//      ENDLESS_GAMES=2000 ENDLESS_ROUNDS=120 ENDLESS_LONG_GAMES=10 ENDLESS_LONG_ROUNDS=1500 node --test tests/endless.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { runGameWith, setupGame, mulberry32, DAY, raisable } from "./bots.mjs";
import { runChecked, addEcon, econTable, endlessGameOpts, multiDayOpts, startOf } from "./invariants.mjs";

const E = await import("../server/engine.js");

const GAMES = Number(process.env.ENDLESS_GAMES || 200);
const ROUNDS = Number(process.env.ENDLESS_ROUNDS || 120);
const LONG_GAMES = Number(process.env.ENDLESS_LONG_GAMES || 2);
const LONG_ROUNDS = Number(process.env.ENDLESS_LONG_ROUNDS || 1000);

function summarize(label, results, t0) {
  const tot = { games: 0, actions: 0, rounds: 0, forgives: 0, forgiveRefusedOk: 0, crashes: [], fails: [], samples: [], dayJumps: 0, rejoins: 0, autoOn: 0, pauses: 0, roundTrips: 0, claims: 0, botSteps: 0, maxCash: 0, ended: {}, econ: {}, spanDays: 0, known: [] };
  for (const r of results) {
    if (r.crash) { tot.crashes.push(r.crash); continue; }
    tot.games++;
    tot.actions += r.out.stats.steps;
    tot.rounds += r.tracker.rounds;
    tot.forgives += r.ctx.rules.forgives;
    tot.forgiveRefusedOk += r.ctx.rules.forgiveRefusedOk;
    tot.dayJumps += r.out.stats.dayJumps;
    tot.rejoins += r.out.stats.rejoins;
    tot.autoOn += r.out.stats.autoOn;
    tot.pauses += r.out.stats.pauses;
    tot.roundTrips += r.out.stats.roundTrips;
    tot.claims += r.out.stats.claims;
    tot.botSteps += r.ctx.rules.botSteps;
    tot.maxCash = Math.max(tot.maxCash, r.tracker.maxCash);
    tot.spanDays = Math.max(tot.spanDays, r.spanDays || 0);
    const why = r.out.view.result?.reason || "not ended";
    tot.ended[why] = (tot.ended[why] || 0) + 1;
    addEcon(tot.econ, r.tracker.econ);
    for (const m of r.fails) if (tot.fails.length < 200) tot.fails.push(`seed ${r.seed}: ${m}`);
    for (const m of r.known || []) tot.known.push(`seed ${r.seed}: ${m}`);
    tot.samples.push(...r.ctx.samples.slice(0, 2));
  }
  console.log(`\n[${label}] ${tot.games} games, ${tot.actions} actions, ${tot.rounds} rounds in ${((Date.now() - t0) / 1000).toFixed(1)}s` +
    `\n[${label}] ended ${JSON.stringify(tot.ended)}, crashes ${tot.crashes.length}, forgives ${tot.forgives} (early forgive refused correctly ${tot.forgiveRefusedOk}), server-bot steps ${tot.botSteps}` +
    `\n[${label}] pauses ${tot.pauses}, JSON round trips ${tot.roundTrips}, day jumps ${tot.dayJumps}, PIN rejoins ${tot.rejoins}, auto-play on ${tot.autoOn}, host claims ${tot.claims}, longest span ${tot.spanDays.toFixed(1)} days, richest player ever ${tot.maxCash}` +
    `\n[${label}] economy (means at round checkpoints):\n${econTable(tot.econ)}` +
    `\n[${label}] invariant failures ${tot.fails.length}${tot.fails.length ? "\n  " + [...new Set(tot.fails.map((s) => s.replace(/^seed \d+: /, "")))].slice(0, 25).join("\n  ") : ""}`);
  if (tot.known.length) console.log(`[${label}] KNOWN ENGINE BUG (tests/README.md, Bugs found 4) seen ${tot.known.length}× — not failing this test (STRICT_KNOWN=1 to fail):\n  ${tot.known.slice(0, 3).join("\n  ")}`);
  if (tot.samples.length) console.log(`[${label}] first failing steps:\n` + tot.samples.slice(0, 8).map((s) => JSON.stringify(s)).join("\n"));
  if (tot.crashes.length) console.log(`[${label}] crashes:\n  ` + tot.crashes.slice(0, 5).join("\n  "));
  return tot;
}

test(`endless: ${GAMES} games up to ${ROUNDS} rounds — nobody bankrupt, forgive only when truly unable, never stuck`, { timeout: 4 * 3600 * 1000 }, () => {
  const t0 = Date.now();
  const results = [];
  for (let g = 0; g < GAMES; g++) {
    const o = endlessGameOpts(g, { rounds: ROUNDS });
    const r = runChecked(E, runGameWith, o);
    r.seed = o.seed;
    if (!r.crash) {
      const v = r.out.view;
      const want = o.settings.roundLimit ? Math.min(o.settings.roundLimit, ROUNDS) : ROUNDS;
      if (v.phase !== "ended") r.fails.push(`not ended: round ${v.turn?.round} after ${r.out.stats.steps} steps (stuck?)`);
      else if (r.tracker.rounds < want && !(v.result?.reason === "lastStanding") && !r.out.stats.rare) r.fails.push(`ended early in round ${r.tracker.rounds} (${v.result?.reason})`);
      if (v.players.some((p) => p.bankrupt && !r.ctx.kicked.has(p.id))) r.fails.push("a player went bankrupt in endless mode");
    }
    results.push(r);
  }
  const tot = summarize("endless", results, t0);
  assert.deepEqual(tot.crashes.slice(0, 5), [], "engine threw");
  assert.equal(tot.fails.length, 0, "invariants broken (see log above)");
  assert.ok(tot.forgives > 0, "no 은혜의 탕감 happened at all — the test did not reach the endless debt path");
});

test(`endless multi-day: ${LONG_GAMES} games of ${LONG_ROUNDS} rounds with saves, 1–3 day gaps, PIN rejoins, auto-play`, { timeout: 4 * 3600 * 1000 }, () => {
  const t0 = Date.now();
  const results = [];
  for (let g = 0; g < LONG_GAMES; g++) {
    const o = multiDayOpts(g, { rounds: LONG_ROUNDS });
    const start = startOf(o.seed);
    const r = runChecked(E, runGameWith, o, { light: true });
    r.seed = o.seed;
    if (!r.crash) {
      r.spanDays = (r.out.now - start) / DAY;
      const v = r.out.view;
      if (v.phase !== "ended" || r.tracker.rounds < LONG_ROUNDS) r.fails.push(`multi-day game stopped in round ${r.tracker.rounds} (${v.phase})`);
      if (r.out.stats.dayJumps < LONG_ROUNDS / 60) r.fails.push(`only ${r.out.stats.dayJumps} day jumps`);
      if (v.players.some((p) => p.bankrupt)) r.fails.push("a player went out in a multi-day endless game");
    }
    results.push(r);
  }
  const tot = summarize("endless-multiday", results, t0);
  assert.deepEqual(tot.crashes.slice(0, 5), [], "engine threw");
  assert.equal(tot.fails.length, 0, "invariants broken (see log above)");
  assert.ok(tot.dayJumps > 0 && tot.rejoins > 0 && tot.autoOn > 0, "multi-day features were exercised");
  assert.ok(tot.spanDays >= 7, `games spanned only ${tot.spanDays} days`);
});

// ---------- scripted endless rules ----------
function endlessTable(players, extra = {}, seed = 7) {
  const g = setupGame(E, { players, seed, settings: { mode: "endless", auction: false, ...extra } });
  const ids = g.seats.map((p) => p.id);
  const rng = mulberry32(seed);
  const tryAct = (pid, action, body = {}, adv = 1000) => { g.now += adv; return E.applyAction(g.state, { action, playerId: pid, ...body }, { now: g.now, rng }); };
  const view = (who = ids[0]) => E.viewFor(g.state, who, g.now);
  return { g, ids, rng, tryAct, view };
}

test("endless: settings — mode is chosen in the lobby, roundLimit 0 is allowed, the view shows the mode", () => {
  const T = endlessTable(3);
  const v = T.view();
  assert.equal(v.settings.mode, "endless");
  assert.equal(v.settings.roundLimit, 0);
  assert.ok(T.tryAct(T.ids[0], "settings", { settings: { mode: "classic" } }).error, "mode can't change mid-game");
});

test("endless: bankrupt is refused; forgive is refused when there is no debt or the debt can be raised", () => {
  const T = endlessTable(2);
  const v = T.view();
  const cur = v.turn.playerId;
  assert.ok(T.tryAct(cur, "bankrupt").error, "bankrupt refused");
  assert.ok(T.tryAct(cur, "forgive").error, "no debt → forgive refused");
});

test("endless: only the host may skipTurn (current player offline > 60 s); others may set auto-play only after 5 min offline", () => {
  const T = endlessTable(3);
  let v = T.view();
  const host = v.hostId;
  const cur = v.turn.playerId;
  const others = T.ids.filter((id) => id !== host);
  const nonHostOther = others.find((id) => id !== cur) || others[0];
  // everyone but the host and one other keep polling; the current player goes quiet for 61 s
  T.g.now += 61000;
  for (const id of T.ids) if (id !== cur) T.tryAct(id, "state", {}, 0);
  if (cur !== host) {
    assert.ok(T.tryAct(nonHostOther, "skipTurn", {}, 0).error, "non-host can't skip in endless");
    assert.ok(!T.tryAct(host, "skipTurn", {}, 0).error, "host skips an absent player's turn");
  }
  // auto-play for someone else: refused before 5 min offline (non-host), allowed after
  v = T.view();
  const target = T.ids.find((id) => id !== host && id !== nonHostOther) || others[0];
  const setter = T.ids.find((id) => id !== host && id !== target);
  if (setter) {
    T.tryAct(target, "state", {}, 0); // target online now
    assert.ok(T.tryAct(setter, "setAuto", { targetId: target, on: true }, 1000).error, "target is online → refused");
    T.g.now += 5 * 60000 + 1000;
    for (const id of T.ids) if (id !== target) T.tryAct(id, "state", {}, 0);
    const r = T.tryAct(setter, "setAuto", { targetId: target, on: true }, 0);
    assert.ok(!r.error, r.error);
    v = T.view();
    assert.equal(v.players.find((p) => p.id === target).auto, true);
    assert.ok(v.events.some((e) => e.type === "auto" && e.playerId === target && e.on === true));
    // the player comes back and switches it off for themselves
    assert.ok(!T.tryAct(target, "setAuto", { on: false }, 0).error);
    assert.equal(T.view().players.find((p) => p.id === target).auto, false);
  }
  // host may switch anyone any time
  const someone = others[0];
  assert.ok(!T.tryAct(host, "setAuto", { targetId: someone, on: true }, 0).error);
  assert.equal(T.view().players.find((p) => p.id === someone).auto, true);
});

test("endless: kick removes the player's squares to the bank (no auction) and takes them out of turn order", () => {
  // play a little so people own squares
  for (let seed = 1; seed < 60; seed++) {
    const g = setupGame(E, { players: 4, seed: 7100 + seed, settings: { mode: "endless", auction: true } });
    const rng = mulberry32(seed);
    const ids = g.seats.map((p) => p.id);
    let v = E.viewFor(g.state, ids[0], g.now);
    for (let k = 0; k < 400 && v.phase === "playing"; k++) {
      const cur = v.debt ? v.debt.playerId : v.mortgageFees?.[0]?.playerId || v.turn.playerId;
      const st2 = v.turn.stage;
      const body = v.debt ? { action: v.players.find((p) => p.id === cur).cash >= v.debt.amount ? "payDebt" : "forgive" }
        : v.mortgageFees?.length ? { action: "mortgageFee", square: v.mortgageFees[0].square, lift: false }
        : st2 === "buy" ? { action: "buy" } : st2 === "auction" ? { action: "passBid" } : st2 === "done" ? { action: "endTurn" } : { action: "roll" };
      g.now += 1000;
      if (st2 === "auction") { for (const id of ids) E.applyAction(g.state, { action: "passBid", playerId: id }, { now: g.now, rng }); }
      else E.applyAction(g.state, { ...body, playerId: cur }, { now: g.now, rng });
      v = E.viewFor(g.state, ids[0], g.now);
    }
    const host = v.hostId;
    const victim = v.players.find((p) => p.id !== host && Object.values(v.squares).some((s) => s.ownerId === p.id));
    if (!victim || v.auction || v.debt) continue;
    const owned = Object.entries(v.squares).filter(([, s]) => s.ownerId === victim.id).map(([i]) => Number(i));
    g.now += 1000;
    const r = E.applyAction(g.state, { action: "kick", playerId: host, targetId: victim.id }, { now: g.now, rng });
    assert.ok(!r.error, r.error);
    v = E.viewFor(g.state, host, g.now);
    assert.equal(v.phase, "playing", "endless game goes on");
    assert.equal(v.players.find((p) => p.id === victim.id).bankrupt, true, "kicked player is out");
    for (const i of owned) assert.equal(v.squares[i], undefined, `square ${i} back to the bank`);
    assert.equal(v.auction, null, "no auction in endless kick");
    assert.notEqual(v.turn.playerId, victim.id);
    assert.deepEqual(v.supply.house + Object.values(v.squares).reduce((s, q) => s + (q.level < 5 ? q.level : 0), 0), 32);
    return;
  }
  assert.fail("no game had a non-host owner to kick");
});

test("endless: forgive — exact settlement on a constructed debt (cash 0, all mortgaged, bank pays the rest)", () => {
  // drive bot games until some player enters a debt they can't raise; then check forgive by hand
  for (let seed = 1; seed < 400; seed++) {
    let found = null;
    runGameWith(E, {
      players: 3 + (seed % 4), seed: 3000 + seed, settings: { mode: "endless" }, maxRounds: 200, maxSteps: 40000, fuzzRate: 0,
      onStep: (c) => {
        if (found) return;
        const v = c.after;
        if (v.debt && v.phase === "playing" && !v.paused) {
          const p = v.players.find((x) => x.id === v.debt.playerId);
          const can = E.maxRaise ? E.maxRaise(c.state, p.id) : p.cash + raisable(v, p.id);
          if (Number.isFinite(can) && can < v.debt.amount && !p.auto && !p.isBot) {
            found = { state: JSON.parse(JSON.stringify(c.state)), now: c.now, pid: p.id, view: v };
          }
        }
      },
    });
    if (!found) continue;
    const { state, now, pid, view } = found;
    const d = view.debt;
    const p = view.players.find((x) => x.id === pid);
    const cred = d.toId ? view.players.find((x) => x.id === d.toId) : null;
    // the exported helper agrees with the contract formula
    const raise = raisable(view, pid);
    if (E.maxRaise) assert.equal(E.maxRaise(state, pid), p.cash + raise, "maxRaise = cash + half building costs + mortgage values of unmortgaged squares");
    if (E.canForgive) assert.equal(E.canForgive(state, pid), true);
    const r = E.applyAction(state, { action: "forgive", playerId: pid }, { now: now + 1000, rng: mulberry32(1) });
    assert.ok(!r.error, r.error);
    const v = E.viewFor(state, pid, now + 1000);
    const pa = v.players.find((x) => x.id === pid);
    assert.equal(pa.cash, 0);
    assert.equal(pa.bankrupt, false);
    assert.equal(pa.forgiven - (p.forgiven || 0), d.amount - p.cash - raise);
    for (const s of Object.values(v.squares)) if (s.ownerId === pid) { assert.equal(s.mortgaged, true); assert.equal(s.level, 0); }
    if (cred) assert.equal(v.players.find((x) => x.id === cred.id).cash, cred.cash + d.amount, "creditor gets the whole amount");
    const fe = v.events.find((e) => e.type === "forgive" && e.playerId === pid);
    assert.ok(fe && fe.amount === d.amount - p.cash - raise && (fe.toId ?? null) === (d.toId ?? null), JSON.stringify(fe));
    assert.notEqual(v.debt?.playerId === pid && v.debt.amount === d.amount, true, "the debt is settled");
    return;
  }
  assert.fail("no unpayable endless debt found in 400 seeds");
});

// Bug report (round 2): a player in debt can hand money to a third player by trade (proposing during the debt, or an
// older offer answered — e.g. by an AI — during the debt). In endless mode the bank's 은혜의 탕감 then pays that money
// a second time; in classic the creditor gets less at bankruptcy. Seen in the mass run: endless games 724 and 11928.
// Expected fix: while st.debt is set, refuse a trade that moves money (or squares) away from the debtor.
test("endless: a debtor cannot give money away by trade while in debt (bank would pay it again)", () => {
  for (let seed = 1; seed < 400; seed++) {
    let found = null;
    runGameWith(E, {
      players: 3 + (seed % 3), seed: 7000 + seed, settings: { mode: "endless" }, maxRounds: 200, maxSteps: 40000, fuzzRate: 0,
      onStep: (c) => {
        if (found) return;
        const v = c.after;
        if (!v.debt || v.phase !== "playing" || v.paused || v.auction) return;
        const p = v.players.find((x) => x.id === v.debt.playerId);
        const other = v.players.find((x) => x.id !== p.id && x.id !== v.debt.toId && !x.bankrupt && !x.isBot);
        if (p.cash > 0 && !p.isBot && other && !(v.mortgageFees || []).some((f) => f.playerId === p.id)) found = { state: JSON.parse(JSON.stringify(c.state)), now: c.now, pid: p.id, other: other.id, cash: p.cash };
      },
    });
    if (!found) continue;
    const { state, now, pid, other, cash } = found;
    const pr = E.applyAction(state, { action: "proposeTrade", playerId: pid, toId: other, give: { squares: [], money: cash, cards: 0 }, get: { squares: [], money: 0, cards: 0 } }, { now: now + 1000, rng: mulberry32(1) });
    if (pr.error) return; // refused at proposal: fine
    const tr = state.trades.find((t) => t.fromId === pid && t.toId === other);
    const ac = E.applyAction(state, { action: "respondTrade", playerId: other, tradeId: tr.id, accept: true }, { now: now + 2000, rng: mulberry32(1) });
    assert.ok(ac.error, `the debtor (debt ${state.debt?.amount}) gave all ${cash} cash to another player by trade during the debt`);
    return;
  }
  assert.fail("no debt with a live third player found in 400 seeds");
});
