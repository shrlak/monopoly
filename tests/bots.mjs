// Bot players and a game driver for the 약속의 땅 engine.
// - chooseFor(view, meId, rng)  → a sensible legal action body for that player, or null
// - nextMove(view, rng, opts)   → {actorId, body, advanceMs?} for "whoever should act next" at the table
// - runGame({players, seed, settings, ...}) drives server/engine.js directly with a seeded rng and fake clock.
// The bots only read the public view (never the raw state), so the same logic also drives the live server
// (tests/live-bots.mjs).
import { SQUARES, GROUPS, TOKENS, RULES } from "../server/board.js";

export const NAMES = ["베드로", "요한", "마리아", "룻", "다윗", "에스더", "바울", "한나"];
export const TOKEN_KEYS = Object.keys(TOKENS);

// ---------- seeded randomness ----------
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
const chance = (rng, p) => rng() < p;

// ---------- board helpers ----------
export const GROUP_SQUARES = {};
SQUARES.forEach((s, i) => {
  if (s.type === "property") (GROUP_SQUARES[s.group] ||= []).push(i);
});
export const BUYABLE = new Set(["property", "road", "utility"]);
export const isBuyable = (i) => BUYABLE.has(SQUARES[i]?.type);

const sqv = (view, i) => view.squares?.[i] ?? view.squares?.[String(i)] ?? null;
const ownerOf = (view, i) => sqv(view, i)?.ownerId ?? null;
const levelOf = (view, i) => sqv(view, i)?.level ?? 0;
const mortgagedOf = (view, i) => !!sqv(view, i)?.mortgaged;
export const ownedBy = (view, pid) =>
  Object.keys(view.squares || {}).map(Number).filter((i) => ownerOf(view, i) === pid);
const groupHasBuildings = (view, g) => GROUP_SQUARES[g].some((i) => levelOf(view, i) > 0);
const groupOf = (i) => SQUARES[i].group;
const ownsGroup = (view, pid, g) => GROUP_SQUARES[g].every((i) => ownerOf(view, i) === pid);
const tradeable = (view, i) => SQUARES[i].type !== "property" || !groupHasBuildings(view, groupOf(i));

// Squares where `pid` can legally build right now (ignoring cash), under even building.
export function buildable(view, pid) {
  const out = [];
  for (const g of Object.keys(GROUP_SQUARES)) {
    if (!ownsGroup(view, pid, g)) continue;
    const sqs = GROUP_SQUARES[g];
    if (sqs.some((i) => mortgagedOf(view, i))) continue;
    const min = Math.min(...sqs.map((i) => levelOf(view, i)));
    for (const i of sqs) {
      const lv = levelOf(view, i);
      if (lv >= RULES.maxLevel) continue;
      if (view.settings?.evenBuild !== false && lv + 1 > min + 1) continue;
      out.push(i);
    }
  }
  return out;
}
// Squares where `pid` can sell one level (even selling).
export function sellable(view, pid) {
  const out = [];
  for (const g of Object.keys(GROUP_SQUARES)) {
    const sqs = GROUP_SQUARES[g];
    if (!sqs.some((i) => ownerOf(view, i) === pid && levelOf(view, i) > 0)) continue;
    const max = Math.max(...sqs.map((i) => levelOf(view, i)));
    for (const i of sqs) {
      if (ownerOf(view, i) !== pid) continue;
      const lv = levelOf(view, i);
      if (lv <= 0) continue;
      if (view.settings?.evenBuild !== false && lv - 1 < max - 1) continue;
      out.push(i);
    }
  }
  return out;
}
export function mortgageable(view, pid) {
  return ownedBy(view, pid).filter((i) => {
    if (mortgagedOf(view, i) || levelOf(view, i) > 0) return false;
    if (SQUARES[i].type === "property" && groupHasBuildings(view, groupOf(i))) return false;
    return true;
  });
}
// ceil(mortgage × 1.1) in exact integer maths (90 * 1.1 is 99.00000000000001 in floating point)
export const unmortgageCost = (i) => Math.ceil((SQUARES[i].mortgage * Math.round(RULES.unmortgageRate * 100)) / 100);

