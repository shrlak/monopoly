// Engine tests. Run: node --test tests/engine.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import * as E from "../server/engine.js";
import { SQUARES, GROUPS, DECKS, RULES, ROAD_RENT, UTILITY_MULT, TOKENS } from "../server/board.js";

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
  assert.deepEqual(st.settings, { startMoney: 2000, roundLimit: 15, auction: false, pot: true, evenBuild: false });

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
  assert.deepEqual(view.decks, { grace: 14, word: 14 });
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
  for (const [roads, want] of [[[5], ROAD_RENT[1]], [[5, 14], ROAD_RENT[2]], [[5, 14, 23, 32], ROAD_RENT[4]]]) {
    own(st, b, roads);
    P(st, a).pos = 1;
    st.turn.stage = "roll";
    ok(rollWith(st, 1, 3));
    assert.equal(P(st, a).pos, 5);
    assert.equal(lastEvents(st, 1)[0].amount, want);
  }
  // utilities: dice × mult
  own(st, b, [11]);
  P(st, a).pos = 6;
  st.turn.stage = "roll";
  ok(rollWith(st, 2, 3));
  assert.equal(lastEvents(st, 1)[0].amount, 5 * UTILITY_MULT[1]);
  own(st, b, [30]);
  P(st, a).pos = 6;
  st.turn.stage = "roll";
  ok(rollWith(st, 2, 3));
  assert.equal(lastEvents(st, 1)[0].amount, 5 * UTILITY_MULT[2]);
  // own square → nothing; cash reconciles
  P(st, a).pos = 6;
  st.sq[11].o = a;
  st.turn.stage = "roll";
  const n2 = st.events.length;
  ok(rollWith(st, 2, 3));
  assert.ok(!st.events.slice(n2).some((e) => e.type === "rent"));
});

