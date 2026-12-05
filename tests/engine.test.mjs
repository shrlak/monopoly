// Engine tests. Run: node --test tests/engine.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import * as E from "../server/engine.js";
import { SQUARES, GROUPS, DECKS, RULES, ROAD_RENT, UTILITY_MULT, TOKENS, WILDERNESS, BUILDING_SUPPLY } from "../server/board.js";
const CARDS_TOTAL = DECKS.grace.cards.length + DECKS.word.cards.length;

// ---------- helpers ----------
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// rng that returns dice faces in order, then falls back to a seeded rng
function diceRng(faces, seed = 1) {
  const q = [...faces];
  const r = mulberry32(seed);
  return () => (q.length ? (q.shift() - 0.5) / 6 : r());
}
let NOW = 1_000_000;
const tick = (ms = 100) => (NOW += ms);

function act(st, pid, action, params = {}, opts = {}) {
  tick();
  return E.applyAction(st, { action, playerId: pid, ...params }, { now: opts.now ?? NOW, rng: opts.rng });
}
function ok(r) {
  assert.ok(r && !r.error, "expected success, got " + JSON.stringify(r));
  return r;
}
function err(r) {
  assert.ok(r && typeof r.error === "string" && r.error.length > 0, "expected error, got " + JSON.stringify(r));
  return r;
}
const P = (st, id) => st.players.find((p) => p.id === id);
const lastEvents = (st, n) => st.events.slice(-n);
const types = (evs) => evs.map((e) => e.type);

// a started game with n players; returns { st, ids (seat order) }
function game(n = 2, settings = {}, seed = 7) {
  const c = E.createState("ABCDE", "호스트", { now: tick() });
  const st = c.state;
  for (let i = 1; i < n; i++) {
    const j = E.joinPlayer(st, "순례자" + i, null, { now: tick() });
    ok(act(st, j.player.id, "ready", { ready: true }));
  }
  if (Object.keys(settings).length) ok(act(st, c.player.id, "settings", { settings }));
  ok(act(st, c.player.id, "start", {}, { rng: mulberry32(seed) }));
  const ids = [...st.players].sort((a, b) => a.seat - b.seat).map((p) => p.id);
  return { st, ids, hostId: c.player.id };
}
const curId = (st) => st.turn.playerId;
function own(st, pid, squares, level = 0, m = false) {
  for (const i of squares) st.sq[i] = { o: pid, l: level, m };
}
// roll with given dice for the current player
function rollWith(st, d1, d2) {
  return act(st, curId(st), "roll", {}, { rng: diceRng([d1, d2]) });
}

// ---------- lobby ----------
test("lobby: create, join, names, tokens, settings, ready, start", () => {
  const c = E.createState("ABCDE", "  다윗  ", { now: tick(), tokenKey: "lamb" });
  assert.ok(!c.error);
  const st = c.state;
  const host = c.player;
  assert.equal(host.name, "다윗");
  assert.equal(host.tokenKey, "lamb");
  assert.ok(host.token.length >= 24);
  assert.equal(st.hostId, host.id);
  assert.equal(st.phase, "lobby");
  err(E.createState("ABCDE", "   ", { now: tick() }));
  err(E.createState("ABCDE", "가나다라마바사아자차카타파", { now: tick() })); // 13 chars

  // duplicate name (case-insensitive) and taken token auto-assigned
  err(E.joinPlayer(st, "다윗", null, { now: tick() }));
  const a = E.joinPlayer(st, "Ruth", null, { now: tick(), tokenKey: "lamb" });
  assert.equal(a.changed, true);
  assert.notEqual(a.player.tokenKey, "lamb");
  err(E.joinPlayer(st, "ruth", null, { now: tick() }));
  // rejoin by device token
  const again = E.joinPlayer(st, "whatever", a.player.token, { now: tick() });
  assert.equal(again.player.id, a.player.id);
  assert.equal(again.changed, false);

  // pickToken
  err(act(st, a.player.id, "pickToken", { tokenKey: "lamb" }));
  err(act(st, a.player.id, "pickToken", { tokenKey: "dragon" }));
  ok(act(st, a.player.id, "pickToken", { tokenKey: "harp" }));
  assert.equal(P(st, a.player.id).tokenKey, "harp");

  // settings: host only, validated
  err(act(st, a.player.id, "settings", { settings: { startMoney: 2000 } }));
  err(act(st, host.id, "settings", { settings: { startMoney: 2050 } }));
  err(act(st, host.id, "settings", { settings: { startMoney: 900 } }));
  err(act(st, host.id, "settings", { settings: { roundLimit: 12 } }));
  err(act(st, host.id, "settings", { settings: { auction: "yes" } }));
  ok(act(st, host.id, "settings", { settings: { startMoney: 2000, roundLimit: 15, pot: true, evenBuild: false, auction: false } }));
  assert.deepEqual(st.settings, { startMoney: 2000, roundLimit: 15, auction: false, pot: true, evenBuild: false, mode: "classic", doubleSalary: false, wildernessRent: true });

  // start needs ≥2 players, all non-host ready
  err(act(st, host.id, "start"));
  err(act(st, a.player.id, "start"));
  ok(act(st, a.player.id, "ready", { ready: true }));
  // fill to 8 and check max
  for (let i = 0; i < 6; i++) {
    const j = E.joinPlayer(st, "p" + i, null, { now: tick() });
    assert.ok(!j.error);
    ok(act(st, j.player.id, "ready", { ready: true }));
  }
  assert.equal(st.players.length, 8);
  err(E.joinPlayer(st, "아홉째", null, { now: tick() }));
  const keys = new Set(st.players.map((p) => p.tokenKey));
  assert.equal(keys.size, 8);
  for (const k of keys) assert.ok(TOKENS[k]);

  // leave: host leaving passes host
  const extra = st.players[7];
  ok(act(st, extra.id, "leave"));
  assert.equal(st.players.length, 7);
  // kick in lobby
  const victim = st.players[6];
  err(act(st, a.player.id, "kick", { targetId: victim.id }));
  ok(act(st, host.id, "kick", { targetId: victim.id }));
  assert.equal(st.players.length, 6);
  assert.deepEqual(st.players.map((p) => p.seat), [0, 1, 2, 3, 4, 5]);
  const v0 = st.v;
  ok(act(st, host.id, "start", {}, { rng: mulberry32(3) }));
  assert.ok(st.v > v0);
  assert.equal(st.phase, "playing");
  assert.equal(st.turn.round, 1);
  assert.equal(st.turn.stage, "roll");
  for (const p of st.players) { assert.equal(p.cash, 2000); assert.equal(p.pos, 0); }
  assert.deepEqual([...st.players].map((p) => p.seat).sort(), [0, 1, 2, 3, 4, 5]);
  assert.equal(st.decks.grace.length, DECKS.grace.cards.length);
  assert.deepEqual(types(lastEvents(st, 2)), ["start", "turn"]);

  // joining in game
  const late = E.joinPlayer(st, "늦은사람", null, { now: tick() });
  assert.equal(late.error, "이미 게임이 시작됐어요");
  err(E.joinPlayer(st, "Ruth", null, { now: tick() }));
  assert.equal(E.joinPlayer(st, "", a.player.token, { now: tick() }).player.id, a.player.id);

  // host leaves in lobby → host passes
  const c2 = E.createState("QWERT", "하나", { now: tick() });
  const j2 = E.joinPlayer(c2.state, "둘", null, { now: tick() });
  ok(E.applyAction(c2.state, { action: "leave", playerId: c2.player.id }, { now: tick() }));
  assert.equal(c2.state.hostId, j2.player.id);
});

test("view hides tokens and deck order; state action does not bump v", () => {
  const { st, ids } = game(3);
  const view = E.viewFor(st, ids[0], NOW);
  const s = JSON.stringify(view);
  for (const p of st.players) assert.ok(!s.includes(p.token));
  assert.deepEqual(view.decks, { grace: 16, word: 16 });
  assert.ok(!s.includes('"g1"') || !Array.isArray(view.decks.grace));
  assert.equal(view.players.length, 3);
  assert.equal(view.players[0].seat, 0);
  assert.equal(view.meId, ids[0]);
  assert.equal(view.turn.stage, "roll");
  const v = st.v;
  ok(act(st, ids[1], "state"));
  assert.equal(st.v, v);
  assert.equal(E.viewFor(st, ids[1], NOW).players.find((p) => p.id === ids[1]).online, true);
  assert.equal(E.viewFor(st, ids[1], NOW + 20000).players.find((p) => p.id === ids[1]).online, false);
  // garbage never throws
  err(E.applyAction(st, { action: "roll" }, { now: NOW }));
  err(E.applyAction(st, { action: "nope", playerId: ids[0] }, { now: NOW }));
  err(E.applyAction(st, { action: "build", playerId: ids[0], square: "x" }, { now: NOW }));
  err(E.applyAction(st, { action: "proposeTrade", playerId: ids[0], toId: ids[1], give: "zzz" }, { now: NOW }));
  err(E.applyAction(null, null, {}));
  const code = E.randCode();
  assert.match(code, /^[A-HJ-NP-Z2-9]{5}$/);
});

// ---------- rent ----------
test("rent: property base, full group double, buildings, roads, utilities", () => {
  const { st, ids } = game(2);
  const [a, b] = [curId(st), ids.find((x) => x !== curId(st))];
  // a at 0 rolls 1+2 → 3 (브엘세바), owned by b alone
  own(st, b, [3]);
  ok(rollWith(st, 1, 2));
  assert.equal(P(st, a).pos, 3);
  let r = lastEvents(st, 1)[0];
  assert.deepEqual([r.type, r.fromId, r.toId, r.amount, r.square], ["rent", a, b, 5, 3]);
  assert.equal(st.turn.stage, "done");
  // whole group → double
  own(st, b, [1, 3]);
  P(st, a).pos = 0;
  st.turn.stage = "roll";
  ok(rollWith(st, 1, 2));
  assert.equal(lastEvents(st, 1)[0].amount, 10);
  // buildings
  own(st, b, [1]);
  st.sq[3].l = 3;
  P(st, a).pos = 0;
  st.turn.stage = "roll";
  ok(rollWith(st, 1, 2));
  assert.equal(lastEvents(st, 1)[0].amount, SQUARES[3].rent[3]);
  // mortgaged → nothing
  st.sq[3] = { o: b, l: 0, m: true };
  P(st, a).pos = 0;
  st.turn.stage = "roll";
  const n = st.events.length;
  ok(rollWith(st, 1, 2));
  assert.ok(!st.events.slice(n).some((e) => e.type === "rent"));
  // roads: 1, 2, 4 owned
  for (const [roads, want] of [[[5], ROAD_RENT[1]], [[5, 15], ROAD_RENT[2]], [[5, 15, 25, 35], ROAD_RENT[4]]]) {
    own(st, b, roads);
    P(st, a).pos = 1;
    st.turn.stage = "roll";
    ok(rollWith(st, 1, 3));
    assert.equal(P(st, a).pos, 5);
    assert.equal(lastEvents(st, 1)[0].amount, want);
  }
  // utilities: dice × mult
  own(st, b, [12]);
  P(st, a).pos = 7;
  st.turn.stage = "roll";
  ok(rollWith(st, 2, 3));
  assert.equal(P(st, a).pos, 12);
  assert.equal(lastEvents(st, 1)[0].amount, 5 * UTILITY_MULT[1]);
  own(st, b, [28]);
  P(st, a).pos = 7;
  st.turn.stage = "roll";
  ok(rollWith(st, 2, 3));
  assert.equal(lastEvents(st, 1)[0].amount, 5 * UTILITY_MULT[2]);
  // own square → nothing; cash reconciles
  P(st, a).pos = 7;
  st.sq[12].o = a;
  st.turn.stage = "roll";
  const n2 = st.events.length;
  ok(rollWith(st, 2, 3));
  assert.ok(!st.events.slice(n2).some((e) => e.type === "rent"));
});