// ---------- one player's choice ----------
// Returns a body ({action, ...params}) or null when this player has nothing sensible to do now.
export function chooseFor(view, meId, rng, opts = {}) {
  if (!view || view.phase !== "playing") return null;
  const me = view.players.find((p) => p.id === meId);
  if (!me || me.bankrupt) return null;
  const buffer = opts.buffer ?? 120 + Math.floor(rng() * 120);

  // in debt: raise money, then pay or give up
  if (view.debt && view.debt.playerId === meId) {
    if (me.cash >= view.debt.amount) return { action: "payDebt" };
    const s = sellable(view, meId);
    if (s.length) return { action: "sell", square: pick(rng, s) };
    const m = mortgageable(view, meId);
    if (m.length) return { action: "mortgage", square: pick(rng, m) };
    return { action: "bankrupt" };
  }
  if (view.debt) return null; // someone else's debt: the table waits

  // auction
  if (view.auction) {
    const a = view.auction;
    if (a.passed?.includes(meId) || a.highBidderId === meId) return null;
    const sq = SQUARES[a.square];
    const want = sq.price * (0.5 + rng() * 0.9);
    const next = (a.highBid || 0) + 10 + 10 * Math.floor(rng() * 4);
    if (next <= me.cash - 40 && next <= want) return { action: "bid", amount: next };
    return { action: "passBid" };
  }

  const turn = view.turn;
  if (!turn || turn.playerId !== meId) return null;

  const builds = () => {
    const b = buildable(view, meId).filter((i) => me.cash - GROUPS[groupOf(i)].build >= buffer);
    return b.length ? { action: "build", square: pick(rng, b) } : null;
  };
  const unmortgages = () => {
    const u = ownedBy(view, meId).filter((i) => mortgagedOf(view, i) && me.cash - unmortgageCost(i) >= buffer * 2);
    return u.length ? { action: "unmortgage", square: pick(rng, u) } : null;
  };

  switch (turn.stage) {
    case "roll": {
      if (chance(rng, 0.7)) { const b = builds(); if (b) return b; }
      if (chance(rng, 0.3)) { const u = unmortgages(); if (u) return u; }
      return { action: "roll" };
    }
    case "wilderness": {
      if (me.freeCards > 0 && chance(rng, 0.6)) return { action: "useCard" };
      if (me.cash >= RULES.wildernessFine + buffer && chance(rng, 0.35)) return { action: "payFine" };
      return { action: "roll" };
    }
    case "buy": {
      const pb = view.pendingBuy;
      const price = pb?.price ?? SQUARES[pb?.square ?? me.pos]?.price ?? 0;
      if (me.cash - price >= buffer * 0.6 && chance(rng, 0.88)) return { action: "buy" };
      return { action: "decline" };
    }
    case "done": {
      if (chance(rng, 0.8)) { const b = builds(); if (b) return b; }
      if (chance(rng, 0.3)) { const u = unmortgages(); if (u) return u; }
      return { action: "endTurn" };
    }
    default:
      return null;
  }
}

