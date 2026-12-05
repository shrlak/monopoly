// 약속의 땅 — server-side bot brain. Pure ESM, no dependencies, no state changes.
// chooseBotAction(state, playerId, now) looks at the engine's raw state and returns ONE legal-looking
// action body ({action, ...params}) for that player, or null when the player has nothing to do.
// The engine applies it (and falls back to the simplest legal action if it errors), so this file
// only has to be sensible, never authoritative.
import { SQUARES, GROUPS, RULES } from "./board.js";

const GROUP_SQ = {};
const ROADS = [];
const UTILS = [];
SQUARES.forEach((s, i) => {
  if (s.type === "property") (GROUP_SQ[s.group] ||= []).push(i);
  if (s.type === "road") ROADS.push(i);
  if (s.type === "utility") UTILS.push(i);
});
const MIN_BID = 10;
const half = (g) => Math.floor(GROUPS[g].build * RULES.sellRate);
export const liftCostOf = (q) => Math.ceil((q.mortgage * Math.round(RULES.unmortgageRate * 1000)) / 1000);

const byId = (st, id) => st.players.find((p) => p.id === id) || null;
const ownedBy = (st, pid) => Object.keys(st.sq || {}).map(Number).filter((i) => st.sq[i].o === pid);
const endless = (st) => st.settings && st.settings.mode === "endless";

function groupHasBuildings(st, i) {
  const q = SQUARES[i];
  if (q.type !== "property") return false;
  return GROUP_SQ[q.group].some((j) => st.sq[j] && st.sq[j].l > 0);
}
function ownsWholeGroup(st, pid, g) {
  return GROUP_SQ[g].every((j) => st.sq[j] && st.sq[j].o === pid);
}
// how many squares of i's set (color group / roads / utilities) pid owns, and the set size
function setCount(st, pid, i) {
  const q = SQUARES[i];
  const set = q.type === "property" ? GROUP_SQ[q.group] : q.type === "road" ? ROADS : q.type === "utility" ? UTILS : [];
  return { have: set.filter((j) => st.sq[j] && st.sq[j].o === pid).length, size: set.length };
}

// cash + half of all building costs + mortgage value of unmortgaged squares
export function maxRaiseOf(st, pid) {
  const p = byId(st, pid);
  if (!p) return 0;
  let m = p.cash;
  for (const i of ownedBy(st, pid)) {
    const s = st.sq[i];
    const q = SQUARES[i];
    if (q.type === "property" && s.l) m += s.l * half(q.group);
    if (!s.m) m += q.mortgage;
  }
  return m;
}

// a sensible value of a square for `pid` (what it's worth to them)
function worth(st, pid, i, { receiving } = {}) {
  const q = SQUARES[i];
  const s = st.sq[i];
  let v = q.price;
  if (s && s.m) v -= liftCostOf(q) * 0.6;
  if (receiving) {
    const { have, size } = setCount(st, pid, i);
    if (q.type === "property" && have === size - 1) v += q.price * 1.0; // completes my group
    else if (have > 0) v += q.price * 0.25;
  }
  return v;
}

// ---------- decisions ----------
function debtAction(st, me) {
  const d = st.debt;
  if (me.cash >= d.amount) return { action: "payDebt" };
  if (maxRaiseOf(st, me.id) < d.amount) return endless(st) ? { action: "forgive" } : { action: "bankrupt" };
  const mine = ownedBy(st, me.id);
  // 1) mortgage squares whose group has no buildings: loose squares first, cheapest first
  const free = mine.filter((i) => !st.sq[i].m && !groupHasBuildings(st, i));
  if (free.length) {
    free.sort((a, b) => {
      const ca = SQUARES[a].type === "property" && ownsWholeGroup(st, me.id, SQUARES[a].group) ? 1 : 0;
      const cb = SQUARES[b].type === "property" && ownsWholeGroup(st, me.id, SQUARES[b].group) ? 1 : 0;
      return ca - cb || SQUARES[a].mortgage - SQUARES[b].mortgage;
    });
    return { action: "mortgage", square: free[0] };
  }
  // 2) sell a building from the tallest square of its group (even-selling)
  const built = mine.filter((i) => st.sq[i].l > 0);
  if (built.length) {
    const tallest = built.filter((i) => {
      const g = GROUP_SQ[SQUARES[i].group];
      return st.sq[i].l >= Math.max(...g.map((j) => (st.sq[j] ? st.sq[j].l : 0)));
    });
    return { action: "sell", square: (tallest.length ? tallest : built)[0] };
  }
  return endless(st) ? { action: "forgive" } : { action: "bankrupt" };
}

function auctionAction(st, me) {
  const a = st.auction;
  const i = a.square;
  const q = SQUARES[i];
  let f = 1.0;
  const { have, size } = setCount(st, me.id, i);
  if (q.type === "property" && have === size - 1) f = 1.7;
  else if (have > 0) f = 1.25;
  // keep others from completing a group
  for (const o of st.players) {
    if (o.id === me.id || o.bankrupt) continue;
    const c = setCount(st, o.id, i);
    if (q.type === "property" && c.have === c.size - 1) f = Math.max(f, 1.3);
  }
  const reserve = endless(st) ? 80 : 120;
  const limit = Math.min(me.cash - reserve, Math.floor(q.price * f));
  const min = Math.max(MIN_BID, a.highBid + 1);
  let bid = Math.max(min, a.highBid + 10);
  if (bid > limit) bid = min;
  if (bid <= limit && bid <= me.cash) return { action: "bid", amount: bid };
  return { action: "passBid" };
}