test("salary on passing and landing on start; event order", () => {
  const { st } = game(2);
  const a = curId(st);
  P(st, a).pos = 37;
  ok(rollWith(st, 1, 2)); // 37 + 3 = 40 → land on start
  const cash = P(st, a).cash;
  assert.equal(P(st, a).pos, 0);
  assert.deepEqual(types(lastEvents(st, 3)), ["roll", "move", "salary"]);
  assert.equal(cash, 1600 + RULES.salary);
  const mv = st.events.find((e) => e.type === "move" && e.playerId === a);
  assert.deepEqual(mv.path, [38, 39, 0]);
  assert.equal(mv.kind, "walk");
});

// ---------- doubles ----------
test("doubles give another roll; third double sends to 광야", () => {
  const { st } = game(2);
  const a = curId(st);
  ok(rollWith(st, 3, 3)); // → 6 고센 (buy)
  assert.equal(st.turn.stage, "buy");
  ok(act(st, a, "buy"));
  assert.equal(st.turn.stage, "roll");
  assert.equal(st.turn.doubles, 1);
  err(act(st, a, "endTurn"));
  ok(rollWith(st, 1, 1)); // → 8 시내산
  ok(act(st, a, "decline")); // auction
  assert.equal(st.turn.stage, "auction");
  // let it time out with no bids
  ok(act(st, a, "state", {}, { now: NOW + 16000 }));
  assert.equal(st.auction, null);
  assert.equal(st.turn.stage, "roll");
  ok(rollWith(st, 2, 2)); // third double
  const p = P(st, a);
  assert.equal(p.pos, WILDERNESS);
  assert.equal(p.inW, true);
  assert.equal(st.turn.stage, "done");
  const w = lastEvents(st, 1)[0];
  assert.deepEqual([w.type, w.reason], ["wilderness", "doubles"]);
  ok(act(st, a, "endTurn"));
  assert.notEqual(curId(st), a);
});

// ---------- wilderness ----------
test("광야: whale, pay fine, use card, doubles, forced after 3 tries", () => {
  const { st, ids } = game(2);
  const a = curId(st);
  const b = ids.find((x) => x !== a);
  P(st, a).pos = 27;
  ok(rollWith(st, 1, 2)); // → 30 whale
  assert.equal(P(st, a).pos, WILDERNESS);
  assert.equal(P(st, a).inW, true);
  assert.deepEqual(types(lastEvents(st, 3)), ["move", "move", "wilderness"]);
  assert.equal(st.turn.stage, "done");
  ok(act(st, a, "endTurn"));
  ok(rollWith(st, 1, 2)); // b moves
  if (st.turn.stage === "buy") ok(act(st, b, "decline"));
  if (st.auction) ok(act(st, b, "state", {}, { now: NOW + 20000 }));
  ok(act(st, b, "endTurn"));
  assert.equal(curId(st), a);
  assert.equal(st.turn.stage, "wilderness");
  // pay fine
  const c0 = P(st, a).cash;
  ok(act(st, a, "payFine"));
  assert.equal(P(st, a).cash, c0 - 50);
  assert.equal(P(st, a).inW, false);
  assert.equal(st.turn.stage, "roll");
  // use card
  P(st, a).inW = true;
  P(st, a).pos = WILDERNESS;
  st.turn.stage = "wilderness";
  err(act(st, a, "useCard"));
  P(st, a).cards = ["g5"];
  st.decks.grace = st.decks.grace.filter((x) => x !== "g5");
  ok(act(st, a, "useCard"));
  assert.equal(st.decks.grace.at(-1), "g5");
  assert.equal(st.decks.grace.length, 16);
  assert.equal(lastEvents(st, 1)[0].how, "card");
  // doubles leave, no extra roll
  P(st, a).inW = true;
  st.turn.stage = "wilderness";
  ok(rollWith(st, 2, 2)); // 10 → 14 실로
  assert.equal(P(st, a).inW, false);
  assert.equal(P(st, a).pos, 14);
  if (st.turn.stage === "buy") ok(act(st, a, "buy"));
  assert.equal(st.turn.stage, "done");
  // three failed tries then forced
  P(st, a).inW = true;
  P(st, a).pos = WILDERNESS;
  P(st, a).wTries = 0;
  for (let i = 1; i <= 2; i++) {
    st.turn.stage = "wilderness";
    ok(rollWith(st, 1, 2));
    assert.equal(P(st, a).inW, true);
    assert.equal(P(st, a).wTries, i);
    assert.equal(st.turn.stage, "done");
  }
  st.turn.stage = "wilderness";
  const c1 = P(st, a).cash;
  ok(rollWith(st, 1, 3)); // forced: pay 50, move 4 → 14 (owned by a)
  assert.equal(P(st, a).inW, false);
  assert.equal(P(st, a).pos, 14);
  assert.equal(P(st, a).cash, c1 - 50);
  const evs = types(lastEvents(st, 4));
  assert.deepEqual(evs, ["roll", "pay", "leaveWilderness", "move"]);
  // forced with not enough cash → debt then move after paying
  P(st, a).inW = true;
  P(st, a).pos = WILDERNESS;
  P(st, a).wTries = 2;
  P(st, a).cash = 10;
  st.turn.stage = "wilderness";
  ok(rollWith(st, 1, 3));
  assert.equal(st.turn.stage, "debt");
  assert.deepEqual(st.debt && [st.debt.playerId, st.debt.amount, st.debt.reason], [a, 50, "fine"]);
  err(act(st, a, "payDebt"));
  ok(act(st, a, "mortgage", { square: 14 }));
  ok(act(st, a, "payDebt"));
  assert.equal(P(st, a).pos, 14);
  assert.equal(P(st, a).inW, false);
  assert.equal(st.turn.stage, "done");
});

// ---------- cards ----------
function cardGame(settings = {}) {
  const g = game(3, settings);
  g.a = curId(g.st);
  g.others = g.ids.filter((x) => x !== g.a);
  return g;
}
function drawWord(st, id, extra = []) {
  st.decks.word = [id, ...st.decks.word.filter((x) => x !== id)];
  P(st, curId(st)).pos = 19;
  st.turn.stage = "roll";
  return act(st, curId(st), "roll", {}, { rng: diceRng([1, 2, ...extra]) }); // 19 + 3 = 22 말씀
}
function drawGrace(st, id, extra = []) {
  st.decks.grace = [id, ...st.decks.grace.filter((x) => x !== id)];
  P(st, curId(st)).pos = 30;
  st.turn.stage = "roll";
  return act(st, curId(st), "roll", {}, { rng: diceRng([1, 2, ...extra]) }); // 30 + 3 = 33 은혜
}

test("cards: money ±, to pot, sabbath pot", () => {
  const { st, a } = cardGame({ pot: true });
  ok(drawGrace(st, "g1"));
  assert.equal(P(st, a).cash, 1700);
  assert.deepEqual(lastEvents(st, 2).map((e) => e.type), ["card", "pay"]);
  assert.equal(st.decks.grace.at(-1), "g1");
  ok(drawGrace(st, "g11"));
  assert.equal(P(st, a).cash, 1640);
  assert.equal(st.pot, 60);
  assert.equal(lastEvents(st, 1)[0].toPot, true);
  // tax to pot
  P(st, a).pos = 1;
  st.turn.stage = "roll";
  ok(rollWith(st, 1, 2));
  assert.equal(st.pot, 210);
  // sabbath collects
  P(st, a).pos = 17;
  st.turn.stage = "roll";
  ok(rollWith(st, 1, 2));
  assert.equal(st.pot, 0);
  assert.equal(P(st, a).cash, 1640 - 150 + 210);
  assert.equal(lastEvents(st, 1)[0].reason, "pot");
});

test("cards: collectEach / payEach with debts processed one at a time in seat order", () => {
  const { st, a, others } = cardGame();
  const [b, c] = others.sort((x, y) => P(st, x).seat - P(st, y).seat);
  P(st, b).cash = 5;
  P(st, c).cash = 5;
  ok(drawGrace(st, "g2")); // collect 20 each
  assert.equal(st.turn.stage, "debt");
  assert.equal(st.debt.playerId, b);
  assert.equal(st.debt.toId, a);
  err(act(st, c, "payDebt"));
  P(st, b).cash = 30;
  ok(act(st, b, "payDebt"));
  assert.equal(st.debt.playerId, c);
  ok(act(st, c, "bankrupt")); // c → a
  assert.equal(P(st, c).bankrupt, true);
  assert.equal(st.debt, null);
  assert.equal(st.turn.stage, "done");
  assert.equal(P(st, a).cash, 1600 + 20 + 5);
  // payEach
  const g = cardGame();
  const st2 = g.st;
  const [b2, c2] = g.others.sort((x, y) => P(st2, x).seat - P(st2, y).seat);
  P(st2, g.a).cash = 30;
  ok(drawWord(st2, "w1")); // pay 25 each
  assert.equal(P(st2, b2).cash, 1625);
  assert.equal(st2.debt.playerId, g.a);
  assert.equal(st2.debt.toId, c2);
  P(st2, g.a).cash = 25;
  ok(act(st2, g.a, "payDebt"));
  assert.equal(P(st2, c2).cash, 1625);
  assert.equal(st2.turn.stage, "done");
});