// A trade a player would like to make: buy a square that helps complete a group.
export function proposeFor(view, meId, rng) {
  const me = view.players.find((p) => p.id === meId);
  if (!me || me.bankrupt) return null;
  const mine = view.trades.filter((t) => t.fromId === meId);
  if (mine.length >= 3) return { action: "cancelTrade", tradeId: mine[0].id };
  const others = view.players.filter((p) => !p.bankrupt && p.id !== meId);
  if (!others.length) return null;
  // wanted: a square of someone else in a group I already have a foot in
  const wanted = [];
  for (const o of others) {
    for (const i of ownedBy(view, o.id)) {
      if (!tradeable(view, i)) continue;
      const s = SQUARES[i];
      const mineInGroup = s.type === "property" ? GROUP_SQUARES[s.group].some((j) => ownerOf(view, j) === meId) : ownedBy(view, meId).some((j) => SQUARES[j].type === s.type);
      if (mineInGroup || chance(rng, 0.05)) wanted.push({ o, i });
    }
  }
  if (wanted.length && chance(rng, 0.8)) {
    const { o, i } = pick(rng, wanted);
    const money = Math.min(me.cash, Math.round((SQUARES[i].price * (1.1 + rng() * 0.8)) / 10) * 10);
    const give = { squares: [], money, cards: 0 };
    // sometimes throw in a square of my own or a 구원의 손길 card
    const spare = ownedBy(view, meId).filter((j) => tradeable(view, j));
    if (spare.length && chance(rng, 0.2)) give.squares.push(pick(rng, spare));
    if (me.freeCards > 0 && chance(rng, 0.3)) give.cards = 1;
    return { action: "proposeTrade", toId: o.id, give, get: { squares: [i], money: 0, cards: 0 } };
  }
  // cash-for-card or plain random swap
  const o = pick(rng, others);
  if (o.freeCards > 0 && me.cash > 100) return { action: "proposeTrade", toId: o.id, give: { squares: [], money: 60, cards: 0 }, get: { squares: [], money: 0, cards: 1 } };
  return null;
}

export function respondFor(view, trade, rng) {
  const me = view.players.find((p) => p.id === trade.toId);
  if (!me) return { action: "respondTrade", tradeId: trade.id, accept: false };
  const val = (side) =>
    (side.money || 0) + (side.cards || 0) * 50 + (side.squares || []).reduce((s, i) => s + (SQUARES[i]?.price ?? 0), 0);
  // would I lose a full group?
  const breaksGroup = (trade.get.squares || []).some((i) => SQUARES[i]?.type === "property" && ownsGroup(view, me.id, groupOf(i)));
  const fair = val(trade.give) >= val(trade.get) * 1.15;
  const accept = !breaksGroup && (fair ? chance(rng, 0.75) : chance(rng, 0.1));
  return { action: "respondTrade", tradeId: trade.id, accept };
}

// ---------- table-level: who acts next ----------
// opts: {chaos: 0..1 (rate of side actions), skipRate, fuzzRate}
export function nextMove(view, rng, opts = {}) {
  if (!view || view.phase !== "playing") return null;
  const live = view.players.filter((p) => !p.bankrupt);
  const chaos = opts.chaos ?? 1;

  if (view.debt) {
    const body = chooseFor(view, view.debt.playerId, rng);
    return body ? { actorId: view.debt.playerId, body } : null;
  }
  if (view.auction) {
    const a = view.auction;
    if (opts.allowTimeouts !== false && chance(rng, 0.04 * chaos)) {
      // let the 12 s auction clock run out; any call (here a state poll) closes it
      return { actorId: pick(rng, live).id, body: { action: "state" }, advanceMs: 13000 };
    }
    const cands = live.filter((p) => !a.passed?.includes(p.id) && p.id !== a.highBidderId);
    if (!cands.length) return { actorId: pick(rng, live).id, body: { action: "state" }, advanceMs: 13000 };
    const p = pick(rng, cands);
    return { actorId: p.id, body: chooseFor(view, p.id, rng) || { action: "passBid" } };
  }
  // open trades get answered fairly quickly
  if (view.trades?.length && chance(rng, 0.5)) {
    const t = pick(rng, view.trades);
    if (chance(rng, 0.1)) return { actorId: t.fromId, body: { action: "cancelTrade", tradeId: t.id } };
    return { actorId: t.toId, body: respondFor(view, t, rng) };
  }
  if (chance(rng, 0.03 * chaos)) {
    const p = pick(rng, live);
    const body = proposeFor(view, p.id, rng);
    if (body) return { actorId: p.id, body };
  }
  if (chance(rng, 0.01 * chaos)) {
    const p = pick(rng, live);
    return { actorId: p.id, body: { action: "emote", emoji: pick(rng, ["🙏", "🙌", "😂", "😱", "👏", "🔥", "❤️", "😭"]) } };
  }
  const cur = view.turn?.playerId;
  const body = cur ? chooseFor(view, cur, rng) : null;
  if (body) return { actorId: cur, body };
  return null;
}