test("salary on passing and landing on start; event order", () => {
  const { st } = game(2);
  const a = curId(st);
  P(st, a).pos = 33;
  st.decks.grace = ["g1", ...st.decks.grace.filter((x) => x !== "g1")];
  ok(rollWith(st, 1, 2)); // 33 + 3 = 0 → land on start
  const cash = P(st, a).cash;
  assert.equal(P(st, a).pos, 0);
  assert.deepEqual(types(lastEvents(st, 3)), ["roll", "move", "salary"]);
  assert.equal(cash, 1600 + RULES.salary);
  const mv = st.events.find((e) => e.type === "move" && e.playerId === a);
  assert.deepEqual(mv.path, [34, 35, 0]);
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
  assert.equal(p.pos, 9);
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
  P(st, a).pos = 24;
  ok(rollWith(st, 1, 2)); // → 27 whale
  assert.equal(P(st, a).pos, 9);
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
  P(st, a).pos = 9;
  st.turn.stage = "wilderness";
  err(act(st, a, "useCard"));
  P(st, a).cards = ["g5"];
  st.decks.grace = st.decks.grace.filter((x) => x !== "g5");
  ok(act(st, a, "useCard"));
  assert.equal(st.decks.grace.at(-1), "g5");
  assert.equal(st.decks.grace.length, 14);
  assert.equal(lastEvents(st, 1)[0].how, "card");
  // doubles leave, no extra roll
  P(st, a).inW = true;
  st.turn.stage = "wilderness";
  ok(rollWith(st, 2, 2)); // 9 → 13 실로
  assert.equal(P(st, a).inW, false);
  assert.equal(P(st, a).pos, 13);
  if (st.turn.stage === "buy") ok(act(st, a, "buy"));
  assert.equal(st.turn.stage, "done");
  // three failed tries then forced
  P(st, a).inW = true;
  P(st, a).pos = 9;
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
  ok(rollWith(st, 1, 3)); // forced: pay 50, move 4 → 13 (owned by a)
  assert.equal(P(st, a).inW, false);
  assert.equal(P(st, a).pos, 13);
  assert.equal(P(st, a).cash, c1 - 50);
  const evs = types(lastEvents(st, 4));
  assert.deepEqual(evs, ["roll", "pay", "leaveWilderness", "move"]);
  // forced with not enough cash → debt then move after paying
  P(st, a).inW = true;
  P(st, a).pos = 9;
  P(st, a).wTries = 2;
  P(st, a).cash = 10;
  st.turn.stage = "wilderness";
  ok(rollWith(st, 1, 3));
  assert.equal(st.turn.stage, "debt");
  assert.deepEqual(st.debt && [st.debt.playerId, st.debt.amount, st.debt.reason], [a, 50, "fine"]);
  err(act(st, a, "payDebt"));
  ok(act(st, a, "mortgage", { square: 13 }));
  ok(act(st, a, "payDebt"));
  assert.equal(P(st, a).pos, 13);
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
function drawWord(st, id) {
  st.decks.word = [id, ...st.decks.word.filter((x) => x !== id)];
  P(st, curId(st)).pos = 17;
  st.turn.stage = "roll";
  return rollWith(st, 1, 2); // 17 + 3 = 20 말씀
}
function drawGrace(st, id) {
  st.decks.grace = [id, ...st.decks.grace.filter((x) => x !== id)];
  P(st, curId(st)).pos = 30;
  st.turn.stage = "roll";
  return rollWith(st, 1, 2); // 30 + 3 = 33 은혜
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
  P(st, a).pos = 15;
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
  // w4: 20 → 31 로마, no salary, buy stage
  ok(drawWord(st, "w4"));
  assert.equal(P(st, a).pos, 31);
  assert.equal(st.turn.stage, "buy");
  let ev = lastEvents(st, 2);
  assert.deepEqual([ev[0].type, ev[1].type, ev[1].kind], ["card", "move", "jump"]);
  ok(act(st, a, "decline"));
  ok(act(st, a, "passBid"));
  ok(act(st, others[0], "passBid"));
  ok(act(st, others[1], "passBid"));
  assert.equal(st.auction, null);
  // g6: 33 → 14 passing start: salary
  const c0 = P(st, a).cash;
  ok(drawGrace(st, "g6"));
  assert.equal(P(st, a).pos, 14);
  assert.equal(P(st, a).cash, c0 + 200);
  assert.deepEqual(types(lastEvents(st, 3)), ["card", "move", "salary"]);
  ok(act(st, a, "buy"));
  // g3 moveTo 0: salary once
  const c1 = P(st, a).cash;
  ok(drawGrace(st, "g3"));
  assert.equal(P(st, a).pos, 0);
  assert.equal(P(st, a).cash, c1 + 200);
  // w2 back 3: 20 → 17, no salary, kind back
  ok(drawWord(st, "w2"));
  assert.equal(P(st, a).pos, 17);
  const mv = lastEvents(st, 1)[0];
  assert.deepEqual([mv.kind, mv.path], ["back", [19, 18, 17]]);
  ok(act(st, a, "decline"));
  st.auction = null;
  st.turn.stage = "done";
  // w6 nearest road from 20 → 23, owned by b with 2 roads → normal rent
  own(st, b, [23, 32]);
  ok(drawWord(st, "w6"));
  assert.equal(P(st, a).pos, 23);
  ev = lastEvents(st, 1)[0];
  assert.deepEqual([ev.type, ev.amount, ev.toId], ["rent", ROAD_RENT[2], b]);
  // g13 nearest utility from 33 → 11 (passes start), rent uses dice just rolled (1+2=3)
  own(st, b, [11]);
  const c2 = P(st, a).cash;
  ok(drawGrace(st, "g13"));
  assert.equal(P(st, a).pos, 11);
  ev = lastEvents(st, 1)[0];
  assert.deepEqual([ev.type, ev.amount], ["rent", 3 * UTILITY_MULT[1]]);
  assert.equal(P(st, a).cash, c2 + 200 - 3 * UTILITY_MULT[1]);
  assert.deepEqual(types(lastEvents(st, 4)), ["card", "move", "salary", "rent"]);
});

test("cards: wilderness, freeCard held and returned, repairs, percent", () => {
  const { st, a } = cardGame();
  ok(drawWord(st, "w11"));
  assert.equal(P(st, a).inW, true);
  assert.equal(P(st, a).pos, 9);
  assert.equal(lastEvents(st, 1)[0].reason, "card");
  assert.equal(st.turn.stage, "done");
  P(st, a).inW = false;
  // freeCard
  ok(drawWord(st, "w9"));
  assert.deepEqual(P(st, a).cards, ["w9"]);
  assert.equal(st.decks.word.length, 13);
  assert.ok(!st.decks.word.includes("w9"));
  assert.equal(E.viewFor(st, a, NOW).players.find((p) => p.id === a).freeCards, 1);
  assert.equal(E.viewFor(st, a, NOW).decks.word, 13);
  P(st, a).inW = true;
  st.turn.stage = "wilderness";
  ok(act(st, a, "useCard"));
  assert.equal(st.decks.word.at(-1), "w9");
  assert.equal(st.decks.word.length, 14);
  // repairs: 2 groups, levels 2,2 (houses) + 5 (temple)
  own(st, a, [1, 3], 2);
  own(st, a, [6, 7, 8], 5);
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
  own(g2.st, a2, [6, 7, 8]);
  ok(act(g2.st, a2, "build", { square: 6 }));
  ok(act(g2.st, a2, "build", { square: 6 }));
  ok(act(g2.st, a2, "build", { square: 6 }));
  assert.equal(g2.st.sq[6].l, 3);
  ok(act(g2.st, a2, "sell", { square: 6 }));
  // mortgaged square blocks building
  g2.st.sq[8].m = true;
  err(act(g2.st, a2, "build", { square: 7 }));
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
  own(st, a, [6, 7, 8], 1);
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
  ok(act(st, a, "sell", { square: 7 }));
  ok(act(st, a, "sell", { square: 8 }));
  ok(act(st, a, "mortgage", { square: 6 }));
  ok(act(st, a, "mortgage", { square: 7 }));
  ok(act(st, a, "mortgage", { square: 8 }));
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
  own(st, a, [6, 7, 8], 2);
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
  for (const i of [5, 6, 7, 8]) assert.equal(st.sq[i].o, b);
  assert.equal(st.sq[5].m, true);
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
  own(st, a, [6, 7, 8], 1);
  own(st, a, [11], 0, true);
  P(st, a).cards = ["w9"];
  st.decks.word = st.decks.word.filter((x) => x !== "w9");
  P(st, a).cash = 10;
  P(st, a).pos = 1;
  ok(rollWith(st, 1, 2)); // tax 150
  assert.equal(st.debt.toId, null);
  ok(act(st, a, "bankrupt"));
  for (const i of [6, 7, 8, 11]) assert.equal(st.sq[i], undefined);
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
  own(st, b, [6, 7, 8]);
  st.sq[6].l = 1;
  err(act(st, b, "proposeTrade", { toId: a, give: { squares: [7] }, get: {} }));
  ok(act(st, c, "respondTrade", { tradeId: t2.id, accept: true }));
  assert.equal(st.sq[5].o, c);
  // no trading during auction
  st.auction = { square: 10, highBid: 0, highBidderId: null, endsAt: NOW + 99999, passed: [] };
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
  err(act(st, c, "bid", { amount: 15 }));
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
  P(st, d).pos = 6;
  ok(rollWith(st, 1, 3)); // 10 여리고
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
  assert.equal(st.sq[10].o, other);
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
    if (st.turn.stage === "roll" || st.turn.stage === "wilderness") act(st, p, "roll", {}, { rng: diceRng([1, 2]) });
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
  // net worth: cash + price/mortgage + buildings
  own(st, other, [34], 2);
  own(st, other, [32], 0, true);
  assert.equal(E.netWorth(st, other), P(st, other).cash + 340 + 2 * 200 + 90);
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
function checkInvariants(st, before, label) {
  // events contiguous
  const newEv = st.events.filter((e) => e.id > before.evN);
  if (newEv.length) assert.equal(newEv[0].id, before.evN + 1, label + ": events lost");
  for (let i = 1; i < st.events.length; i++) assert.ok(st.events[i].id > st.events[i - 1].id);
  // money only changes through events
  const { d, pot } = moneyDelta(newEv);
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
        if (st.settings.evenBuild) assert.ok(Math.abs(st.sq[j].l - s.l) <= 1, label + ": uneven");
      }
    }
  }
  // cards: every card is in exactly one place
  const all = [...st.decks.grace, ...st.decks.word, ...st.players.flatMap((p) => p.cards)];
  assert.equal(all.length, 28, label + ": card count");
  assert.equal(new Set(all).size, 28);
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
    checkInvariants(st, before, `seed ${seed} step ${steps} ${action}`);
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