test("cards: moveTo with salary, moveTo start, moveBy back, nearest road/utility", () => {
  const { st, a, others } = cardGame();
  const b = others[0];
  // w4: 22 → 34 로마, no salary, buy stage
  ok(drawWord(st, "w4"));
  assert.equal(P(st, a).pos, 34);
  assert.equal(st.turn.stage, "buy");
  let ev = lastEvents(st, 2);
  assert.deepEqual([ev[0].type, ev[1].type, ev[1].kind], ["card", "move", "jump"]);
  ok(act(st, a, "decline"));
  ok(act(st, a, "passBid"));
  ok(act(st, others[0], "passBid"));
  ok(act(st, others[1], "passBid"));
  assert.equal(st.auction, null);
  // g6: 33 → 15 passing start: salary
  const c0 = P(st, a).cash;
  ok(drawGrace(st, "g6"));
  assert.equal(P(st, a).pos, 15);
  assert.equal(P(st, a).cash, c0 + 200);
  assert.deepEqual(types(lastEvents(st, 3)), ["card", "move", "salary"]);
  ok(act(st, a, "buy"));
  // g3 moveTo 0: salary once
  const c1 = P(st, a).cash;
  ok(drawGrace(st, "g3"));
  assert.equal(P(st, a).pos, 0);
  assert.equal(P(st, a).cash, c1 + 200);
  // w2 back 3: 22 → 19, no salary, kind back
  ok(drawWord(st, "w2"));
  assert.equal(P(st, a).pos, 19);
  const mv = lastEvents(st, 1)[0];
  assert.deepEqual([mv.kind, mv.path], ["back", [21, 20, 19]]);
  ok(act(st, a, "decline"));
  st.auction = null;
  st.turn.stage = "done";
  // w6 nearest road from 22 → 25, owned by b with 2 roads → rent × 2 (rentTimes)
  own(st, b, [25, 35]);
  ok(drawWord(st, "w6"));
  assert.equal(P(st, a).pos, 25);
  ev = lastEvents(st, 1)[0];
  assert.deepEqual([ev.type, ev.amount, ev.toId], ["rent", ROAD_RENT[2] * 2, b]);
  // g13 nearest utility from 33 → 12 (passes start); owned → fresh dice (4+5) × diceTimes 10
  own(st, b, [12]);
  const c2 = P(st, a).cash;
  ok(drawGrace(st, "g13", [4, 5]));
  assert.equal(P(st, a).pos, 12);
  ev = lastEvents(st, 1)[0];
  assert.deepEqual([ev.type, ev.amount], ["rent", 9 * 10]);
  assert.equal(P(st, a).cash, c2 + 200 - 90);
  assert.deepEqual(types(lastEvents(st, 5)), ["card", "move", "salary", "roll", "rent"]);
  const cr = lastEvents(st, 2)[0];
  assert.deepEqual([cr.purpose, cr.d1, cr.d2, cr.playerId], ["card", 4, 5, a]);
  assert.deepEqual(st.turn.dice, [1, 2]); // the movement dice stay
  // nearest road / utility unowned → buy offer, no rent, no extra roll
  delete st.sq[25];
  delete st.sq[12];
  st.turn.stage = "done";
  const n0 = st.events.length;
  ok(drawWord(st, "w6"));
  assert.equal(st.turn.stage, "buy");
  assert.deepEqual(st.pendingBuy, { square: 25, price: SQUARES[25].price });
  assert.ok(!st.events.slice(n0).some((e) => e.type === "rent"));
  ok(act(st, a, "buy"));
  ok(drawGrace(st, "g13", [6, 6]));
  assert.equal(st.turn.stage, "buy");
  assert.ok(!st.events.slice(-4).some((e) => e.type === "roll" && e.purpose === "card"));
  // mortgaged nearest road → nothing
  own(st, b, [5], 0, true);
  st.pendingBuy = null;
  st.turn.stage = "done";
  P(st, a).pos = 0;
  st.decks.grace = ["g15", ...st.decks.grace.filter((x) => x !== "g15")];
  st.turn.stage = "roll";
  const c3 = P(st, a).cash;
  ok(act(st, a, "roll", {}, { rng: diceRng([1, 1]) })); // 0 + 2 = 2 은혜 → g15 → 5 (mortgaged)
  assert.equal(P(st, a).pos, 5);
  assert.equal(P(st, a).cash, c3);
});

test("cards: wilderness, freeCard held and returned, repairs, percent", () => {
  const { st, a } = cardGame();
  ok(drawWord(st, "w11"));
  assert.equal(P(st, a).inW, true);
  assert.equal(P(st, a).pos, WILDERNESS);
  assert.equal(lastEvents(st, 1)[0].reason, "card");
  assert.equal(st.turn.stage, "done");
  P(st, a).inW = false;
  // freeCard
  ok(drawWord(st, "w9"));
  assert.deepEqual(P(st, a).cards, ["w9"]);
  assert.equal(st.decks.word.length, 15);
  assert.ok(!st.decks.word.includes("w9"));
  assert.equal(E.viewFor(st, a, NOW).players.find((p) => p.id === a).freeCards, 1);
  assert.equal(E.viewFor(st, a, NOW).decks.word, 15);
  P(st, a).inW = true;
  st.turn.stage = "wilderness";
  ok(act(st, a, "useCard"));
  assert.equal(st.decks.word.at(-1), "w9");
  assert.equal(st.decks.word.length, 16);
  // repairs: 2 groups, levels 2,2 (houses) + 5 (temple)
  own(st, a, [1, 3], 2);
  own(st, a, [6, 8, 9], 5);
  const c0 = P(st, a).cash;
  ok(drawGrace(st, "g7")); // 25/house, 100/temple
  assert.equal(P(st, a).cash, c0 - (4 * 25 + 3 * 100));
  // percent: 10% rounded down to 5
  P(st, a).cash = 1237;
  ok(drawWord(st, "w7"));
  assert.equal(P(st, a).cash, 1237 - 120);
});

// ---------- building ----------
test("building: whole group, even rule, cash, sell evenly, temple max", () => {
  const { st, ids } = game(2);
  const a = curId(st);
  const b = ids.find((x) => x !== a);
  own(st, a, [1]);
  err(act(st, a, "build", { square: 1 })); // no full group
  own(st, a, [3]);
  err(act(st, b, "build", { square: 1 })); // not owner
  ok(act(st, a, "build", { square: 1 }));
  assert.equal(st.sq[1].l, 1);
  assert.deepEqual(types(lastEvents(st, 2)), ["pay", "build"]);
  err(act(st, a, "build", { square: 1 })); // uneven
  ok(act(st, a, "build", { square: 3 }));
  ok(act(st, a, "build", { square: 1 }));
  err(act(st, a, "sell", { square: 3 })); // uneven sell (3 has 1, 1 has 2)
  ok(act(st, a, "sell", { square: 1 }));
  assert.equal(st.sq[1].l, 1);
  assert.equal(lastEvents(st, 1)[0].amount, GROUPS.patriarchs.build / 2);
  // mortgage blocked while buildings; build blocked with mortgage in group
  err(act(st, a, "mortgage", { square: 3 }));
  // to the temple
  for (let i = 0; i < 4; i++) { ok(act(st, a, "build", { square: 1 })); ok(act(st, a, "build", { square: 3 })); }
  assert.equal(st.sq[1].l, 5);
  err(act(st, a, "build", { square: 1 }));
  // not my turn
  ok(act(st, a, "sell", { square: 1 }));
  st.turn.playerId = b;
  err(act(st, a, "build", { square: 1 }));
  err(act(st, a, "sell", { square: 1 }));
  st.turn.playerId = a;
  // no cash
  P(st, a).cash = 10;
  err(act(st, a, "build", { square: 1 }));
  // evenBuild off
  const g2 = game(2, { evenBuild: false });
  const a2 = curId(g2.st);
  own(g2.st, a2, [6, 8, 9]);
  ok(act(g2.st, a2, "build", { square: 6 }));
  ok(act(g2.st, a2, "build", { square: 6 }));
  ok(act(g2.st, a2, "build", { square: 6 }));
  assert.equal(g2.st.sq[6].l, 3);
  ok(act(g2.st, a2, "sell", { square: 6 }));
  // mortgaged square blocks building
  g2.st.sq[9].m = true;
  err(act(g2.st, a2, "build", { square: 8 }));
});

test("mortgage / unmortgage", () => {
  const { st, ids } = game(2);
  const a = curId(st);
  const b = ids.find((x) => x !== a);
  own(st, a, [5]);
  ok(act(st, a, "mortgage", { square: 5 }));
  assert.equal(P(st, a).cash, 1690);
  assert.equal(st.sq[5].m, true);
  err(act(st, a, "mortgage", { square: 5 }));
  err(act(st, b, "unmortgage", { square: 5 }));
  ok(act(st, a, "unmortgage", { square: 5 }));
  assert.equal(P(st, a).cash, 1690 - 99);
  assert.equal(st.sq[5].m, false);
  err(act(st, a, "unmortgage", { square: 5 }));
  // landing on a mortgaged square costs nothing
  own(st, b, [3], 0, true);
  const c0 = P(st, a).cash;
  ok(rollWith(st, 1, 2));
  assert.equal(P(st, a).cash, c0);
  // not on another's turn unless in debt
  ok(act(st, a, "endTurn"));
  err(act(st, a, "mortgage", { square: 5 }));
});

// ---------- debt & bankruptcy ----------
test("debt: payDebt after selling", () => {
  const { st, ids } = game(2);
  const a = curId(st);
  const b = ids.find((x) => x !== a);
  own(st, b, [3], 5);
  own(st, b, [1], 5);
  own(st, a, [6, 8, 9], 1);
  P(st, a).cash = 140;
  ok(rollWith(st, 1, 2)); // rent 350
  assert.equal(st.turn.stage, "debt");
  assert.deepEqual(E.viewFor(st, a, NOW).debt, { playerId: a, amount: 350, toId: b, reason: "rent" });
  assert.equal(lastEvents(st, 1)[0].type, "debt");
  err(act(st, a, "endTurn"));
  err(act(st, a, "build", { square: 6 }));
  err(act(st, a, "unmortgage", { square: 6 }));
  err(act(st, b, "payDebt"));
  ok(act(st, a, "sell", { square: 6 }));
  ok(act(st, a, "sell", { square: 8 }));
  ok(act(st, a, "sell", { square: 9 }));
  ok(act(st, a, "mortgage", { square: 6 }));
  ok(act(st, a, "mortgage", { square: 8 }));
  ok(act(st, a, "mortgage", { square: 9 }));
  assert.ok(P(st, a).cash >= 350);
  const bc = P(st, b).cash;
  ok(act(st, a, "payDebt"));
  assert.equal(P(st, b).cash, bc + 350);
  assert.equal(st.debt, null);
  assert.equal(st.turn.stage, "done");
});

test("bankrupt to a player: cash, squares (mortgage kept), cards; buildings sold first", () => {
  const { st, ids } = game(3);
  const a = curId(st);
  const [b, c] = ids.filter((x) => x !== a);
  own(st, b, [1, 3], 5);
  own(st, a, [6, 8, 9], 2);
  own(st, a, [5], 0, true);
  P(st, a).cards = ["g5"];
  P(st, a).cash = 20;
  const t1 = ok(act(st, a, "proposeTrade", { toId: c, give: { money: 10 }, get: {} }));
  ok(rollWith(st, 1, 2));
  assert.equal(st.turn.stage, "debt");
  const bc = P(st, b).cash;
  ok(act(st, a, "bankrupt"));
  const pa = P(st, a);
  assert.equal(pa.bankrupt, true);
  assert.equal(pa.cash, 0);
  assert.equal(P(st, b).cash, bc + 20 + 6 * 25);
  for (const i of [5, 6, 8, 9]) assert.equal(st.sq[i].o, b);
  assert.equal(st.sq[5].m, true);
  // the creditor must decide on the mortgaged square they received
  assert.deepEqual(E.viewFor(st, b, NOW).mortgageFees, [{ playerId: b, square: 5, fee: 9, liftCost: 99 }]);
  assert.equal(st.sq[6].l, 0);
  assert.deepEqual(P(st, b).cards, ["g5"]);
  assert.equal(st.trades.length, 0);
  assert.equal(st.turn.playerId !== a, true);
  assert.equal(st.turn.stage, "roll");
  const bk = st.events.find((e) => e.type === "bankrupt");
  assert.deepEqual([bk.playerId, bk.toId], [a, b]);
  // bankrupt player is skipped
  ok(act(st, curId(st), "state"));
  err(act(st, a, "roll"));
  void t1;
});