// ---------- fuzz: random, mostly illegal, actions ----------
const FUZZ_ACTIONS = ["roll", "buy", "decline", "bid", "passBid", "payFine", "useCard", "build", "sell", "mortgage", "unmortgage",
  "payDebt", "bankrupt", "proposeTrade", "respondTrade", "cancelTrade", "endTurn", "skipTurn", "claimHost", "emote",
  "ready", "pickToken", "settings", "start", "nope", "", "restart"];
export function fuzzBody(view, rng) {
  const action = pick(rng, FUZZ_ACTIONS);
  const ids = view.players.map((p) => p.id);
  const junk = [undefined, null, -1, 36, 9999, "3", "x", 1.5, {}, [], NaN];
  const sqArg = chance(rng, 0.6) ? Math.floor(rng() * 36) : pick(rng, junk);
  const body = { action };
  if (["build", "sell", "mortgage", "unmortgage"].includes(action)) body.square = sqArg;
  if (action === "bid") body.amount = chance(rng, 0.5) ? Math.floor(rng() * 4000) - 500 : pick(rng, junk);
  if (action === "emote") body.emoji = chance(rng, 0.5) ? "🙏" : pick(rng, ["💩", "<b>", 3, null]);
  if (action === "proposeTrade") {
    body.toId = chance(rng, 0.7) ? pick(rng, ids) : "ghost";
    body.give = chance(rng, 0.8) ? { squares: [Math.floor(rng() * 40) - 2], money: Math.floor(rng() * 5000) - 1000, cards: Math.floor(rng() * 3) - 1 } : pick(rng, junk);
    body.get = chance(rng, 0.8) ? { squares: [Math.floor(rng() * 40) - 2, "a"], money: pick(rng, [0, 10, -5, 1e9, "x"]), cards: 0 } : pick(rng, junk);
  }
  if (action === "respondTrade" || action === "cancelTrade") {
    body.tradeId = chance(rng, 0.5) && view.trades?.length ? pick(rng, view.trades).id : pick(rng, ["t999", null, 5]);
    body.accept = chance(rng, 0.5);
  }
  if (action === "settings") body.settings = { startMoney: pick(rng, [50, 1600, 99999, "x"]), roundLimit: pick(rng, [3, 10, -1]) };
  if (action === "pickToken") body.tokenKey = pick(rng, [...TOKEN_KEYS, "dragon"]);
  return { actorId: pick(rng, ids), body };
}

// ---------- driver ----------
// Drives the engine directly. hooks.onStep({step, body, actorId, res, before, after, now}) runs after every action.
export async function loadEngine() {
  return await import("../server/engine.js");
}

export function setupGame(E, { players = 4, seed = 1, settings = {}, startNow } = {}) {
  const rng = mulberry32(seed * 2654435761 + 7);
  let now = startNow ?? 1_780_000_000_000 + (seed % 100000) * 1000;
  const code = "TST" + String(seed % 100).padStart(2, "0");
  const c = E.createState(code, NAMES[0], { now, tokenKey: TOKEN_KEYS[0] });
  if (c.error) throw new Error("createState: " + c.error);
  const state = c.state;
  const seats = [c.player];
  for (let k = 1; k < players; k++) {
    now += 500;
    const j = E.joinPlayer(state, NAMES[k], null, { now, tokenKey: TOKEN_KEYS[k] });
    if (j.error) throw new Error("joinPlayer: " + j.error);
    seats.push(j.player);
  }
  const host = seats[0];
  const act = (pl, body) => {
    now += 300;
    const r = E.applyAction(state, { ...body, playerId: pl.id, token: pl.token }, { now, rng });
    if (r && r.error) throw new Error(`${body.action}: ${r.error}`);
    return r;
  };
  if (Object.keys(settings).length) act(host, { action: "settings", settings });
  for (const p of seats.slice(1)) act(p, { action: "ready", ready: true });
  act(host, { action: "start" });
  return { state, seats, host, rng, get now() { return now; }, set now(v) { now = v; } };
}