function tradeIsGood(st, me, tr) {
  const from = byId(st, tr.fromId);
  if (!from || from.bankrupt) return false;
  const give = tr.get; // what I give
  const get = tr.give; // what I receive
  if (give.money > me.cash) return false;
  let gain = get.money + get.cards * 50;
  let loss = give.money + give.cards * 50;
  for (const i of get.squares) gain += worth(st, me.id, i, { receiving: true });
  for (const i of give.squares) {
    loss += worth(st, me.id, i);
    // giving away the last missing square of their group is costly
    const q = SQUARES[i];
    const c = setCount(st, from.id, i);
    if (q.type === "property" && c.have === c.size - 1) loss += q.price * 1.2;
  }
  if (loss <= 0) return gain > 0;
  return gain >= loss * 1.1 && me.cash - give.money + get.money >= 0;
}

function buildChoice(st, me, reserve) {
  const sup = st.supply || { house: 99, hotel: 99 };
  let best = null;
  for (const [g, list] of Object.entries(GROUP_SQ)) {
    if (!ownsWholeGroup(st, me.id, g)) continue;
    if (list.some((j) => st.sq[j].m)) continue;
    const cost = GROUPS[g].build;
    if (me.cash - cost < reserve) continue;
    const min = Math.min(...list.map((j) => st.sq[j].l));
    for (const j of list) {
      const l = st.sq[j].l;
      if (l >= RULES.maxLevel) continue;
      if (st.settings.evenBuild !== false && l > min) continue;
      if (l < 4 ? sup.house < 1 : sup.hotel < 1) continue;
      const score = SQUARES[j].rent[l + 1] - SQUARES[j].rent[l];
      if (!best || score > best.score) best = { square: j, score };
    }
  }
  return best ? best.square : null;
}

function manage(st, me, canTrade) {
  // lift a mortgage when rich
  const mine = ownedBy(st, me.id);
  const mort = mine.filter((i) => st.sq[i].m).sort((a, b) => liftCostOf(SQUARES[a]) - liftCostOf(SQUARES[b]));
  if (mort.length && me.cash - liftCostOf(SQUARES[mort[0]]) >= 600) return { action: "unmortgage", square: mort[0] };
  const b = buildChoice(st, me, endless(st) ? 250 : 300);
  if (b !== null) return { action: "build", square: b };
  if (canTrade) {
    const t = tradeProposal(st, me);
    if (t) return t;
  }
  return null;
}

function tradeProposal(st, me) {
  if (st.auction) return null;
  if ((st.trades || []).some((t) => t.fromId === me.id)) return null;
  if (me.botTradeTurn && (st.turnN || 0) - me.botTradeTurn < 3) return null;
  const fees = st.mfees || [];
  for (const [g, list] of Object.entries(GROUP_SQ)) {
    const missing = list.filter((j) => !st.sq[j] || st.sq[j].o !== me.id);
    if (missing.length !== 1) continue;
    const j = missing[0];
    const s = st.sq[j];
    if (!s) continue;
    const o = byId(st, s.o);
    if (!o || o.bankrupt) continue;
    if (fees.some((f) => f.square === j)) continue;
    if (list.some((k) => st.sq[k] && st.sq[k].l > 0)) continue;
    const offer = Math.ceil((SQUARES[j].price * 2.5) / 10) * 10;
    if (me.cash - offer < 200) continue;
    return { action: "proposeTrade", toId: o.id, give: { squares: [], money: offer, cards: 0 }, get: { squares: [j], money: 0, cards: 0 } };
  }
  return null;
}

function turnAction(st, me) {
  const t = st.turn;
  switch (t.stage) {
    case "buy": {
      const pb = st.pendingBuy;
      if (!pb) return null;
      const { have, size } = setCount(st, me.id, pb.square);
      const completes = SQUARES[pb.square].type === "property" && have === size - 1;
      if (me.cash - pb.price >= 100 || (completes && me.cash >= pb.price)) return { action: "buy" };
      return { action: "decline" };
    }
    case "wilderness": {
      if (me.cards && me.cards.length) return { action: "useCard" };
      const unowned = SQUARES.filter((q, i) => q.price && !st.sq[i]).length;
      if (me.cash >= RULES.wildernessFine + 300 && unowned > 6) return { action: "payFine" };
      return { action: "roll" };
    }
    case "roll":
      return manage(st, me, true) || { action: "roll" };
    case "done":
      return manage(st, me, false) || { action: "endTurn" };
    default:
      return null;
  }
}

export function chooseBotAction(st, playerId, now) {
  void now;
  if (!st || st.phase !== "playing" || st.paused) return null;
  const me = byId(st, playerId);
  if (!me || me.bankrupt) return null;
  if (st.debt && st.debt.playerId === me.id) return debtAction(st, me);
  if (st.auction) {
    const a = st.auction;
    if (a.highBidderId !== me.id && !a.passed.includes(me.id)) return auctionAction(st, me);
  }
  const fee = (st.mfees || []).find((f) => f.playerId === me.id);
  if (fee) return { action: "mortgageFee", square: fee.square, lift: me.cash - fee.liftCost >= 400 };
  if (!st.auction) {
    const tr = (st.trades || []).find((x) => x.toId === me.id);
    if (tr) return { action: "respondTrade", tradeId: tr.id, accept: tradeIsGood(st, me, tr) };
  }
  if (st.turn && st.turn.playerId === me.id && !st.debt && !st.auction) return turnAction(st, me);
  return null;
}