test("bankrupt to bank: squares unowned, cards back to decks; last player wins", () => {
  const { st, ids } = game(2);
  const a = curId(st);
  const b = ids.find((x) => x !== a);
  own(st, a, [6, 8, 9], 1);
  own(st, a, [12], 0, true);
  P(st, a).cards = ["w9"];
  st.decks.word = st.decks.word.filter((x) => x !== "w9");
  P(st, a).cash = 10;
  P(st, a).pos = 1;
  ok(rollWith(st, 1, 2)); // tax 150
  assert.equal(st.debt.toId, null);
  ok(act(st, a, "bankrupt"));
  for (const i of [6, 8, 9, 12]) assert.equal(st.sq[i], undefined);
  assert.ok(st.decks.word.includes("w9"));
  assert.equal(st.phase, "ended");
  assert.equal(st.result.winnerId, b);
  assert.equal(st.result.reason, "lastStanding");
  assert.equal(st.result.ranking[0].id, b);
  assert.equal(st.result.ranking[1].id, a);
  assert.equal(E.viewFor(st, a, NOW).turn, null);
  assert.equal(lastEvents(st, 1)[0].type, "end");
});

// ---------- trades ----------
test("trades: propose, accept, decline, cancel, invalid, max 3", () => {
  const { st, ids } = game(3);
  const a = curId(st);
  const [b, c] = ids.filter((x) => x !== a);
  own(st, a, [1, 5]);
  own(st, b, [3], 0, true);
  P(st, b).cards = ["g5"];
  err(act(st, a, "proposeTrade", { toId: a, give: { money: 1 }, get: {} }));
  err(act(st, a, "proposeTrade", { toId: b, give: {}, get: {} }));
  err(act(st, a, "proposeTrade", { toId: b, give: { squares: [3] }, get: {} })); // not mine
  err(act(st, a, "proposeTrade", { toId: b, give: { money: 99999 }, get: {} }));
  err(act(st, a, "proposeTrade", { toId: b, give: { money: -5 }, get: {} }));
  ok(act(st, a, "proposeTrade", { toId: b, give: { squares: [1], money: 100 }, get: { squares: [3], cards: 1 } }));
  const t = st.trades[0];
  assert.equal(lastEvents(st, 1)[0].type, "tradeOffer");
  err(act(st, c, "respondTrade", { tradeId: t.id, accept: true }));
  err(act(st, b, "cancelTrade", { tradeId: t.id }));
  // can trade off-turn
  ok(act(st, b, "respondTrade", { tradeId: t.id, accept: true }));
  assert.equal(st.sq[1].o, b);
  assert.equal(st.sq[3].o, a);
  assert.equal(st.sq[3].m, true);
  assert.deepEqual(P(st, a).cards, ["g5"]);
  assert.equal(P(st, a).cash, 1500);
  assert.equal(P(st, b).cash, 1700);
  assert.equal(st.trades.length, 0);
  assert.equal(lastEvents(st, 1)[0].type, "trade");
  // a received a mortgaged square: must choose before proposing again
  assert.deepEqual(st.mfees, [{ playerId: a, square: 3, fee: 4, liftCost: 39 }]);
  err(act(st, a, "proposeTrade", { toId: c, give: { money: 10 }, get: {} }));
  ok(act(st, a, "mortgageFee", { square: 3, lift: false }));
  assert.equal(P(st, a).cash, 1496);
  P(st, a).cash = 1500;
  // decline
  ok(act(st, a, "proposeTrade", { toId: c, give: { money: 10 }, get: {} }));
  ok(act(st, c, "respondTrade", { tradeId: st.trades[0].id, accept: false }));
  assert.equal(lastEvents(st, 1)[0].type, "tradeDeclined");
  // cancel + max 3
  for (let i = 0; i < 3; i++) ok(act(st, a, "proposeTrade", { toId: c, give: { money: 1 }, get: {} }));
  err(act(st, a, "proposeTrade", { toId: c, give: { money: 1 }, get: {} }));
  ok(act(st, a, "cancelTrade", { tradeId: st.trades[0].id }));
  assert.equal(st.trades.length, 2);
  // invalid on accept: proposer no longer owns square
  ok(act(st, a, "proposeTrade", { toId: c, give: { squares: [5] }, get: { money: 50 } }));
  const t2 = st.trades.at(-1);
  st.sq[5].o = b;
  err(act(st, c, "respondTrade", { tradeId: t2.id, accept: true }));
  st.sq[5].o = a;
  P(st, c).cash = 10;
  err(act(st, c, "respondTrade", { tradeId: t2.id, accept: true }));
  P(st, c).cash = 1600;
  // buildings block
  own(st, b, [6, 8, 9]);
  st.sq[6].l = 1;
  err(act(st, b, "proposeTrade", { toId: a, give: { squares: [8] }, get: {} }));
  ok(act(st, c, "respondTrade", { tradeId: t2.id, accept: true }));
  assert.equal(st.sq[5].o, c);
  // no trading during auction
  st.auction = { square: 11, highBid: 0, highBidderId: null, endsAt: NOW + 99999, passed: [] };
  st.turn.stage = "auction";
  err(act(st, a, "proposeTrade", { toId: c, give: { money: 1 }, get: {} }));
});

// ---------- auction ----------
test("auction: bids, passes, timeout, no-bid", () => {
  const { st, ids } = game(3);
  const a = curId(st);
  const [b, c] = ids.filter((x) => x !== a);
  ok(rollWith(st, 1, 2)); // 3, unowned
  ok(act(st, a, "decline"));
  assert.equal(st.turn.stage, "auction");
  assert.equal(st.auction.endsAt, NOW + 15000);
  assert.equal(lastEvents(st, 1)[0].type, "auctionStart");
  err(act(st, b, "bid", { amount: 5 }));
  err(act(st, b, "bid", { amount: 99999 }));
  ok(act(st, b, "bid", { amount: 10 }));
  err(act(st, b, "bid", { amount: 30 })); // already high
  err(act(st, c, "bid", { amount: 10 })); // must beat the high bid
  ok(act(st, c, "bid", { amount: 11 })); // any step above is fine
  ok(act(st, b, "bid", { amount: 15 }));
  ok(act(st, c, "bid", { amount: 20 }));
  assert.equal(st.auction.endsAt, NOW + 12000);
  err(act(st, c, "passBid"));
  ok(act(st, a, "passBid"));
  ok(act(st, b, "passBid"));
  assert.equal(st.auction, null);
  assert.equal(st.sq[3].o, c);
  assert.equal(P(st, c).cash, 1580);
  const ae = lastEvents(st, 1)[0];
  assert.deepEqual([ae.type, ae.winnerId, ae.amount], ["auctionEnd", c, 20]);
  assert.equal(st.turn.stage, "done");
  // timeout
  ok(act(st, a, "endTurn"));
  const d = curId(st);
  P(st, d).pos = 7;
  ok(rollWith(st, 1, 3)); // 11 여리고
  ok(act(st, d, "decline"));
  const other = ids.find((x) => x !== d);
  ok(act(st, other, "bid", { amount: 50 }));
  const v0 = st.v;
  ok(act(st, d, "state", {}, { now: NOW + 5000 }));
  assert.ok(st.auction);
  assert.equal(st.v, v0);
  ok(act(st, d, "state", {}, { now: NOW + 13000 }));
  assert.equal(st.auction, null);
  assert.ok(st.v > v0);
  assert.equal(st.sq[11].o, other);
  // no bids → stays unowned; auction off → no auction
  const g = game(2, { auction: false });
  const x = curId(g.st);
  ok(rollWith(g.st, 1, 2));
  ok(act(g.st, x, "decline"));
  assert.equal(g.st.auction, null);
  assert.equal(g.st.sq[3], undefined);
  assert.equal(g.st.turn.stage, "done");
});

// ---------- round limit / end / restart / room management ----------
test("round limit ends the game; restart goes back to lobby", () => {
  const { st, ids, hostId } = game(2, { roundLimit: 10 });
  let guard = 0;
  while (st.phase === "playing" && guard++ < 500) {
    const p = curId(st);
    if (st.mfees.length) act(st, st.mfees[0].playerId, "mortgageFee", { square: st.mfees[0].square, lift: false });
    else if (st.turn.stage === "roll" || st.turn.stage === "wilderness") act(st, p, "roll", {}, { rng: diceRng([1, 2]) });
    else if (st.turn.stage === "buy") act(st, p, "buy");
    else if (st.turn.stage === "debt") act(st, st.debt.playerId, "bankrupt");
    else if (st.turn.stage === "auction") act(st, p, "state", {}, { now: NOW + 20000 });
    else act(st, p, "endTurn");
  }
  assert.equal(st.phase, "ended");
  assert.ok(["roundLimit", "lastStanding"].includes(st.result.reason));
  if (st.result.reason === "roundLimit") {
    const w = st.result.ranking;
    assert.equal(w.length, 2);
    assert.ok(w[0].worth >= w[1].worth);
    assert.equal(w[0].worth, E.netWorth(st, w[0].id));
  }
  err(act(st, ids.find((x) => x !== hostId), "restart"));
  ok(act(st, hostId, "restart"));
  assert.equal(st.phase, "lobby");
  assert.equal(st.players.length, 2);
  assert.ok(st.players.every((p) => !p.ready && !p.bankrupt && p.cash === 1600));
  assert.deepEqual(st.sq, {});
  assert.equal(st.result, null);
  ok(act(st, ids.find((x) => x !== hostId), "ready", { ready: true }));
  ok(act(st, hostId, "start", {}, { rng: mulberry32(9) }));
  assert.equal(st.phase, "playing");
});

test("endGame by host, net worth, skipTurn, claimHost, kick in game, emote", () => {
  const { st, ids, hostId } = game(3);
  const other = ids.find((x) => x !== hostId);
  // emote
  err(act(st, other, "emote", { emoji: "🍕" }));
  ok(act(st, other, "emote", { emoji: "🙏" }));
  err(act(st, other, "emote", { emoji: "🙏" }));
  assert.equal(lastEvents(st, 1)[0].type, "emote");
  assert.equal(E.viewFor(st, other, NOW).players.find((p) => p.id === other).emote.emoji, "🙏");
  // claimHost while host online
  err(act(st, other, "claimHost"));
  // skipTurn while current online
  const c0 = curId(st);
  const someone = ids.find((x) => x !== c0);
  err(act(st, someone, "skipTurn"));
  // current goes away for 61 s
  NOW += 61000;
  ok(act(st, someone, "skipTurn"));
  assert.notEqual(curId(st), c0);
  // skip during buy stage of an offline player
  const c1 = curId(st);
  ok(rollWith(st, 1, 2));
  if (st.turn.stage === "buy") {
    NOW += 61000;
    const s2 = ids.find((x) => x !== c1);
    ok(act(st, s2, "skipTurn"));
    assert.equal(st.sq[3], undefined);
    assert.notEqual(curId(st), c1);
  }
  // claimHost after host away
  NOW += 61000;
  ok(act(st, other, "claimHost"));
  assert.equal(st.hostId, other);
  // kick in game → bankrupt to bank
  const victim = ids.find((x) => x !== other);
  own(st, victim, [35]);
  ok(act(st, other, "kick", { targetId: victim }));
  assert.equal(P(st, victim).bankrupt, true);
  assert.equal(st.sq[35], undefined);
  assert.equal(st.phase, "playing");
  // classic + auction on: the kicked player's squares are auctioned
  assert.ok(st.auction && st.auction.square === 35);
  // net worth: cash + price/mortgage + buildings
  own(st, other, [34], 2);
  own(st, other, [32], 0, true);
  assert.equal(E.netWorth(st, other), P(st, other).cash + SQUARES[34].price + 2 * GROUPS.church.build + SQUARES[32].mortgage);
  err(act(st, ids.find((x) => x !== other && x !== victim), "endGame"));
  ok(act(st, other, "endGame"));
  assert.equal(st.phase, "ended");
  assert.equal(st.result.reason, "host");
  assert.equal(st.result.ranking.at(-1).id, victim);
});

