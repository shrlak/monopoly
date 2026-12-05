// Bot players and a game driver for the 약속의 땅 engine (v2: 40 squares, classic + endless modes).
// - chooseFor(view, meId, rng)  → a sensible legal action body for that player, or null
// - nextMove(view, rng, opts)   → {actorId, body, advanceMs?} for "whoever should act next" at the table
// - runGameWith(E, opts)        drives server/engine.js directly with a seeded rng and a fake clock, with
//                               optional chaos: fuzz, pause/resume, JSON round trips, PIN rejoin, server bots
//                               (addBot) and auto-play (setAuto), clock jumps of days, host changes.
// The bots only read the public view (never the raw state), so the same logic also drives the live server
// (tests/live-bots.mjs).
import { SQUARES, GROUPS, TOKENS, RULES, WILDERNESS } from "../server/board.js";

export const N = SQUARES.length;
export const NAMES = ["베드로", "요한", "마리아", "룻", "다윗", "에스더", "바울", "한나"];
export const TOKEN_KEYS = Object.keys(TOKENS);
export const DAY = 24 * 3600 * 1000;
export const EMOJIS = ["🙏", "🙌", "😂", "😱", "👏", "🔥", "❤️", "😭"];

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
export const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
export const chance = (rng, p) => rng() < p;

// ---------- board helpers ----------
export const GROUP_SQUARES = {};
SQUARES.forEach((s, i) => {
  if (s.type === "property") (GROUP_SQUARES[s.group] ||= []).push(i);
});
export const BUYABLE = new Set(["property", "road", "utility"]);
export const isBuyable = (i) => BUYABLE.has(SQUARES[i]?.type);
export { WILDERNESS };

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
export const isAuto = (view, id) => { const p = view.players.find((x) => x.id === id); return !!(p && (p.isBot || p.auto)); };
export const isEndless = (view) => view?.settings?.mode === "endless";

// exact integer maths: ceil(m × 1.1) and ceil(m × 0.1)
export const unmortgageCost = (i) => Math.ceil((SQUARES[i].mortgage * Math.round(RULES.unmortgageRate * 100)) / 100);
export const mortgageFeeOf = (i) => Math.ceil((SQUARES[i].mortgage * Math.round((RULES.mortgageTransferRate ?? 0.1) * 100)) / 100);
export const halfBuild = (i) => Math.floor(GROUPS[SQUARES[i].group].build * RULES.sellRate);

// What a player could raise by selling every building and mortgaging every unmortgaged square
// (the endless-mode 은혜의 탕감 test: forgive is allowed only if cash + this < amount).
export function raisable(view, pid) {
  let r = 0;
  for (const i of ownedBy(view, pid)) {
    const lv = levelOf(view, i);
    if (lv > 0) r += lv * halfBuild(i);
    if (!mortgagedOf(view, i)) r += SQUARES[i].mortgage;
  }
  return r;
}