export function runGameWith(E, { players = 4, seed = 1, settings = {}, maxSteps = 20000, fuzzRate = 0.02, chaos = 1, skipRate = 0.002, rareRate = 0.0004, onStep } = {}) {
  const g = setupGame(E, { players, seed, settings });
  const { state, seats, rng } = g;
  const byId = Object.fromEntries(seats.map((p) => [p.id, p]));
  const observer = seats[0].id;
  const stats = { steps: 0, errors: 0, errorsByAction: {}, actions: {}, fuzz: 0, timeouts: 0, skips: 0, rare: 0 };
  let before = E.viewFor(state, observer, g.now);
  let step = 0;
  for (; step < maxSteps && before.phase === "playing"; step++) {
    let mv;
    let isFuzz = false;
    if (chance(rng, fuzzRate)) { mv = fuzzBody(before, rng); isFuzz = true; stats.fuzz++; }
    else if (chance(rng, skipRate) && before.turn) {
      // everyone went quiet for a minute: another player may skip the absent player's turn
      const others = before.players.filter((p) => !p.bankrupt && p.id !== before.turn.playerId);
      mv = { actorId: (others.length ? pick(rng, others) : before.players[0]).id, body: { action: "skipTurn" }, advanceMs: 61000 };
      stats.skips++;
    } else if (chance(rng, rareRate)) {
      // rare room-management events: host kicks someone mid-game, host ends the game, someone claims host
      stats.rare++;
      const hostId = before.hostId;
      const others = before.players.filter((p) => !p.bankrupt && p.id !== hostId);
      const r = rng();
      if (r < 0.45 && others.length) mv = { actorId: hostId, body: { action: "kick", targetId: pick(rng, others).id } };
      else if (r < 0.6) mv = { actorId: hostId, body: { action: "endGame" } };
      else mv = { actorId: pick(rng, before.players).id, body: { action: "claimHost" }, advanceMs: 61000 };
    } else mv = nextMove(before, rng, { chaos });
    if (!mv) {
      // nobody has an obvious move: poke the clock (lets auctions expire) via a state poll
      mv = { actorId: before.turn?.playerId || observer, body: { action: "state" }, advanceMs: 13000 };
    }
    if (mv.advanceMs >= 13000) stats.timeouts++;
    g.now += mv.advanceMs ?? 1000 + Math.floor(rng() * 2000);
    const pl = byId[mv.actorId];
    const body = { ...mv.body, playerId: mv.actorId, token: pl?.token };
    const res = E.applyAction(state, body, { now: g.now, rng }) || {};
    stats.actions[body.action] = (stats.actions[body.action] || 0) + 1;
    if (res.error) {
      stats.errors++;
      const k = (isFuzz ? "fuzz:" : "") + body.action;
      stats.errorsByAction[k] = (stats.errorsByAction[k] || 0) + 1;
    }
    const after = E.viewFor(state, observer, g.now);
    if (onStep) onStep({ step, body, actorId: mv.actorId, isFuzz, res, before, after, now: g.now, state, settings });
    before = after;
  }
  stats.steps = step;
  return { view: before, state, stats, ended: before.phase === "ended", seats, now: g.now };
}

export async function runGame(opts = {}) {
  const E = await loadEngine();
  return runGameWith(E, opts);
}