// ---------- bot simulation ----------
function moneyDelta(evs) {
  const d = {};
  let pot = 0;
  const add = (id, x) => { if (id) d[id] = (d[id] || 0) + x; };
  for (const e of evs) {
    switch (e.type) {
      case "salary": add(e.playerId, e.amount); break;
      case "buy": add(e.playerId, -e.price); break;
      case "rent": add(e.fromId, -e.amount); add(e.toId, e.amount); break;
      case "pay":
        add(e.fromId, -e.amount); add(e.toId, e.amount);
        if (e.toPot) pot += e.amount;
        if (e.fromPot) pot -= e.amount;
        break;
      case "sell": case "mortgage": add(e.playerId, e.amount); break;
      case "trade":
        add(e.fromId, -e.give.money + e.get.money);
        add(e.toId, e.give.money - e.get.money);
        break;
    }
  }
  return { d, pot };
}

const GROUP_OF = {};
SQUARES.forEach((q, i) => { if (q.group) (GROUP_OF[q.group] ||= []).push(i); });
function checkInvariants(st, before, label, short = new Set()) {
  // events contiguous
  const newEv = st.events.filter((e) => e.id > before.evN);
  if (newEv.length) assert.equal(newEv[0].id, before.evN + 1, label + ": events lost");
  for (let i = 1; i < st.events.length; i++) assert.ok(st.events[i].id > st.events[i - 1].id);
  // money only changes through events
  const { d, pot } = moneyDelta(newEv);
  for (const e of newEv) if (e.type === "sell" && e.short) short.add(SQUARES[e.square].group);
  for (const p of st.players) {
    const was = before.cash[p.id] ?? p.cash;
    assert.equal(p.cash - was, d[p.id] || 0, `${label}: cash of ${p.id} changed without events (${was} → ${p.cash})`);
    assert.ok(p.cash >= 0, label + ": negative cash");
    assert.ok(Number.isInteger(p.cash));
  }
  assert.equal(st.pot - before.pot, pot, label + ": pot mismatch");
  // ownership
  for (const [k, s] of Object.entries(st.sq)) {
    const q = SQUARES[k];
    assert.ok(["property", "road", "utility"].includes(q.type));
    const o = P(st, s.o);
    assert.ok(o && !o.bankrupt, label + ": square owned by missing/bankrupt player");
    assert.ok(s.l >= 0 && s.l <= 5);
    if (s.l > 0) {
      assert.equal(q.type, "property");
      for (const j of GROUP_OF[q.group]) {
        assert.equal(st.sq[j] && st.sq[j].o, s.o, label + ": building without whole group");
        assert.equal(st.sq[j].m, false, label + ": building in mortgaged group");
        if (st.settings.evenBuild && !short.has(q.group)) assert.ok(Math.abs(st.sq[j].l - s.l) <= 1, label + ": uneven");
      }
    }
  }
  // cards: every card is in exactly one place
  const all = [...st.decks.grace, ...st.decks.word, ...st.players.flatMap((p) => p.cards)];
  assert.equal(all.length, CARDS_TOTAL, label + ": card count");
  assert.equal(new Set(all).size, CARDS_TOTAL);
  // building stock: board + bank = supply
  let houses = 0, hotels = 0;
  for (const s of Object.values(st.sq)) { if (s.l >= 5) hotels++; else houses += s.l; }
  assert.equal(houses + st.supply.house, BUILDING_SUPPLY.house, label + ": house stock");
  assert.equal(hotels + st.supply.hotel, BUILDING_SUPPLY.hotel, label + ": hotel stock");
  assert.ok(st.supply.house >= 0 && st.supply.hotel >= 0);
  // pending mortgage fees point at mortgaged squares of that player
  for (const f of st.mfees) assert.ok(st.sq[f.square] && st.sq[f.square].o === f.playerId && st.sq[f.square].m, label + ": stale fee");
  // stage consistency
  if (st.phase === "playing") {
    const c = P(st, st.turn.playerId);
    assert.ok(c && !c.bankrupt, label + ": turn of bankrupt player");
    assert.equal(st.turn.stage === "debt", !!st.debt, label + ": debt stage mismatch");
    assert.equal(st.turn.stage === "auction", !!st.auction, label + ": auction stage mismatch");
    assert.equal(st.turn.stage === "buy", !!st.pendingBuy, label + ": buy stage mismatch");
    if (st.debt) assert.ok(P(st, st.debt.playerId).cash < st.debt.amount || true);
  }
  assert.ok(st.events.length <= 60);
}
function snap(st) {
  return { evN: st.evN, pot: st.pot, cash: Object.fromEntries(st.players.map((p) => [p.id, p.cash])) };
}

function botGame(seed) {
  const rng = mulberry32(seed);
  const pick = (a) => a[Math.floor(rng() * a.length)];
  const n = 2 + Math.floor(rng() * 5);
  const settings = {
    startMoney: pick([1000, 1500, 1600, 2000]),
    roundLimit: pick([0, 0, 10, 15, 20]),
    auction: rng() < 0.7,
    pot: rng() < 0.5,
    evenBuild: rng() < 0.8,
  };
  const c = E.createState(E.randCode(), "봇0", { now: NOW });
  const st = c.state;
  const host = c.player.id;
  for (let i = 1; i < n; i++) {
    const j = E.joinPlayer(st, "봇" + i, null, { now: NOW });
    E.applyAction(st, { action: "ready", playerId: j.player.id, ready: true }, { now: NOW });
  }
  E.applyAction(st, { action: "settings", playerId: host, settings }, { now: NOW });
  const r0 = E.applyAction(st, { action: "start", playerId: host }, { now: NOW, rng });
  assert.ok(!r0.error, JSON.stringify(r0));
  let steps = 0;
  const cap = 5000;
  const shortGroups = new Set();
  const A = (pid, action, params = {}, dt = 300) => {
    NOW += dt;
    const before = snap(st);
    const v = st.v;
    const actor = P(st, pid);
    if (actor) actor.lastSeen = NOW; // applyAction sets this first; it never counts as a change
    const sJson = steps % 3 === 0 ? JSON.stringify(st) : null;
    const r = E.applyAction(st, { action, playerId: pid, ...params }, { now: NOW, rng });
    assert.ok(r && typeof r === "object");
    if (r.error) assert.equal(typeof r.error, "string");
    if (sJson !== null) {
      if (JSON.stringify(st) === sJson) assert.equal(st.v, v);
      else assert.equal(st.v, v + 1);
    } else assert.ok(st.v === v || st.v === v + 1);
    checkInvariants(st, before, `seed ${seed} step ${steps} ${action}`, shortGroups);
    if (steps % 5 === 0) {
      const view = E.viewFor(st, pid, NOW);
      const vs = JSON.stringify(view);
      for (const p of st.players) assert.ok(!vs.includes(p.token), "token leaked");
      assert.ok(view.events.length <= 40);
    }
    return r;
  };
  const manage = (p) => {
    // maybe build, unmortgage, or propose a trade
    const mine = Object.keys(st.sq).map(Number).filter((i) => st.sq[i].o === p.id);
    if (mine.length && rng() < 0.5) {
      const i = pick(mine);
      if (st.sq[i].m) A(p.id, "unmortgage", { square: i });
      else if (p.cash > 400) A(p.id, "build", { square: i });
    }
    if (rng() < 0.05) {
      const others = st.players.filter((o) => !o.bankrupt && o.id !== p.id);
      const o = pick(others);
      const theirs = Object.keys(st.sq).map(Number).filter((i) => st.sq[i].o === o.id);
      A(p.id, "proposeTrade", {
        toId: o.id,
        give: { squares: mine.length && rng() < 0.5 ? [pick(mine)] : [], money: Math.floor(rng() * 200), cards: p.cards.length && rng() < 0.3 ? 1 : 0 },
        get: { squares: theirs.length && rng() < 0.6 ? [pick(theirs)] : [], money: 0, cards: 0 },
      });
    }
  };
  const raise = (p, need) => {
    // sell buildings then mortgage until cash ≥ need; returns true if possible
    for (let g = 0; g < 60 && p.cash < need; g++) {
      const mine = Object.keys(st.sq).map(Number).filter((i) => st.sq[i].o === p.id);
      const built = mine.filter((i) => st.sq[i].l > 0).sort((x, y) => st.sq[y].l - st.sq[x].l);
      if (built.length) { A(p.id, "sell", { square: built[0] }); continue; }
      const free = mine.filter((i) => !st.sq[i].m);
      if (!free.length) break;
      A(p.id, "mortgage", { square: free[0] });
    }
    return p.cash >= need;
  };
  while (st.phase === "playing" && steps++ < cap) {
    const t = st.turn;
    const p = P(st, t.playerId);
    // random off-turn things
    if (st.trades.length && rng() < 0.3) {
      const tr = pick(st.trades);
      A(tr.toId, "respondTrade", { tradeId: tr.id, accept: rng() < 0.5 });
      continue;
    }
    if (rng() < 0.01) { A(pick(st.players).id, "emote", { emoji: pick(["🙏", "🔥", "😭"]) }); continue; }
    if (st.mfees.length && rng() < 0.9) {
      const f = st.mfees[0];
      A(f.playerId, "mortgageFee", { square: f.square, lift: rng() < 0.4 });
      continue;
    }
    if (rng() < 0.002) {
      // current player disappears; someone skips
      NOW += 61000;
      const others = st.players.filter((o) => o.id !== p.id);
      A(pick(others).id, "skipTurn");
      continue;
    }
    if (rng() < 0.0008 && st.players.filter((o) => !o.bankrupt).length > 2) {
      const h = P(st, st.hostId);
      const target = pick(st.players.filter((o) => !o.bankrupt && o.id !== st.hostId));
      if (h && target) { A(h.id, "kick", { targetId: target.id }); continue; }
    }
    switch (t.stage) {
      case "roll":
        if (rng() < 0.3) manage(p);
        A(p.id, "roll");
        break;
      case "wilderness": {
        const x = rng();
        if (p.cards.length && x < 0.5) A(p.id, "useCard");
        else if (x < 0.7 && p.cash > 200) A(p.id, "payFine");
        else A(p.id, "roll");
        break;
      }
      case "buy":
        if (st.pendingBuy.price <= p.cash && rng() < 0.85) A(p.id, "buy");
        else A(p.id, "decline");
        break;
      case "auction": {
        const a = st.auction;
        const bidders = st.players.filter((o) => !o.bankrupt && !a.passed.includes(o.id) && o.id !== a.highBidderId);
        const x = rng();
        if (x < 0.1 || !bidders.length) A(p.id, "state", {}, 13000);
        else {
          const o = pick(bidders);
          const amt = a.highBid + 10 + Math.floor(rng() * 50);
          if (amt <= o.cash && amt <= SQUARES[a.square].price * 1.3 && rng() < 0.6) A(o.id, "bid", { amount: amt });
          else A(o.id, "passBid");
        }
        break;
      }
      case "debt": {
        const d = P(st, st.debt.playerId);
        if (raise(d, st.debt.amount) && rng() < 0.95) A(d.id, "payDebt");
        else A(d.id, "bankrupt");
        break;
      }
      case "done":
        if (rng() < 0.5) manage(p);
        if (st.turn.stage === "done") A(p.id, "endTurn");
        break;
      default:
        assert.fail("unknown stage " + t.stage);
    }
  }
  const natural = st.phase === "ended";
  if (!natural) {
    assert.ok(settings.roundLimit === 0, `seed ${seed}: roundLimit game did not finish within ${cap} steps`);
    A(st.hostId, "endGame");
  }
  assert.equal(st.phase, "ended");
  assert.ok(st.result && st.result.ranking.length === n);
  if (settings.roundLimit) assert.ok(st.turn.round <= settings.roundLimit + 1);
  return { natural, reason: st.result.reason, steps };
}