// Squares where `pid` can legally build right now (ignoring cash), under even building and the building stock.
export function buildable(view, pid) {
  const out = [];
  const sup = view.supply;
  for (const g of Object.keys(GROUP_SQUARES)) {
    if (!ownsGroup(view, pid, g)) continue;
    const sqs = GROUP_SQUARES[g];
    if (sqs.some((i) => mortgagedOf(view, i))) continue;
    const min = Math.min(...sqs.map((i) => levelOf(view, i)));
    for (const i of sqs) {
      const lv = levelOf(view, i);
      if (lv >= RULES.maxLevel) continue;
      if (view.settings?.evenBuild !== false && lv + 1 > min + 1) continue;
      if (sup && lv + 1 <= 4 && !(sup.house > 0)) continue;
      if (sup && lv + 1 === 5 && !(sup.hotel > 0)) continue;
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
export const myFees = (view, pid) => (view.mortgageFees || []).filter((f) => f.playerId === pid);

// ---------- one player's choice ----------
// Returns a body ({action, ...params}) or null when this player has nothing sensible to do now.
export function chooseFor(view, meId, rng, opts = {}) {
  if (!view || view.phase !== "playing" || view.paused) return null;
  const me = view.players.find((p) => p.id === meId);
  if (!me || me.bankrupt) return null;
  const endless = isEndless(view);
  const buffer = opts.buffer ?? 120 + Math.floor(rng() * 120);

  // in debt: raise money, then pay, give up (classic) or ask for 은혜의 탕감 (endless)
  if (view.debt && view.debt.playerId === meId) {
    const amount = view.debt.amount;
    if (me.cash >= amount) return { action: "payDebt" };
    if (endless) {
      // sometimes ask for grace straight away: the engine must accept exactly when cash + raisable < amount
      if (chance(rng, 0.2)) return { action: "forgive", _probe: true }; // refused while the debt can still be raised
      if (chance(rng, 0.02)) return { action: "bankrupt", _probe: true }; // must be refused in endless
    }
    const s = sellable(view, meId);
    if (s.length) return { action: "sell", square: pick(rng, s) };
    const m = mortgageable(view, meId);
    if (m.length) return { action: "mortgage", square: pick(rng, m) };
    return { action: endless ? "forgive" : "bankrupt" };
  }

  // pending mortgage-fee choices (receiving a mortgaged square): answer before anything else
  const fees = myFees(view, meId);
  if (fees.length) {
    const f = fees[0];
    const lift = me.cash - (f.liftCost ?? unmortgageCost(f.square)) >= buffer && chance(rng, 0.6);
    return { action: "mortgageFee", square: f.square, lift };
  }

  if (view.debt) return null; // someone else's debt: the table waits

  // auction (everyone live may bid, including the player who declined)
  if (view.auction) {
    const a = view.auction;
    if (a.passed?.includes(meId) || a.highBidderId === meId) return null;
    const sq = SQUARES[a.square];
    const want = sq.price * (0.4 + rng() * 1.0);
    const step = pick(rng, [1, 10, 10, 50, 100]);
    const next = Math.max(10, (a.highBid || 0) + step);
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

// A trade a player would like to make: buy a square that helps complete a group (mortgaged squares too).
export function proposeFor(view, meId, rng) {
  const me = view.players.find((p) => p.id === meId);
  if (!me || me.bankrupt) return null;
  if (myFees(view, meId).length) return null;
  const mine = view.trades.filter((t) => t.fromId === meId);
  if (mine.length >= 3) return { action: "cancelTrade", tradeId: mine[0].id };
  const others = view.players.filter((p) => !p.bankrupt && p.id !== meId);
  if (!others.length) return null;
  const wanted = [];
  for (const o of others) {
    for (const i of ownedBy(view, o.id)) {
      if (!tradeable(view, i)) continue;
      const s = SQUARES[i];
      const mineInGroup = s.type === "property" ? GROUP_SQUARES[s.group].some((j) => ownerOf(view, j) === meId) : ownedBy(view, meId).some((j) => SQUARES[j].type === s.type);
      if (mineInGroup || chance(rng, 0.05) || (mortgagedOf(view, i) && chance(rng, 0.2))) wanted.push({ o, i });
    }
  }
  if (wanted.length && chance(rng, 0.8)) {
    const { o, i } = pick(rng, wanted);
    const money = Math.min(Math.max(0, me.cash), Math.round((SQUARES[i].price * (1.1 + rng() * 0.8)) / 10) * 10);
    const give = { squares: [], money, cards: 0 };
    const spare = ownedBy(view, meId).filter((j) => tradeable(view, j));
    if (spare.length && chance(rng, 0.2)) give.squares.push(pick(rng, spare));
    if (me.freeCards > 0 && chance(rng, 0.3)) give.cards = 1;
    return { action: "proposeTrade", toId: o.id, give, get: { squares: [i], money: 0, cards: 0 } };
  }
  const o = pick(rng, others);
  if (o.freeCards > 0 && me.cash > 100) return { action: "proposeTrade", toId: o.id, give: { squares: [], money: 60, cards: 0 }, get: { squares: [], money: 0, cards: 1 } };
  return null;
}

export function respondFor(view, trade, rng) {
  const me = view.players.find((p) => p.id === trade.toId);
  if (!me) return { action: "respondTrade", tradeId: trade.id, accept: false };
  const val = (side) =>
    (side.money || 0) + (side.cards || 0) * 50 + (side.squares || []).reduce((s, i) => s + (SQUARES[i]?.price ?? 0), 0);
  const breaksGroup = (trade.get.squares || []).some((i) => SQUARES[i]?.type === "property" && ownsGroup(view, me.id, groupOf(i)));
  const fair = val(trade.give) >= val(trade.get) * 1.15;
  const accept = !breaksGroup && (fair ? chance(rng, 0.75) : chance(rng, 0.1));
  return { action: "respondTrade", tradeId: trade.id, accept };
}

// ---------- table-level: who acts next ----------
// Server bots (isBot) and auto-play players are played by the engine itself: when one of them must act, we
// return a `state` poll (from `pollerId`) with the clock moved ≥ 900 ms so the engine takes one bot step.
// opts: {chaos, allowTimeouts, pollerId}
export function nextMove(view, rng, opts = {}) {
  if (!view || view.phase !== "playing" || view.paused) return null;
  const live = view.players.filter((p) => !p.bankrupt);
  const chaos = opts.chaos ?? 1;
  const poller = opts.pollerId || view.hostId || live[0]?.id;
  const poll = () => ({ actorId: poller, body: { action: "state" }, advanceMs: 1000, botPoll: true });
  const asPlayer = (id, body) => (isAuto(view, id) ? poll() : body ? { actorId: id, body } : null);

  if (view.debt) return asPlayer(view.debt.playerId, chooseFor(view, view.debt.playerId, rng));
  // pending mortgage fees (the owner of a fee can't roll/build/trade until answered)
  const feeOwner = (view.mortgageFees || []).map((f) => f.playerId).find((id) => live.some((p) => p.id === id));
  if (feeOwner && (feeOwner === view.turn?.playerId || chance(rng, 0.5))) return asPlayer(feeOwner, chooseFor(view, feeOwner, rng));
  if (view.auction) {
    const a = view.auction;
    if (opts.allowTimeouts !== false && chance(rng, 0.04 * chaos)) {
      // let the auction clock run out; any call (here a state poll) closes it
      return { actorId: pick(rng, live).id, body: { action: "state" }, advanceMs: 16000 };
    }
    const cands = live.filter((p) => !a.passed?.includes(p.id) && p.id !== a.highBidderId);
    if (!cands.length) return { actorId: pick(rng, live).id, body: { action: "state" }, advanceMs: 16000 };
    const p = pick(rng, cands);
    if (isAuto(view, p.id)) return poll();
    return { actorId: p.id, body: chooseFor(view, p.id, rng) || { action: "passBid" } };
  }
  // open trades get answered fairly quickly (trades aimed at bots are answered by the engine)
  if (view.trades?.length && chance(rng, 0.5)) {
    const t = pick(rng, view.trades);
    if (!isAuto(view, t.fromId) && chance(rng, 0.1)) return { actorId: t.fromId, body: { action: "cancelTrade", tradeId: t.id } };
    if (!isAuto(view, t.toId)) return { actorId: t.toId, body: respondFor(view, t, rng) };
  }
  if (chance(rng, 0.03 * chaos)) {
    const humans = live.filter((p) => !isAuto(view, p.id));
    if (humans.length) {
      const p = pick(rng, humans);
      const body = proposeFor(view, p.id, rng);
      if (body) return { actorId: p.id, body };
    }
  }
  if (chance(rng, 0.01 * chaos)) {
    const p = pick(rng, live);
    return { actorId: p.id, body: { action: "emote", emoji: pick(rng, EMOJIS) } };
  }
  const cur = view.turn?.playerId;
  if (!cur) return null;
  if (isAuto(view, cur)) return poll();
  const body = chooseFor(view, cur, rng);
  if (body) return { actorId: cur, body };
  return null;
}

// ---------- fuzz: random, mostly illegal, actions ----------
const FUZZ_ACTIONS = ["roll", "buy", "decline", "bid", "passBid", "payFine", "useCard", "build", "sell", "mortgage", "unmortgage",
  "payDebt", "bankrupt", "forgive", "mortgageFee", "proposeTrade", "respondTrade", "cancelTrade", "endTurn", "skipTurn", "claimHost",
  "emote", "ready", "pickToken", "settings", "start", "nope", "", "restart", "resume", "addBot", "setAuto", "kick"];
export function fuzzBody(view, rng) {
  const action = pick(rng, FUZZ_ACTIONS);
  const ids = view.players.map((p) => p.id);
  const junk = [undefined, null, -1, N, 9999, "3", "x", 1.5, {}, [], NaN];
  const sqArg = chance(rng, 0.6) ? Math.floor(rng() * N) : pick(rng, junk);
  const body = { action };
  if (["build", "sell", "mortgage", "unmortgage", "mortgageFee"].includes(action)) body.square = sqArg;
  if (action === "mortgageFee") body.lift = pick(rng, [true, false, "yes", null]);
  if (action === "bid") body.amount = chance(rng, 0.5) ? Math.floor(rng() * 4000) - 500 : pick(rng, junk);
  if (action === "emote") body.emoji = chance(rng, 0.5) ? "🙏" : pick(rng, ["💩", "<b>", 3, null]);
  if (action === "setAuto") { body.on = pick(rng, [true, false, "x"]); body.targetId = pick(rng, ["ghost", undefined, 7]); }
  if (action === "kick") body.targetId = pick(rng, ["ghost", null, 5]); // never a real kick from fuzz
  if (action === "proposeTrade") {
    body.toId = chance(rng, 0.7) ? pick(rng, ids) : "ghost";
    body.give = chance(rng, 0.8) ? { squares: [Math.floor(rng() * (N + 4)) - 2], money: Math.floor(rng() * 5000) - 1000, cards: Math.floor(rng() * 3) - 1 } : pick(rng, junk);
    body.get = chance(rng, 0.8) ? { squares: [Math.floor(rng() * (N + 4)) - 2, "a"], money: pick(rng, [0, 10, -5, 1e9, "x"]), cards: 0 } : pick(rng, junk);
  }
  if (action === "respondTrade" || action === "cancelTrade") {
    body.tradeId = chance(rng, 0.5) && view.trades?.length ? pick(rng, view.trades).id : pick(rng, ["t999", null, 5]);
    body.accept = chance(rng, 0.5);
  }
  if (action === "settings") body.settings = { startMoney: pick(rng, [50, 1600, 99999, "x"]), roundLimit: pick(rng, [3, 10, -1]), mode: pick(rng, ["classic", "endless", "x"]) };
  if (action === "pickToken") body.tokenKey = pick(rng, [...TOKEN_KEYS, "dragon"]);
  return { actorId: pick(rng, ids), body };
}

// Game actions refused while paused (contract: only state, resume, emote, claimHost, setAuto, rejoin are allowed)
export const PAUSE_ALLOWED = new Set(["state", "resume", "emote", "claimHost", "setAuto", "join", "pause"]);
export const GAME_ACTIONS = ["roll", "buy", "decline", "bid", "passBid", "payFine", "useCard", "build", "sell", "mortgage", "unmortgage",
  "payDebt", "bankrupt", "forgive", "mortgageFee", "proposeTrade", "respondTrade", "cancelTrade", "endTurn", "skipTurn"];

// ---------- driver ----------
export async function loadEngine() {
  return await import("../server/engine.js");
}

// Lobby → game. `bots` seats are server bots (host `addBot`); the rest are human seats driven by this file.
export function setupGame(E, { players = 4, seed = 1, settings = {}, startNow, bots = 0 } = {}) {
  const rng = mulberry32(seed * 2654435761 + 7);
  let now = startNow ?? 1_780_000_000_000 + (seed % 100000) * 1000;
  const code = "TST" + String(seed % 100).padStart(2, "0");
  const c = E.createState(code, NAMES[0], { now, tokenKey: TOKEN_KEYS[0] });
  if (c.error) throw new Error("createState: " + c.error);
  const state = c.state;
  const seats = [c.player];
  const humans = Math.max(1, players - bots);
  for (let k = 1; k < humans; k++) {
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
  for (let k = humans; k < players; k++) act(host, { action: "addBot" });
  for (const p of seats.slice(1)) act(p, { action: "ready", ready: true });
  act(host, { action: "start" });
  return { state, seats, host, rng, code, get now() { return now; }, set now(v) { now = v; } };
}

// Find every number in a plain object tree that is not finite (NaN/Infinity can't survive jsonb).
export function badNumbers(obj, path = "", out = []) {
  if (out.length > 5) return out;
  if (typeof obj === "number") { if (!Number.isFinite(obj)) out.push(path + "=" + obj); return out; }
  if (obj && typeof obj === "object") for (const [k, v] of Object.entries(obj)) badNumbers(v, path + "." + k, out);
  return out;
}

// runGameWith(E, opts) — one full game.
//  players 2..8, bots (server bots among them), seed, settings (incl. mode), maxSteps, maxRounds (host ends after),
//  fuzzRate, chaos, skipRate, rareRate, roundTripRate, pauseRate, rejoinRate, autoRate,
//  days: {every:[minRounds,maxRounds]} → multi-day sessions (pause, JSON save, 1–3 day jump, rejoins, auto-play,
//  claimHost, resume), onStep(c) after every engine call, onRound(view) when a new round starts.
export function runGameWith(E, o = {}) {
  const {
    players = 4, seed = 1, settings = {}, maxSteps = 20000, maxRounds = 0, fuzzRate = 0.02, chaos = 1,
    skipRate = 0.002, rareRate = 0.0004, roundTripRate = 0, pauseRate = 0, rejoinRate = 0, autoRate = 0,
    bots = 0, days = null, onStep, onRound, onRoundTrip,
  } = o;
  const g = setupGame(E, { players, seed, settings, bots });
  let state = g.state;
  const { rng } = g;
  const endless = settings.mode === "endless";
  const byId = Object.fromEntries(state.players.map((p) => [p.id, { id: p.id, token: p.token, name: p.name }]));
  const humanIds = g.seats.map((p) => p.id);
  const stats = {
    steps: 0, errors: 0, errorsByAction: {}, actions: {}, fuzz: 0, timeouts: 0, skips: 0, rare: 0, roundTrips: 0,
    pauses: 0, pausedRefusals: 0, rejoins: 0, wrongPins: 0, autoOn: 0, botPolls: 0, dayJumps: 0, claims: 0, botErrors: 0,
  };
  const observer = () => state.hostId || humanIds[0];
  let before = E.viewFor(state, observer(), g.now);
  let step = 0;
  let lastRound = before.turn?.round ?? 0;
  let nextDayRound = days ? lastRound + days.every[0] + Math.floor(rng() * (days.every[1] - days.every[0] + 1)) : Infinity;
  const away = new Set(); // humans "away" (their seat on auto-play) during a multi-day session

  const call = (actorId, body, advanceMs, meta = {}) => {
    g.now += advanceMs ?? 1000 + Math.floor(rng() * 2000);
    const pl = byId[actorId];
    const { _probe, ...rest } = body;
    const full = { ...rest, playerId: actorId, token: pl?.token };
    const botAtBefore = state.botAt;
    const res = E.applyAction(state, full, { now: g.now, rng }) || {};
    stats.actions[full.action] = (stats.actions[full.action] || 0) + 1;
    const botActed = state.botAt !== botAtBefore;
    if (res.error) {
      stats.errors++;
      // stale: a server bot moved inside this same call before our action, so the driver's view was out of date
      const k = (meta.fuzz ? "fuzz:" : meta.expectError ? "expected:" : _probe ? "probe:" : botActed ? "stale:" : "") + full.action;
      stats.errorsByAction[k] = (stats.errorsByAction[k] || 0) + 1;
      if (!meta.fuzz && !meta.expectError && !_probe && !botActed) stats.botErrors++;
    }
    const after = E.viewFor(state, observer(), g.now);
    if (onStep) onStep({ step, body: full, actorId, isFuzz: !!meta.fuzz, kind: meta.kind || "move", res, before, after, now: g.now, state, settings, botActed, expectError: !!meta.expectError });
    before = after;
    step++;
    if (onRound && after.turn && after.turn.round !== lastRound) { lastRound = after.turn.round; onRound(after, state); }
    return res;
  };

  // join with PIN from a "new device": wrong pin first (sometimes), then the right one
  const rejoin = (pid, wrongFirst) => {
    const p = state.players.find((x) => x.id === pid);
    if (!p || p.isBot) return;
    const pin = E.viewFor(state, pid, g.now).myPin;
    const tryJoin = (pinTry, expectError) => {
      g.now += 2000;
      const vb = state.v;
      const r = E.joinPlayer(state, p.name, null, { now: g.now, pin: pinTry, tokenKey: p.tokenKey }) || {};
      if (!r.error && r.changed && state.v === vb) state.v = vb + 1; // the handler bumps v when joinPlayer changed something
      const after = E.viewFor(state, observer(), g.now);
      if (onStep) onStep({ step, body: { action: "join", playerId: pid }, actorId: pid, kind: "rejoin", res: r, before, after, now: g.now, state, settings, botActed: false, expectError, rejoinOf: pid, pinRight: !expectError, oldToken: byId[pid].token });
      before = after;
      step++;
      return r;
    };
    if (wrongFirst) {
      const wrong = String((Number(pin) + 1 + Math.floor(rng() * 8000)) % 10000).padStart(4, "0");
      if (wrong !== String(pin)) { tryJoin(wrong, true); stats.wrongPins++; }
    }
    const r = tryJoin(pin, false);
    if (!r.error && r.player) { byId[pid].token = r.player.token; stats.rejoins++; }
  };

  const roundTrip = () => {
    const old = state;
    state = JSON.parse(JSON.stringify(state));
    stats.roundTrips++;
    if (onRoundTrip) onRoundTrip(old, state, g.now);
  };

  // one "day" boundary: save (pause), store as jsonb, nobody around for 1–3 days, people come back on new devices
  const dayBreak = () => {
    if (!before.paused) call(state.hostId, { action: "pause" }, 1500, { kind: "pause" });
    stats.pauses++;
    roundTrip();
    const cur = before.turn?.playerId;
    if (cur) { call(cur, { action: pick(rng, ["roll", "endTurn", "buy", "build"]), square: 1 }, 1000, { kind: "pausedTry", expectError: true }); stats.pausedRefusals++; }
    g.now += DAY * (1 + Math.floor(rng() * 3)) + Math.floor(rng() * 6 * 3600 * 1000);
    stats.dayJumps++;
    // a few people come back on a new phone (PIN), others stay away → their seats go on auto-play
    const humansLive = state.players.filter((p) => !p.bankrupt && !p.isBot);
    for (const p of humansLive) {
      const r = rng();
      if (r < 0.35) rejoin(p.id, chance(rng, 0.3));
      else if (r < 0.55 && !away.has(p.id)) away.add(p.id);
      else if (away.has(p.id) && r < 0.8) away.delete(p.id);
    }
    let present = humansLive.filter((p) => !away.has(p.id));
    if (!present.length && humansLive.length) { away.delete(humansLive[0].id); present = [humansLive[0]]; }
    // the host may be away: someone present claims host (host offline > 60 s after the day jump)
    if (away.has(state.hostId) && present.length) {
      call(pick(rng, present).id, { action: "claimHost" }, 1000, { kind: "claimHost" });
      stats.claims++;
    }
    for (const id of away) {
      const p = state.players.find((x) => x.id === id);
      if (p && !p.bankrupt && !p.auto) {
        // anyone may switch on auto-play for a player offline > 5 min (endless); otherwise the host does
        const setter = endless && present.length ? pick(rng, present).id : state.hostId;
        call(setter, { action: "setAuto", targetId: id, on: true }, 1000, { kind: "setAuto" });
        stats.autoOn++;
      }
    }
    for (const p of state.players) if (!away.has(p.id) && p.auto && !p.isBot && !p.bankrupt) call(p.id, { action: "setAuto", on: false }, 1000, { kind: "setAuto" });
    for (const p of present) call(p.id, { action: "state" }, 200, { kind: "poll" });
    roundTrip();
    if (before.paused) call(state.hostId, { action: "resume" }, 1000, { kind: "resume" });
  };

  while (step < maxSteps && before.phase === "playing") {
    if (maxRounds && before.turn && before.turn.round > maxRounds) {
      if (before.paused) call(state.hostId, { action: "resume" }, 1000, { kind: "resume" });
      call(state.hostId, { action: "endGame" }, 1000, { kind: "endGame" });
      break;
    }
    if (days && before.turn && before.turn.round >= nextDayRound && !before.debt && !before.auction) {
      dayBreak();
      nextDayRound = before.turn ? before.turn.round + days.every[0] + Math.floor(rng() * (days.every[1] - days.every[0] + 1)) : Infinity;
      continue;
    }
    if (roundTripRate && chance(rng, roundTripRate)) roundTrip();
    if (pauseRate && chance(rng, pauseRate)) {
      // save mid-game (any stage), try to play while paused, wait, resume
      call(state.hostId, { action: "pause" }, 1000, { kind: "pause" });
      stats.pauses++;
      const ids = before.players.filter((p) => !p.bankrupt).map((p) => p.id);
      const tries = 1 + Math.floor(rng() * 3);
      for (let k = 0; k < tries; k++) {
        const action = pick(rng, GAME_ACTIONS);
        call(pick(rng, ids), { action, square: Math.floor(rng() * N), amount: 50, tradeId: before.trades[0]?.id, accept: true }, 500, { kind: "pausedTry", expectError: true });
        stats.pausedRefusals++;
      }
      if (chance(rng, 0.3)) call(pick(rng, ids), { action: "emote", emoji: pick(rng, EMOJIS) }, 500, { kind: "pausedEmote" });
      if (chance(rng, 0.5)) roundTrip();
      // other players poll while the game is saved (server bots must not move); sometimes a long pause
      call(pick(rng, ids), { action: "state" }, chance(rng, 0.2) ? DAY : 5000, { kind: "pausedPoll" });
      if (chance(rng, 0.5)) {
        const nonHost = ids.find((id) => id !== state.hostId);
        if (nonHost) call(nonHost, { action: "resume" }, 500, { kind: "pausedTry", expectError: true });
      }
      call(state.hostId, { action: "resume" }, 1000, { kind: "resume" });
      continue;
    }
    if (rejoinRate && chance(rng, rejoinRate)) {
      const hs = before.players.filter((p) => !p.bankrupt && !p.isBot);
      if (hs.length) { rejoin(pick(rng, hs).id, chance(rng, 0.4)); continue; }
    }
    if (autoRate && chance(rng, autoRate)) {
      const hs = before.players.filter((p) => !p.bankrupt && !p.isBot && !away.has(p.id));
      if (hs.length) {
        const p = pick(rng, hs);
        call(p.id, { action: "setAuto", on: !p.auto }, 1000, { kind: "setAuto" });
        if (!p.auto) stats.autoOn++;
        continue;
      }
    }

    let mv;
    let isFuzz = false;
    if (chance(rng, fuzzRate)) { mv = fuzzBody(before, rng); isFuzz = true; stats.fuzz++; }
    else if (chance(rng, skipRate) && before.turn) {
      // everyone went quiet for a minute: another player (the host in endless) may skip the absent player's turn
      const others = before.players.filter((p) => !p.bankrupt && p.id !== before.turn.playerId);
      const actor = endless ? state.hostId : (others.length ? pick(rng, others) : before.players[0]).id;
      mv = { actorId: actor, body: { action: "skipTurn" }, advanceMs: 61000 };
      stats.skips++;
    } else if (chance(rng, rareRate)) {
      // rare room-management events: host kicks someone mid-game, host ends the game, someone claims host
      stats.rare++;
      const hostId = before.hostId;
      const others = before.players.filter((p) => !p.bankrupt && p.id !== hostId);
      const r = rng();
      if (r < 0.45 && others.length) mv = { actorId: hostId, body: { action: "kick", targetId: pick(rng, others).id } };
      else if (r < 0.6) mv = { actorId: hostId, body: { action: "endGame" } };
      else mv = { actorId: pick(rng, before.players.filter((p) => !p.isBot)).id, body: { action: "claimHost" }, advanceMs: 61000 };
    } else {
      const presentHuman = before.players.find((p) => !p.bankrupt && !p.isBot && !p.auto)?.id;
      mv = nextMove(before, rng, { chaos, pollerId: presentHuman || observer() });
    }
    if (!mv) {
      // nobody has an obvious move: poke the clock (lets auctions expire, lets server bots act) via a state poll
      mv = { actorId: before.turn?.playerId || observer(), body: { action: "state" }, advanceMs: 16000, idle: true };
    }
    if (mv.advanceMs >= 13000) stats.timeouts++;
    if (mv.botPoll) stats.botPolls++;
    call(mv.actorId, mv.body, mv.advanceMs, { fuzz: isFuzz, kind: mv.idle ? "idle" : mv.botPoll ? "botPoll" : "move" });
  }
  stats.steps = step;
  return { view: before, state, stats, ended: before.phase === "ended", seats: g.seats, now: g.now, byId };
}

export async function runGame(opts = {}) {
  const E = await loadEngine();
  return runGameWith(E, opts);
}