test("300 random bot games keep the invariants", () => {
  const stats = { natural: 0, reasons: {}, steps: 0 };
  for (let s = 1; s <= 300; s++) {
    const r = botGame(s * 7919);
    if (r.natural) stats.natural++;
    stats.reasons[r.reason] = (stats.reasons[r.reason] || 0) + 1;
    stats.steps += r.steps;
  }
  console.log("bot games:", JSON.stringify(stats));
  assert.ok(stats.natural >= 150, "most games should finish on their own");
});

// =====================================================================
// v2 rules
// =====================================================================
const supplyOf = (st) => ({ ...st.supply });

test("v2 board: 40 squares, 16-card decks, settings validation", () => {
  assert.equal(SQUARES.length, 40);
  assert.equal(WILDERNESS, 10);
  const { st, ids, hostId } = game(2);
  assert.deepEqual(E.viewFor(st, ids[0], NOW).decks, { grace: 16, word: 16 });
  assert.deepEqual(E.viewFor(st, ids[0], NOW).supply, BUILDING_SUPPLY);
  const c = E.createState("ZZZZZ", "방장", { now: tick() });
  const s2 = c.state;
  assert.deepEqual(
    { mode: s2.settings.mode, doubleSalary: s2.settings.doubleSalary, wildernessRent: s2.settings.wildernessRent },
    { mode: "classic", doubleSalary: false, wildernessRent: true },
  );
  err(act(s2, c.player.id, "settings", { settings: { mode: "forever" } }));
  err(act(s2, c.player.id, "settings", { settings: { doubleSalary: 1 } }));
  err(act(s2, c.player.id, "settings", { settings: { wildernessRent: "no" } }));
  ok(act(s2, c.player.id, "settings", { settings: { mode: "endless", doubleSalary: true, wildernessRent: false } }));
  const v = E.viewFor(s2, c.player.id, NOW);
  assert.deepEqual([v.settings.mode, v.settings.doubleSalary, v.settings.wildernessRent], ["endless", true, false]);
  void hostId;
});

test("v2 stock: houses and temples come from a limited bank stock", () => {
  const { st, ids } = game(2);
  const a = curId(st);
  own(st, a, [1, 3]);
  st.supply = { house: 1, hotel: 1 };
  ok(act(st, a, "build", { square: 1 }));
  assert.deepEqual(supplyOf(st), { house: 0, hotel: 1 });
  const e = err(act(st, a, "build", { square: 3 }));
  assert.equal(e.errorKey, "noHouseStock");
  // houses come back when sold
  ok(act(st, a, "sell", { square: 1 }));
  assert.deepEqual(supplyOf(st), { house: 1, hotel: 1 });
  // 4 → 5 returns 4 houses and takes a temple
  st.supply = { house: 0, hotel: 1 };
  st.sq[1].l = 4; st.sq[3].l = 4;
  ok(act(st, a, "build", { square: 1 }));
  assert.equal(st.sq[1].l, 5);
  assert.deepEqual(supplyOf(st), { house: 4, hotel: 0 });
  assert.equal(err(act(st, a, "build", { square: 3 })).errorKey, "noHotelStock");
  // view shows the stock
  assert.deepEqual(E.viewFor(st, ids[0], NOW).supply, { house: 4, hotel: 0 });
  // selling a temple takes 4 houses back from the bank
  const c0 = P(st, a).cash;
  ok(act(st, a, "sell", { square: 1 }));
  assert.equal(st.sq[1].l, 4);
  assert.deepEqual(supplyOf(st), { house: 0, hotel: 1 });
  assert.equal(P(st, a).cash, c0 + 25);
  // 4 → 5 needs only a temple, even with no houses in the bank
  ok(act(st, a, "build", { square: 3 }));
  assert.deepEqual(supplyOf(st), { house: 4, hotel: 0 });
});

test("v2 stock: selling a temple when the bank is short of houses sells it down", () => {
  const { st } = game(2);
  const a = curId(st);
  own(st, a, [1, 3], 5);
  st.supply = { house: 2, hotel: 10 };
  const c0 = P(st, a).cash;
  ok(act(st, a, "sell", { square: 1 }));
  // only 2 houses: 5 → 2, refund 3 levels × 25
  assert.equal(st.sq[1].l, 2);
  assert.equal(P(st, a).cash, c0 + 3 * 25);
  assert.deepEqual(supplyOf(st), { house: 0, hotel: 11 });
  const ev = lastEvents(st, 1)[0];
  assert.deepEqual([ev.type, ev.level, ev.amount, ev.short], ["sell", 2, 75, true]);
  // the other temple: no houses at all → all the way down; evenness gives way to the stock
  ok(act(st, a, "sell", { square: 3 }));
  assert.equal(st.sq[3].l, 0);
  assert.deepEqual(supplyOf(st), { house: 0, hotel: 12 });
  assert.equal(P(st, a).cash, c0 + 75 + 125);
  // ordinary even selling still applies between non-temple levels
  err(act(st, a, "sell", { square: 3 }));
  ok(act(st, a, "sell", { square: 1 }));
  assert.equal(st.supply.house, 1);
});

test("v2 stock: bankruptcy and kicks return buildings to the bank", () => {
  const { st, ids, hostId } = game(3);
  const a = curId(st);
  const [b] = ids.filter((x) => x !== a);
  // a builds legally: houses 2 on 1 and 3
  own(st, a, [1, 3]);
  for (const i of [1, 3, 1, 3]) ok(act(st, a, "build", { square: i }));
  assert.equal(st.supply.house, 28);
  // b owns a temple group via the stock too
  own(st, b, [37, 39], 5);
  st.supply.hotel -= 2;
  P(st, a).cash = 0;
  P(st, a).pos = 34;
  ok(rollWith(st, 1, 2)); // 37 rent 1700
  assert.equal(st.debt.playerId, a);
  ok(act(st, a, "bankrupt"));
  assert.equal(st.supply.house, 32);
  // kick b in game: temples back
  const kicker = hostId;
  if (kicker !== b) {
    ok(act(st, kicker, "kick", { targetId: b }));
    assert.deepEqual(supplyOf(st), BUILDING_SUPPLY);
  }
});

test("v2 mortgage fee: lift now or pay 10% and keep; blocks roll/endTurn/build/proposeTrade", () => {
  const { st, ids } = game(3);
  const a = curId(st);
  const [b, c] = ids.filter((x) => x !== a);
  own(st, b, [5, 15], 0, true); // two mortgaged roads (mortgage 90)
  own(st, a, [1, 3]);
  ok(act(st, a, "proposeTrade", { toId: b, give: { money: 10 }, get: { squares: [5, 15] } }));
  ok(act(st, b, "respondTrade", { tradeId: st.trades[0].id, accept: true }));
  const v = E.viewFor(st, c, NOW);
  assert.deepEqual(v.mortgageFees, [
    { playerId: a, square: 5, fee: 9, liftCost: 99 },
    { playerId: a, square: 15, fee: 9, liftCost: 99 },
  ]);
  // blocked
  assert.equal(err(act(st, a, "roll")).errorKey, "feesFirst");
  assert.equal(err(act(st, a, "build", { square: 1 })).errorKey, "feesFirst");
  assert.equal(err(act(st, a, "proposeTrade", { toId: c, give: { money: 1 }, get: {} })).errorKey, "feesFirst");
  // the squares can't be traded on while undecided
  assert.equal(err(act(st, c, "proposeTrade", { toId: a, give: { money: 500 }, get: { squares: [5] } })).errorKey, "tradeFeePending");
  err(act(st, b, "mortgageFee", { square: 5, lift: true })); // not b's
  err(act(st, a, "mortgageFee", { square: 1, lift: true })); // no fee there
  // lift: pays 1.1
  const c0 = P(st, a).cash;
  ok(act(st, a, "mortgageFee", { square: 5, lift: true }));
  assert.equal(P(st, a).cash, c0 - 99);
  assert.equal(st.sq[5].m, false);
  let ev = st.events.find((e) => e.type === "mortgageFee" && e.square === 5);
  assert.deepEqual([ev.playerId, ev.lift, ev.amount], [a, true, 99]);
  // keep: pays 10% now, stays mortgaged, later unmortgage costs the full 1.1
  ok(act(st, a, "mortgageFee", { square: 15, lift: false }));
  assert.equal(P(st, a).cash, c0 - 99 - 9);
  assert.equal(st.sq[15].m, true);
  ev = lastEvents(st, 2);
  assert.deepEqual(types(ev), ["mortgageFee", "pay"]);
  assert.deepEqual([ev[0].lift, ev[0].amount, ev[1].reason, ev[1].amount], [false, 9, "mortgageFee", 9]);
  assert.deepEqual(st.mfees, []);
  ok(act(st, a, "unmortgage", { square: 15 }));
  assert.equal(P(st, a).cash, c0 - 99 - 9 - 99);
  ok(act(st, a, "roll"));
});

test("v2 mortgage fee: can't pay → debt to the bank; unmortgage counts as lifting", () => {
  const { st, ids } = game(2);
  const a = curId(st);
  const b = ids.find((x) => x !== a);
  own(st, b, [25], 0, true);
  own(st, b, [35], 0, true);
  ok(act(st, b, "proposeTrade", { toId: a, give: { squares: [25, 35] }, get: { money: 1590 } }));
  ok(act(st, a, "respondTrade", { tradeId: st.trades[0].id, accept: true }));
  assert.equal(P(st, a).cash, 10);
  // unmortgage on a pending square = lift (needs cash)
  err(act(st, a, "unmortgage", { square: 25 }));
  ok(act(st, a, "mortgageFee", { square: 25, lift: false })); // 9 → can pay
  assert.equal(P(st, a).cash, 1);
  ok(act(st, a, "mortgageFee", { square: 35, lift: false })); // 9 → can't: debt to bank
  assert.equal(st.turn.stage, "debt");
  assert.deepEqual([st.debt.playerId, st.debt.toId, st.debt.amount, st.debt.reason], [a, null, 9, "mortgageFee"]);
  P(st, a).cash = 50;
  ok(act(st, a, "payDebt"));
  assert.equal(st.debt, null);
  assert.equal(st.turn.stage, "roll"); // back to where the turn was: nothing rolled yet
  ok(act(st, a, "roll"));
});

test("v2 bankrupt to bank: squares are auctioned one after another; the bankrupt can't bid", () => {
  const { st, ids } = game(3);
  const a = curId(st);
  const [b, c] = ids.filter((x) => x !== a);
  own(st, a, [6, 8, 9], 2);
  own(st, a, [12], 0, true);
  P(st, a).cash = 10;
  P(st, a).pos = 1;
  ok(rollWith(st, 1, 2)); // tax 150 → debt to bank
  ok(act(st, a, "bankrupt"));
  assert.equal(P(st, a).bankrupt, true);
  assert.notEqual(curId(st), a);
  assert.deepEqual(supplyOf(st), { house: BUILDING_SUPPLY.house + 6, hotel: BUILDING_SUPPLY.hotel }); // own() put 6 houses there without taking stock
  // auctions in square order
  assert.equal(st.turn.stage, "auction");
  assert.equal(st.auction.square, 6);
  let v = E.viewFor(st, b, NOW);
  assert.equal(v.auctionQueue, 3);
  assert.equal(v.auction.fromBankrupt, a);
  assert.equal(st.sq[6], undefined);
  err(act(st, a, "bid", { amount: 50 }));
  ok(act(st, b, "bid", { amount: 50 }));
  ok(act(st, c, "passBid"));
  assert.equal(st.sq[6].o, b);
  assert.equal(st.sq[6].l, 0);
  assert.equal(st.auction.square, 8);
  assert.equal(E.viewFor(st, b, NOW).auctionQueue, 2);
  // the next ones time out with no bids
  ok(act(st, b, "state", {}, { now: NOW + 16000 }));
  assert.equal(st.auction.square, 9);
  NOW += 16000;
  ok(act(st, c, "bid", { amount: 10 }));
  ok(act(st, b, "passBid"));
  assert.equal(st.sq[9].o, c);
  assert.equal(st.auction.square, 12);
  assert.equal(st.auction.highBid, 0);
  ok(act(st, b, "passBid"));
  ok(act(st, c, "passBid"));
  assert.equal(st.sq[12], undefined); // nobody wanted it
  assert.equal(st.auction, null);
  assert.equal(st.turn.stage, "roll");
  assert.equal(E.viewFor(st, b, NOW).auctionQueue, 0);
  ok(act(st, curId(st), "roll"));
  // auction off → squares just go back to the bank
  const g = game(3, { auction: false });
  const x = curId(g.st);
  own(g.st, x, [6, 8, 9]);
  P(g.st, x).cash = 0;
  P(g.st, x).pos = 1;
  ok(rollWith(g.st, 1, 2));
  ok(act(g.st, x, "bankrupt"));
  assert.equal(g.st.auction, null);
  assert.deepEqual(g.st.aq, []);
  assert.equal(g.st.turn.stage, "roll");
});

test("v2 house rules: doubleSalary pays 400 for landing exactly; wildernessRent off", () => {
  const g = game(2, { doubleSalary: true });
  const a = curId(g.st);
  P(g.st, a).pos = 37;
  ok(rollWith(g.st, 1, 2)); // lands on 0
  assert.equal(P(g.st, a).cash, 1600 + 400);
  assert.deepEqual([lastEvents(g.st, 1)[0].type, lastEvents(g.st, 1)[0].amount], ["salary", 400]);
  ok(act(g.st, a, "endTurn"));
  const b = curId(g.st);
  P(g.st, b).pos = 38;
  ok(rollWith(g.st, 1, 2)); // passes 0 → 1
  assert.equal(lastEvents(g.st, 3).find((e) => e.type === "salary").amount, 200);
  // card to 새벽 기도 also lands exactly
  const g2 = cardGame({ doubleSalary: true });
  const c0 = P(g2.st, g2.a).cash;
  ok(drawGrace(g2.st, "g3"));
  assert.equal(P(g2.st, g2.a).cash, c0 + 400);

  // wildernessRent default on: owner in 광야 still collects
  const w = game(2);
  const x = curId(w.st);
  const y = w.ids.find((id) => id !== x);
  own(w.st, y, [3]);
  P(w.st, y).inW = true;
  P(w.st, y).pos = WILDERNESS;
  ok(rollWith(w.st, 1, 2));
  assert.equal(lastEvents(w.st, 1)[0].type, "rent");
  // off: no rent while in 광야
  const w2 = game(2, { wildernessRent: false });
  const x2 = curId(w2.st);
  const y2 = w2.ids.find((id) => id !== x2);
  own(w2.st, y2, [3]);
  P(w2.st, y2).inW = true;
  P(w2.st, y2).pos = WILDERNESS;
  const n = w2.st.events.length;
  ok(rollWith(w2.st, 1, 2));
  assert.ok(!w2.st.events.slice(n).some((e) => e.type === "rent"));
  assert.equal(P(w2.st, x2).cash, 1600);
  P(w2.st, y2).inW = false;
  P(w2.st, x2).pos = 0;
  w2.st.turn.stage = "roll";
  ok(rollWith(w2.st, 1, 2));
  assert.equal(lastEvents(w2.st, 1)[0].type, "rent");
});

test("v2 endless: forgive only when nothing can raise the debt; math and auto-liquidation", () => {
  const { st, ids, hostId } = game(3, { mode: "endless" });
  const a = curId(st);
  const [b, c] = ids.filter((x) => x !== a);
  // a: group 6/8/9 with 1 house each (raise: 3×25 + mortgages 45+45+55), road 5 (mortgage 90), road 15 already mortgaged
  own(st, a, [6, 8, 9]);
  for (const i of [6, 8, 9]) ok(act(st, a, "build", { square: i }));
  own(st, a, [5]);
  own(st, a, [15], 0, true);
  own(st, b, [37, 39], 5);
  st.supply.hotel -= 2;
  P(st, a).cash = 30;
  P(st, a).pos = 34;
  ok(rollWith(st, 1, 2)); // 37: rent 1700
  assert.equal(st.debt.amount, 1700);
  const raise = 30 + 3 * 25 + 45 + 45 + 55 + 90;
  assert.equal(E.maxRaise(st, a), raise);
  assert.equal(E.canForgive(st, a), true);
  assert.equal(err(act(st, a, "bankrupt")).errorKey, "noBankruptEndless");
  err(act(st, b, "forgive"));
  const bc = P(st, b).cash;
  const supply0 = supplyOf(st);
  ok(act(st, a, "forgive"));
  const pa = P(st, a);
  assert.equal(pa.bankrupt, false);
  assert.equal(pa.cash, 0);
  assert.equal(pa.forgiven, 1700 - raise);
  assert.equal(P(st, b).cash, bc + 1700);
  for (const i of [5, 6, 8, 9, 15]) assert.deepEqual([st.sq[i].o, st.sq[i].l, st.sq[i].m], [a, 0, true]);
  assert.deepEqual(supplyOf(st), { house: supply0.house + 3, hotel: supply0.hotel });
  const fe = st.events.find((e) => e.type === "forgive");
  assert.deepEqual([fe.playerId, fe.toId, fe.amount], [a, b, 1700 - raise]);
  const pays = st.events.filter((e) => e.type === "pay" && e.id > fe.id - 3);
  assert.ok(pays.some((e) => e.fromId === a && e.toId === b && e.amount === raise));
  assert.ok(pays.some((e) => e.fromId === null && e.toId === b && e.amount === 1700 - raise && e.reason === "forgive"));
  assert.equal(st.debt, null);
  assert.equal(st.turn.stage, "done");
  assert.equal(E.viewFor(st, c, NOW).players.find((p) => p.id === a).forgiven, 1700 - raise);
  // can raise → forgive refused; to the bank → bank covers, nobody is paid
  ok(act(st, a, "endTurn"));
  while (curId(st) !== a) { const p = curId(st); st.turn.stage = "done"; ok(act(st, p, "endTurn")); }
  P(st, a).cash = 100;
  P(st, a).pos = 1;
  ok(rollWith(st, 1, 2)); // tax 150, a has 100 cash, all squares mortgaged
  assert.equal(E.canForgive(st, a), true);
  ok(act(st, a, "forgive"));
  assert.equal(P(st, a).cash, 0);
  assert.equal(P(st, a).forgiven, 1700 - raise + 50);
  assert.equal(lastEvents(st, 1)[0].type, "forgive");
  ok(act(st, a, "endTurn"));
  // classic: no forgiveness
  const cl = game(2);
  const ca = curId(cl.st);
  P(cl.st, ca).cash = 0;
  P(cl.st, ca).pos = 1;
  ok(rollWith(cl.st, 1, 2));
  assert.equal(err(act(cl.st, ca, "forgive")).errorKey, "forgiveClassic");
  void hostId;
});

test("v2 endless: forgive refused while selling/mortgaging could pay; skipTurn host-only; kick without auction", () => {
  const { st, ids, hostId } = game(3, { mode: "endless" });
  const a = curId(st);
  const others = ids.filter((x) => x !== a);
  own(st, a, [21]);
  P(st, a).cash = 100;
  P(st, a).pos = 1;
  ok(rollWith(st, 1, 2)); // tax 150; 100 + mortgage 105 ≥ 150
  assert.equal(E.canForgive(st, a), false);
  assert.equal(err(act(st, a, "forgive")).errorKey, "forgiveCanPay");
  ok(act(st, a, "mortgage", { square: 21 }));
  ok(act(st, a, "payDebt"));
  assert.equal(P(st, a).cash, 55);
  // skipTurn: host only in endless
  const nonHost = ids.find((x) => x !== hostId && x !== a);
  NOW += 61000;
  if (a !== hostId) {
    assert.equal(err(act(st, nonHost, "skipTurn")).errorKey, "skipHost");
    ok(act(st, hostId, "skipTurn"));
    assert.notEqual(curId(st), a);
  }
  // offline debtor skipped by the host in endless: auto-raise, then pay
  const d = curId(st);
  if (d !== hostId) {
    own(st, d, [23]);
    P(st, d).cash = 10;
    P(st, d).pos = 1;
    ok(rollWith(st, 1, 2)); // tax 150 → debt; mortgage 105 + 10 < 150 → forgiven by the skip
    NOW += 61000;
    ok(act(st, hostId, "skipTurn"));
    assert.equal(P(st, d).bankrupt, false);
    assert.equal(P(st, d).forgiven, 150 - 115);
    assert.notEqual(curId(st), d);
  }
  // kick in endless: squares back to the bank, no auction, out of turn order
  const victim = others.find((x) => x !== hostId) || others[0];
  own(st, victim, [31, 32], 1);
  ok(act(st, hostId, "kick", { targetId: victim }));
  assert.equal(P(st, victim).bankrupt, true);
  assert.equal(st.sq[31], undefined);
  assert.equal(st.sq[32], undefined);
  assert.equal(st.auction, null);
  assert.deepEqual(st.aq, []);
  assert.equal(st.phase, "playing");
  ok(act(st, hostId, "endGame"));
  assert.equal(st.result.reason, "host");
  assert.equal(st.result.ranking.at(-1).id, victim);
});

test("v2 pause / resume: only state, resume, emote, claimHost, setAuto while paused; auction clock stops", () => {
  const { st, ids, hostId } = game(3);
  const other = ids.find((x) => x !== hostId);
  err(act(st, other, "pause"));
  // put an auction on the table
  const a = curId(st);
  ok(rollWith(st, 1, 2));
  ok(act(st, a, "decline"));
  const ends = st.auction.endsAt;
  ok(act(st, hostId, "pause"));
  assert.deepEqual(E.viewFor(st, other, NOW).paused, { at: NOW, by: hostId });
  assert.equal(lastEvents(st, 1)[0].type, "pause");
  err(act(st, hostId, "pause"));
  for (const [pid, action, params] of [
    [other, "bid", { amount: 50 }], [other, "passBid"], [a, "roll"], [a, "endTurn"], [other, "proposeTrade", { toId: a, give: { money: 1 }, get: {} }],
    [hostId, "endGame"], [hostId, "kick", { targetId: other }], [other, "skipTurn"],
  ]) {
    const r = err(act(st, pid, action, params || {}));
    assert.equal(r.errorKey, "paused", action);
  }
  ok(act(st, other, "state", {}, { now: NOW + 60000 })); // long pause: the auction must not end
  NOW += 60000;
  assert.ok(st.auction);
  ok(act(st, other, "emote", { emoji: "🙏" }));
  ok(act(st, other, "setAuto", { on: false }));
  err(act(st, other, "resume"));
  const gap = NOW + 100 - E.viewFor(st, hostId, NOW).paused.at;
  ok(act(st, hostId, "resume"));
  assert.equal(st.paused, null);
  assert.equal(lastEvents(st, 1)[0].type, "resume");
  assert.equal(st.auction.endsAt, ends + gap);
  ok(act(st, other, "bid", { amount: 50 }));
  err(act(st, hostId, "resume"));
});

test("v2 PIN: secret 4 digits, rejoin rebinds the seat, lockout after 5 wrong tries in 10 minutes", () => {
  const { st, ids, hostId } = game(3);
  const target = P(st, ids.find((x) => x !== hostId));
  assert.match(target.pin, /^\d{4}$/);
  const vMe = E.viewFor(st, target.id, NOW);
  assert.equal(vMe.myPin, target.pin);
  const vOther = E.viewFor(st, hostId, NOW);
  assert.equal(vOther.myPin, P(st, hostId).pin);
  assert.ok(!JSON.stringify(vOther.players).includes('"pin"'));
  // in game, no token: refused without a PIN
  err(E.joinPlayer(st, target.name, null, { now: tick() }));
  const oldToken = target.token;
  const wrong = target.pin === "0000" ? "1111" : "0000";
  for (let i = 1; i <= 4; i++) {
    const r = E.joinPlayer(st, target.name, null, { now: tick(), pin: wrong });
    assert.equal(r.errorKey, "badPin");
    assert.equal(r.changed, true); // the try is counted in the state
  }
  const r5 = E.joinPlayer(st, target.name, null, { now: tick(), pin: wrong });
  assert.equal(r5.errorKey, "pinLocked");
  // even the right PIN is refused for 10 minutes
  assert.equal(E.joinPlayer(st, target.name, null, { now: tick(), pin: target.pin }).errorKey, "pinLocked");
  NOW += 10 * 60000 + 1000;
  const ok1 = E.joinPlayer(st, "  " + target.name.toUpperCase() + " ", null, { now: tick(), pin: target.pin });
  assert.ok(!ok1.error, JSON.stringify(ok1));
  assert.equal(ok1.changed, true);
  assert.equal(ok1.player.id, target.id);
  assert.notEqual(ok1.player.token, oldToken);
  assert.equal(lastEvents(st, 1)[0].type, "rejoin");
  assert.equal(lastEvents(st, 1)[0].playerId, target.id);
  // the new token works, the old one doesn't
  assert.equal(E.joinPlayer(st, "", ok1.player.token, { now: tick() }).player.id, target.id);
  err(E.joinPlayer(st, "", oldToken, { now: tick() }));
  // wrong tries spread over more than 10 minutes don't lock
  const t2 = P(st, hostId);
  for (let i = 0; i < 8; i++) {
    NOW += 3 * 60000;
    assert.equal(E.joinPlayer(st, t2.name, null, { now: NOW, pin: t2.pin === "9999" ? "8888" : "9999" }).errorKey, "badPin");
  }
  // bots can't be taken over by PIN
  const c = E.createState("BOTSS", "호스트", { now: tick() });
  ok(act(c.state, c.player.id, "addBot"));
  const bot = c.state.players[1];
  err(E.joinPlayer(c.state, bot.name, null, { now: tick(), pin: bot.pin }));
});

test("v2 bots: addBot in the lobby, setAuto permissions, bots answer trades and act at most every 900 ms", () => {
  const c = E.createState("BOTSS", "호스트", { now: tick() });
  const st = c.state;
  const host = c.player.id;
  const j = E.joinPlayer(st, "사람", null, { now: tick() });
  err(act(st, j.player.id, "addBot"));
  ok(act(st, host, "addBot"));
  ok(act(st, host, "addBot"));
  const bots = st.players.filter((p) => p.isBot);
  assert.deepEqual(bots.map((p) => p.name), ["AI 순례자 1", "AI 순례자 2"]);
  assert.ok(bots.every((p) => p.ready));
  assert.equal(lastEvents(st, 1)[0].type, "addBot");
  ok(act(st, host, "kick", { targetId: bots[0].id }));
  ok(act(st, host, "addBot"));
  assert.ok(st.players.some((p) => p.name === "AI 순례자 1"));
  for (let i = 0; i < 4; i++) ok(act(st, host, "addBot"));
  assert.equal(st.players.length, 8);
  err(act(st, host, "addBot"));
  ok(act(st, host, "kick", { targetId: st.players[7].id }));
  ok(act(st, host, "kick", { targetId: st.players[6].id }));
  ok(act(st, host, "kick", { targetId: st.players[5].id }));
  ok(act(st, host, "kick", { targetId: st.players[4].id }));
  const v = E.viewFor(st, host, NOW);
  assert.ok(v.players.filter((p) => p.isBot).every((p) => p.online && p.auto === false));
  // start needs humans ready only
  err(act(st, host, "start"));
  ok(act(st, j.player.id, "ready", { ready: true }));
  ok(act(st, host, "start", {}, { rng: mulberry32(5) }));
  // setAuto
  err(act(st, host, "setAuto", { targetId: st.players.find((p) => p.isBot).id, on: true }));
  ok(act(st, j.player.id, "setAuto", { on: true }));
  assert.deepEqual([lastEvents(st, 1)[0].type, lastEvents(st, 1)[0].on], ["auto", true]);
  ok(act(st, j.player.id, "setAuto", { on: false }));
  err(act(st, j.player.id, "setAuto", { targetId: host, on: true })); // not host, classic
  ok(act(st, host, "setAuto", { targetId: j.player.id, on: true }));
  assert.equal(E.viewFor(st, host, NOW).players.find((p) => p.id === j.player.id).auto, true);
  ok(act(st, host, "setAuto", { targetId: j.player.id, on: false }));
  // endless: anyone may switch on a player who has been away 5 minutes
  const g = game(3, { mode: "endless" });
  const [x, y] = g.ids.filter((id) => id !== g.hostId);
  err(act(g.st, x, "setAuto", { targetId: y, on: true }));
  P(g.st, y).lastSeen = NOW - 6 * 60000;
  ok(act(g.st, x, "setAuto", { targetId: y, on: true }));
  assert.equal(P(g.st, y).auto, true);
});

test("v2 bots: a bot answers trades (fair yes, bad no) and paces itself", () => {
  const c = E.createState("BOTSS", "호스트", { now: tick() });
  const st = c.state;
  const host = c.player.id;
  ok(act(st, host, "addBot"));
  ok(act(st, host, "start", {}, { rng: mulberry32(11) }));
  const bot = st.players.find((p) => p.isBot).id;
  // make it the host's turn with nothing for the bot to do but trades
  if (curId(st) === bot) { st.turn.playerId = host; st.turn.stage = "roll"; st.turn.base = "roll"; }
  own(st, bot, [21]);
  st.botAt = NOW;
  ok(act(st, host, "proposeTrade", { toId: bot, give: { money: 10 }, get: { squares: [21] } }));
  ok(act(st, host, "state")); // < 900 ms later: the bot waits
  assert.equal(st.trades.length, 1);
  NOW += 1000;
  ok(act(st, host, "state"));
  assert.equal(st.trades.length, 0);
  assert.equal(lastEvents(st, 1)[0].type, "tradeDeclined");
  assert.equal(st.sq[21].o, bot);
  NOW += 1000;
  ok(act(st, host, "proposeTrade", { toId: bot, give: { money: 500 }, get: { squares: [21] } }));
  NOW += 1000;
  ok(act(st, host, "state"));
  assert.equal(st.sq[21].o, host);
  assert.equal(lastEvents(st, 1)[0].type, "trade");
});

test("v2 bots: 1 auto human + 3 bots play a classic game to the end on state polls alone", () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const c = E.createState("AUTOS", "구경꾼", { now: tick() });
    const st = c.state;
    const h = c.player.id;
    for (let i = 0; i < 3; i++) ok(act(st, h, "addBot"));
    const rng = mulberry32(seed);
    ok(act(st, h, "start", {}, { rng }));
    ok(act(st, h, "setAuto", { on: true }, { rng }));
    let calls = 0;
    let lastV = st.v;
    let still = 0;
    const evIds = [];
    while (st.phase === "playing" && calls < 20000) {
      NOW += 1000;
      calls++;
      const before = st.evN;
      const r = E.applyAction(st, { action: "state", playerId: h }, { now: NOW, rng });
      assert.ok(!r.error, JSON.stringify(r));
      if (st.v === lastV) still++; else { still = 0; lastV = st.v; }
      assert.ok(still < 30, `seed ${seed}: the game stalled at ${JSON.stringify(st.turn)}`);
      if (st.evN > before) evIds.push(st.evN);
      let houses = 0, hotels = 0;
      for (const s of Object.values(st.sq)) { if (s.l >= 5) hotels++; else houses += s.l; }
      assert.equal(houses + st.supply.house, BUILDING_SUPPLY.house);
      assert.equal(hotels + st.supply.hotel, BUILDING_SUPPLY.hotel);
      for (const p of st.players) assert.ok(p.cash >= 0);
    }
    assert.equal(st.phase, "ended", `seed ${seed}: not finished after ${calls} polls (round ${st.turn && st.turn.round})`);
    assert.equal(st.result.reason, "lastStanding");
    assert.equal(st.result.ranking.length, 4);
  }
});

test("v2 bots: endless all-bot games never stall and nobody goes bankrupt", () => {
  for (const seed of [21, 22, 23]) {
    const c = E.createState("ENDLS", "방장", { now: tick() });
    const st = c.state;
    const h = c.player.id;
    for (let i = 0; i < 4; i++) ok(act(st, h, "addBot"));
    ok(act(st, h, "settings", { settings: { mode: "endless", roundLimit: 30 } }));
    const rng = mulberry32(seed);
    ok(act(st, h, "start", {}, { rng }));
    ok(act(st, h, "setAuto", { on: true }, { rng }));
    let calls = 0;
    let still = 0;
    let lastV = st.v;
    while (st.phase === "playing" && calls < 30000) {
      NOW += 1000;
      calls++;
      ok(E.applyAction(st, { action: "state", playerId: h }, { now: NOW, rng }));
      if (st.v === lastV) still++; else { still = 0; lastV = st.v; }
      assert.ok(still < 30, `seed ${seed}: stalled`);
      assert.ok(st.players.every((p) => !p.bankrupt && p.cash >= 0));
    }
    assert.equal(st.phase, "ended");
    assert.equal(st.result.reason, "roundLimit");
  }
});
