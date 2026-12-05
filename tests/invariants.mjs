// Invariant checker shared by sim.test.mjs, endless.test.mjs, save-resume.test.mjs and the mass simulator.
// checkStep({before, after, res, body, ...}, ctx, fails) checks one engine call: the new view, the money explained
// by the step's events, the rules visible in the event stream, and v2 rules (building stock, mortgage fees,
// 은혜의 탕감 in endless mode, pause/resume, PIN rejoin).
import { SQUARES, GROUPS, RULES, DECKS, ROAD_RENT, UTILITY_MULT, WILDERNESS, BUILDING_SUPPLY } from "../server/board.js";
import { GROUP_SQUARES, unmortgageCost, mortgageFeeOf, halfBuild, raisable, N, PAUSE_ALLOWED, GAME_ACTIONS } from "./bots.mjs";

export const TOTAL_CARDS = DECKS.grace.cards.length + DECKS.word.cards.length;
export const SUPPLY = BUILDING_SUPPLY || { house: 32, hotel: 12 };
const isBuyable = (i) => ["property", "road", "utility"].includes(SQUARES[i]?.type);
const WHALE = SQUARES.findIndex((s) => s.type === "whale");
const ROADS = SQUARES.map((s, i) => (s.type === "road" ? i : -1)).filter((i) => i >= 0);
const UTILS = SQUARES.map((s, i) => (s.type === "utility" ? i : -1)).filter((i) => i >= 0);
const CARD_BY_ID = {};
for (const [deck, d] of Object.entries(DECKS)) for (const c of d.cards) CARD_BY_ID[c.id] = { ...c, deck };
const nearestOf = (list, pos) => list.reduce((best, j) => { const d = ((j - pos) % N + N) % N || N; return d < best.d ? { j, d } : best; }, { j: -1, d: 1e9 }).j;
const PAUSED_MSG = /저장/;

export function newCtx(seed, extra = {}) {
  return {
    seed, tokens: [], lastEventId: -Infinity, errors: 0, unverifiable: 0, samples: [], kicked: new Set(),
    rules: { rolls: 0, rents: 0, buys: 0, builds: 0, cards: 0, whale: 0, thirdDoubles: 0, bankrupts: 0, forgives: 0, forgiveRefusedOk: 0,
      mortgageFees: 0, feeLifts: 0, supplyEmptyHouse: 0, supplyEmptyHotel: 0, hotelBreakdowns: 0, bankAuctions: 0, rentTimes: 0, diceTimes: 0,
      doubleSalary: 0, wildernessNoRent: 0, pausedRefused: 0, rejoins: 0, pinRefused: 0, botSteps: 0, cardRolls: 0 },
    light: false,
    ...extra,
  };
}

// ---------- money accounting from events ----------
// Explicit money events: salary, buy, rent, pay. Implicit ones: sell (+refund), mortgage (+value), and for
// build/unmortgage/auction/trade/mortgageFee/forgive a matching `pay` event is used if the engine emits one,
// otherwise the implied amount. Returns {delta: Map(playerId → cash change), bankNet, potDelta}.
const IMPLIED_REASONS = {
  sell: ["sell"], mortgage: ["mortgage"], unmortgage: ["unmortgage"], build: ["build"], auctionEnd: ["auction"], trade: ["trade"],
  mortgageFee: ["mortgageFee", "unmortgage", "fee", "mortgage", "transfer"], forgive: ["forgive", "grace", "debt", "bank"],
};
export function explain(events) {
  const delta = new Map();
  const add = (id, n) => { if (id != null) delta.set(id, (delta.get(id) || 0) + n); };
  let bankNet = 0;
  let potDelta = 0;
  const pays = events.filter((e) => e.type === "pay").map((e) => ({ e, used: false }));
  const consume = (type, from, to, amount) => {
    const ok = IMPLIED_REASONS[type];
    const hit = pays.find((x) => !x.used && (x.e.fromId ?? null) === (from ?? null) && (x.e.toId ?? null) === (to ?? null) && x.e.amount === amount && ok.includes(x.e.reason));
    if (hit) { hit.used = true; return true; }
    return false;
  };
  const implied = (type, from, to, amount) => {
    if (!(amount > 0) || consume(type, from, to, amount)) return;
    add(from, -amount); add(to, amount);
    if (from == null) bankNet += amount;
    if (to == null) bankNet -= amount;
  };
  for (const e of events) {
    switch (e.type) {
      case "salary": add(e.playerId, e.amount); bankNet += e.amount; break;
      case "buy": add(e.playerId, -e.price); bankNet -= e.price; break;
      case "rent": add(e.fromId, -e.amount); add(e.toId, e.amount); break;
      case "pay": {
        const toPot = e.toId == null && (e.reason === "pot" || e.toPot === true);
        const fromPot = e.fromId == null && (e.reason === "pot" || e.fromPot === true);
        add(e.fromId, -e.amount);
        add(e.toId, e.amount);
        if (e.fromId == null) { if (fromPot) potDelta -= e.amount; else bankNet += e.amount; }
        if (e.toId == null) { if (toPot) potDelta += e.amount; else bankNet -= e.amount; }
        break;
      }
      default: break;
    }
  }
  for (const e of events) {
    switch (e.type) {
      case "sell": implied("sell", null, e.playerId, e.amount ?? halfBuild(e.square)); break;
      case "mortgage": implied("mortgage", null, e.playerId, e.amount ?? SQUARES[e.square].mortgage); break;
      case "unmortgage":
        // a lifted mortgage fee may also emit `unmortgage` for the animation; the money is in the mortgageFee
        if (!events.some((x) => x.type === "mortgageFee" && x.lift && x.square === e.square && x.playerId === e.playerId)) implied("unmortgage", e.playerId, null, e.amount ?? unmortgageCost(e.square));
        break;
      case "build": implied("build", e.playerId, null, e.amount ?? GROUPS[SQUARES[e.square].group].build); break;
      case "auctionEnd": if (e.winnerId) implied("auctionEnd", e.winnerId, null, e.amount); break;
      // mortgageFee: the money moves by its own `pay` event (reason mortgageFee / unmortgage), or later as a debt
      // when the receiver can't pay it now — the event itself only records the choice
      case "forgive": if (e.toId) implied("forgive", null, e.toId, e.amount); break;
      case "trade": {
        const gm = e.give?.money || 0, tm = e.get?.money || 0;
        if (gm > 0 && !consume("trade", e.fromId, e.toId, gm)) { add(e.fromId, -gm); add(e.toId, gm); }
        if (tm > 0 && !consume("trade", e.toId, e.fromId, tm)) { add(e.toId, -tm); add(e.fromId, tm); }
        break;
      }
      default: break;
    }
  }
  return { delta, bankNet, potDelta };
}

const sumCash = (v) => v.players.reduce((s, p) => s + p.cash, 0);

// contract net worth: cash + square prices (mortgaged → mortgage value) + building costs (a 성전 = 5 levels)
export function worthOf(view, pid) {
  const p = view.players.find((x) => x.id === pid);
  let w = p.cash;
  for (const [k, s] of Object.entries(view.squares)) {
    if (s.ownerId !== pid) continue;
    const sq = SQUARES[k];
    w += s.mortgaged ? sq.mortgage : sq.price;
    if (sq.type === "property") w += (s.level || 0) * GROUPS[sq.group].build;
  }
  return w;
}

export function builtCounts(view) {
  let houses = 0, hotels = 0;
  for (const s of Object.values(view.squares)) {
    const l = s.level || 0;
    if (l === 5) hotels++;
    else houses += l;
  }
  return { houses, hotels };
}

// ---------- invariants on one view ----------
export function checkView(v, ctx, fails) {
  const f = (msg) => fails.push(msg);
  const ids = new Set(v.players.map((p) => p.id));
  const byId = Object.fromEntries(v.players.map((p) => [p.id, p]));
  const endless = v.settings?.mode === "endless";
  if (!ctx.light || (ctx.stepN = (ctx.stepN || 0) + 1) % 25 === 0) {
    const js = JSON.stringify(v);
    for (const tok of ctx.tokens) if (tok && js.includes(tok)) f("view leaks a player token");
  }
  for (const p of v.players) {
    if ("token" in p) f("view player has a token field");
    if ("pin" in p) f("view player has a pin field");
  }
  if (typeof v.decks?.grace !== "number" || typeof v.decks?.word !== "number") f("decks must be counts, got " + JSON.stringify(v.decks));
  if (v.deck || v.state || v.order) f("view has extra secret-looking field");
  const held = v.players.reduce((s, p) => s + (p.freeCards || 0), 0);
  if (v.decks.grace + v.decks.word + held !== TOTAL_CARDS) f(`card count ${v.decks.grace}+${v.decks.word}+held ${held} ≠ ${TOTAL_CARDS}`);
  // PIN: only the viewer's own, 4 digits
  if (v.phase !== "lobby" && v.meId && byId[v.meId] && !byId[v.meId].isBot) {
    if (v.myPin == null || !/^\d{4}$/.test(String(v.myPin))) f("view.myPin missing or not 4 digits: " + v.myPin);
  }
  // players
  for (const p of v.players) {
    if (!Number.isSafeInteger(p.cash)) f(`cash not a safe integer: ${p.name} ${p.cash}`);
    if (p.cash < 0 && !(v.debt && v.debt.playerId === p.id)) f(`negative cash ${p.name} ${p.cash}`);
    if (Math.abs(p.cash) > 1e9) f(`cash out of sane bounds: ${p.name} ${p.cash}`);
    if (!(Number.isInteger(p.pos) && p.pos >= 0 && p.pos < N)) f(`bad pos ${p.pos}`);
    if (p.freeCards < 0) f("negative freeCards");
    if (p.bankrupt && p.freeCards) f(`bankrupt ${p.name} holds cards`);
    if (p.inWilderness && p.pos !== WILDERNESS && !p.bankrupt) f(`${p.name} inWilderness but pos ${p.pos}`);
    if (p.forgiven != null && !(Number.isSafeInteger(p.forgiven) && p.forgiven >= 0)) f(`forgiven ${p.forgiven}`);
    if (!endless && p.forgiven) f(`classic player ${p.name} has forgiven ${p.forgiven}`);
    if (endless && p.bankrupt && !ctx.kicked.has(p.id)) f(`endless: ${p.name} is out without being kicked`);
  }
  // squares
  for (const [k, s] of Object.entries(v.squares)) {
    const i = Number(k);
    if (!isBuyable(i)) { f(`square ${i} (${SQUARES[i]?.type}) has an owner`); continue; }
    const o = byId[s.ownerId];
    if (!o) f(`square ${i} owner ${s.ownerId} not a player`);
    else if (o.bankrupt) f(`square ${i} owned by out player ${o.name}`);
    if (!Number.isInteger(s.level || 0) || s.level < 0 || s.level > 5) f(`square ${i} level ${s.level}`);
    if (SQUARES[i].type !== "property" && s.level) f(`non-property ${i} has level ${s.level}`);
    if (s.mortgaged && s.level) f(`mortgaged ${i} has level ${s.level}`);
  }
  for (const [g, sqs] of Object.entries(GROUP_SQUARES)) {
    const lv = sqs.map((i) => v.squares[i]?.level || 0);
    if (lv.some((x) => x > 0)) {
      const owners = new Set(sqs.map((i) => v.squares[i]?.ownerId));
      if (owners.size !== 1 || owners.has(undefined)) f(`group ${g} has buildings but is not one owner's`);
      if (sqs.some((i) => v.squares[i]?.mortgaged)) f(`group ${g} has buildings and a mortgaged square`);
      // even building (stock shortages may force a hotel down further; allow a gap only when stock is short)
      if (v.settings.evenBuild !== false && Math.max(...lv) - Math.min(...lv) > 1 && !ctx.unevenOk?.has(g)) f(`group ${g} uneven ${lv}`);
    }
    if (ctx.unevenOk?.has(g) && (Math.max(...lv) - Math.min(...lv) <= 1)) ctx.unevenOk.delete(g);
  }
  // building stock: supply + built = 32 기도처 / 12 성전, always
  if (!v.supply) f("view.supply missing");
  else {
    const { houses, hotels } = builtCounts(v);
    if (!(Number.isInteger(v.supply.house) && v.supply.house >= 0)) f("supply.house " + v.supply.house);
    if (!(Number.isInteger(v.supply.hotel) && v.supply.hotel >= 0)) f("supply.hotel " + v.supply.hotel);
    if (v.supply.house + houses !== SUPPLY.house) f(`house stock ${v.supply.house} + built ${houses} ≠ ${SUPPLY.house}`);
    if (v.supply.hotel + hotels !== SUPPLY.hotel) f(`hotel stock ${v.supply.hotel} + built ${hotels} ≠ ${SUPPLY.hotel}`);
    if (v.supply.house === 0) ctx.rules.supplyEmptyHouse++;
    if (v.supply.hotel === 0) ctx.rules.supplyEmptyHotel++;
  }
  if (!v.settings.pot && v.pot !== 0) f(`pot ${v.pot} with pot rule off`);
  if (!(Number.isSafeInteger(v.pot) && v.pot >= 0)) f("bad pot " + v.pot);
  if (v.auctionQueue != null && !(Number.isInteger(v.auctionQueue) && v.auctionQueue >= 0)) f("auctionQueue " + v.auctionQueue);
  // pending mortgage fees: the receiver owns the square, it is mortgaged, numbers match the rules
  for (const fe of v.mortgageFees || []) {
    const s = v.squares[fe.square];
    if (!byId[fe.playerId] || byId[fe.playerId].bankrupt) f("mortgage fee for a missing/out player");
    if (!s || s.ownerId !== fe.playerId) f(`mortgage fee on square ${fe.square} not owned by the fee payer`);
    else if (!s.mortgaged) f(`mortgage fee on unmortgaged square ${fe.square}`);
    if (fe.fee != null && fe.fee !== mortgageFeeOf(fe.square)) f(`mortgage fee ${fe.fee} on ${fe.square}, expected ${mortgageFeeOf(fe.square)}`);
    if (fe.liftCost != null && fe.liftCost !== unmortgageCost(fe.square)) f(`lift cost ${fe.liftCost} on ${fe.square}, expected ${unmortgageCost(fe.square)}`);
  }
  if (v.paused && v.phase !== "playing") f("paused outside a game");
  // turn
  if (v.phase === "playing") {
    if (!v.turn) f("playing without turn");
    else {
      const tp = byId[v.turn.playerId];
      if (!tp) f("turn player missing");
      else if (tp.bankrupt) f("turn player is out");
      if (!["roll", "buy", "auction", "wilderness", "debt", "done"].includes(v.turn.stage)) f("bad stage " + v.turn.stage);
      if (v.settings.roundLimit && v.turn.round > v.settings.roundLimit) f(`round ${v.turn.round} > limit ${v.settings.roundLimit}`);
      // a pending buy may wait under a bankruptcy auction (kick/bankrupt of another player during "buy") or a debt;
      // the engine returns to "buy" afterwards
      const buyWaits = v.pendingBuy && ((v.turn.stage === "auction" && v.auction?.fromBankrupt && v.auction.square !== v.pendingBuy.square) || v.turn.stage === "debt");
      if ((v.turn.stage === "buy") !== !!v.pendingBuy && !buyWaits) f(`stage ${v.turn.stage} vs pendingBuy ${JSON.stringify(v.pendingBuy)}`);
      if (buyWaits && ctx.rules) ctx.rules.buyWaits = (ctx.rules.buyWaits || 0) + 1;
      if ((v.turn.stage === "auction") !== !!v.auction) f(`stage ${v.turn.stage} vs auction ${!!v.auction}`);
      if ((v.turn.stage === "debt") !== !!v.debt) f(`stage ${v.turn.stage} vs debt ${!!v.debt}`);
    }
    if (v.players.filter((p) => !p.bankrupt).length < 2) f("playing with < 2 live players");
    if (v.debt) {
      const d = byId[v.debt.playerId];
      if (!d || d.bankrupt) f("debtor missing/out");
      if (v.debt.toId != null && (!byId[v.debt.toId] || byId[v.debt.toId].bankrupt)) f("debt creditor not live");
      if (!(Number.isSafeInteger(v.debt.amount) && v.debt.amount > 0)) f("debt amount " + v.debt.amount);
    }
    if (v.auction) {
      if (!isBuyable(v.auction.square) || v.squares[v.auction.square]) f("auction square owned/unbuyable");
      if (v.auction.highBidderId && !ids.has(v.auction.highBidderId)) f("auction bidder unknown");
      if (!Number.isFinite(v.auction.endsAt)) f("auction endsAt " + v.auction.endsAt);
    }
    for (const t of v.trades) {
      if (!ids.has(t.fromId) || !ids.has(t.toId) || byId[t.fromId].bankrupt || byId[t.toId].bankrupt) f("trade with out/unknown player");
    }
    const open = {};
    for (const t of v.trades) open[t.fromId] = (open[t.fromId] || 0) + 1;
    if (Object.values(open).some((n) => n > 3)) f("more than 3 open trades for one proposer");
  }
  for (const p of v.players) if (p.bankrupt && Object.values(v.squares).some((s) => s.ownerId === p.id)) f(`out player ${p.name} owns squares`);
  for (let k = 1; k < v.events.length; k++) if (!(v.events[k].id > v.events[k - 1].id)) f("event ids not strictly increasing");
  if (v.events.length > 40) f("more than 40 events in view");
  if (v.phase === "ended") {
    const r = v.result;
    if (!r) f("ended without result");
    else {
      const okReasons = endless ? ["roundLimit", "host", "lastStanding"] : ["lastStanding", "roundLimit", "host"];
      if (!okReasons.includes(r.reason)) f("bad end reason " + r.reason);
      for (let k = 1; k < r.ranking.length; k++) if (r.ranking[k].worth > r.ranking[k - 1].worth) f("ranking not sorted by worth");
      for (const row of r.ranking) {
        const p = byId[row.id];
        if (!p) { f("ranking has unknown player"); continue; }
        if (!p.bankrupt) {
          const w = worthOf(v, row.id);
          if (w !== row.worth) f(`worth of ${p.name}: ranking ${row.worth} vs computed ${w}`);
          if (row.cash !== p.cash) f(`ranking cash ${row.cash} vs ${p.cash}`);
        }
      }
      const live = v.players.filter((p) => !p.bankrupt);
      if (r.reason === "lastStanding") {
        if (live.length !== 1) f(`lastStanding with ${live.length} live`);
        else if (r.winnerId !== live[0].id) f("winner is not the last live player");
      }
      if (r.winnerId && byId[r.winnerId]?.bankrupt) f("winner is out");
      if (r.reason === "roundLimit" && r.winnerId && r.ranking[0].id !== r.winnerId) f("roundLimit winner not top of ranking");
    }
  }
}

function expectedRent(view, sq, dice) {
  const own = view.squares[sq];
  const q = SQUARES[sq];
  const mine = (j) => view.squares[j]?.ownerId === own.ownerId;
  if (q.type === "property") {
    if (own.level > 0) return q.rent[own.level];
    return q.rent[0] * (GROUP_SQUARES[q.group].every(mine) ? 2 : 1);
  }
  if (q.type === "road") return ROAD_RENT[ROADS.filter(mine).length];
  if (q.type === "utility") return dice == null ? null : dice * UTILITY_MULT[UTILS.filter(mine).length];
  return null;
}

// ---------- rules checked from the event stream ----------
export function checkRules(evs, before, after, ctx, fails, c = {}) {
  const f = (m) => fails.push(m);
  const byIdB = Object.fromEntries(before.players.map((p) => [p.id, p]));
  const byIdA = Object.fromEntries(after.players.map((p) => [p.id, p]));
  const S = after.settings;
  let dice = before.turn?.dice ? before.turn.dice[0] + before.turn.dice[1] : null;
  let turnPid = before.turn?.playerId;
  let round = before.turn?.round;
  let turnDoubles = before.turn?.doubles ?? 0;
  const crossings = {}, salaries = {}, salaryAmt = {}, landWalk = {}, landAll = {};
  // running copy of the squares, updated by the step's events (a server bot may trade/buy before the caller acts)
  const cur = {};
  for (const [k, s] of Object.entries(before.squares)) cur[k] = { ...s };
  const curV = { squares: cur };
  let sup = before.supply ? { ...before.supply } : null;
  let pendingCard = null; // nearest-card multiplier waiting for its rent
  let stepDebt = before.debt ? { ...before.debt, fresh: false, idx: -1 } : null; // the debt as it stands at this point of the step
  const forgivenSum = {};
  let cardRoll = null;
  const pos = Object.fromEntries(before.players.map((p) => [p.id, p.pos]));
  const inW = Object.fromEntries(before.players.map((p) => [p.id, !!p.inWilderness]));
  const tries = Object.fromEntries(before.players.map((p) => [p.id, p.wildernessTries || 0]));
  const owner = (i) => cur[i]?.ownerId;
  for (let k = 0; k < evs.length; k++) {
    const e = evs[k];
    const nextOf = (type, pid) => evs.slice(k + 1).find((x) => x.type === type && (pid == null || x.playerId === pid));
    switch (e.type) {
      case "roll": {
        if (!(e.d1 >= 1 && e.d1 <= 6 && e.d2 >= 1 && e.d2 <= 6 && Number.isInteger(e.d1) && Number.isInteger(e.d2))) f(`bad dice ${e.d1},${e.d2}`);
        if (e.doubles != null && e.doubles !== (e.d1 === e.d2)) f("doubles flag wrong");
        if (e.purpose === "card") { cardRoll = e.d1 + e.d2; ctx.rules.cardRolls++; break; }
        ctx.rules.rolls++;
        dice = e.d1 + e.d2;
        const mv = evs[k + 1]?.type === "move" && evs[k + 1].playerId === e.playerId ? evs[k + 1] : null;
        const wasIn = inW[e.playerId];
        if (!wasIn && mv && mv.kind === "walk" && mv.path.length !== dice) f(`walked ${mv.path.length} after rolling ${dice}`);
        if (!wasIn && e.doubles && turnDoubles === 2) {
          const w = nextOf("wilderness", e.playerId);
          if (!w || w.reason !== "doubles") f("third doubles did not send to 광야");
          if (mv && mv.kind === "walk") f("third doubles still walked");
          ctx.rules.thirdDoubles++;
        }
        if (!wasIn && e.doubles) turnDoubles++;
        if (wasIn && !e.doubles && (tries[e.playerId] || 0) < 2 && mv && mv.kind === "walk") f("left 광야 without doubles before the 3rd try");
        break;
      }
      case "move": {
        if (!Array.isArray(e.path) || !e.path.length || e.path.at(-1) !== e.to) f(`move path/to mismatch ${JSON.stringify(e)}`);
        if (e.kind === "walk" || e.kind === "back") {
          let p = e.from;
          for (const s of e.path) {
            const want = (p + (e.kind === "back" ? N - 1 : 1)) % N;
            if (s !== want) { f(`move path not step by step ${JSON.stringify(e.path)} from ${e.from} (${e.kind})`); break; }
            p = s;
          }
        }
        if (e.kind !== "back" && e.path.includes(0) && !(e.kind === "jump" && e.to === WILDERNESS)) crossings[e.playerId] = (crossings[e.playerId] || 0) + 1;
        if (e.to === 0 && e.kind === "walk") landWalk[e.playerId] = (landWalk[e.playerId] || 0) + 1;
        if (e.to === 0 && e.kind !== "back") landAll[e.playerId] = (landAll[e.playerId] || 0) + 1;
        pos[e.playerId] = e.to;
        if (e.to === WHALE) {
          const w = nextOf("wilderness", e.playerId);
          if (!w || w.reason !== "whale") f("landed on 고래 뱃속 without going to 광야");
          else ctx.rules.whale++;
        }
        if (e.to === WILDERNESS && e.kind === "jump" && !evs.slice(k + 1, k + 2).some((x) => x.type === "wilderness")) f("jumped to 광야 without wilderness event");
        if (SQUARES[e.to]?.type === "tax" && e.kind !== "jump") {
          const t = evs.slice(k + 1).find((x) => (x.type === "pay" && x.reason === "tax" && x.fromId === e.playerId) || (x.type === "debt" && x.playerId === e.playerId));
          if (!t) f("landed on tax square without paying");
          else if (t.amount !== SQUARES[e.to].amount) f(`tax ${t.amount} ≠ ${SQUARES[e.to].amount} at ${e.to}`);
        }
        // landing on someone else's square: rent is charged (or becomes a debt), unless the owner is in 광야
        // with the wildernessRent rule off, the square is mortgaged, or the owner is the mover
        if (isBuyable(e.to) && !(e.kind === "jump" && e.to === WILDERNESS)) {
          const o = owner(e.to);
          const s = cur[e.to];
          const ob = byIdB[o];
          if (o && o !== e.playerId && s && !s.mortgaged && ob && !ob.bankrupt && !evs.slice(k + 1).some((x) => x.type === "bankrupt" || x.type === "trade" || x.type === "kick" || x.type === "forgive")) {
            const end = evs.slice(k + 1).findIndex((x) => (x.type === "move" && x.playerId === e.playerId) || x.type === "turn");
            const seg = end < 0 ? evs.slice(k + 1) : evs.slice(k + 1, k + 1 + end);
            const charged = seg.some((x) => (x.type === "rent" && x.square === e.to) || (x.type === "debt" && x.playerId === e.playerId && x.toId === o));
            const noRentRule = S.wildernessRent === false && inW[o];
            if (noRentRule && charged) f(`rent charged to ${SQUARES[e.to].name} owner in 광야 with wildernessRent off`);
            if (noRentRule) ctx.rules.wildernessNoRent++;
            if (!noRentRule && !charged) f(`landed on owned square ${e.to} (owner ${ob.name}) without rent`);
          }
        }
        break;
      }
      case "salary":
        salaries[e.playerId] = (salaries[e.playerId] || 0) + 1;
        salaryAmt[e.playerId] = (salaryAmt[e.playerId] || 0) + e.amount;
        if (e.amount !== RULES.salary && !(S.doubleSalary && e.amount === 2 * RULES.salary)) f("salary amount " + e.amount);
        if (e.amount === 2 * RULES.salary) ctx.rules.doubleSalary++;
        break;
      case "buy":
        if (e.price !== SQUARES[e.square]?.price) f(`bought ${e.square} for ${e.price}`);
        if (cur[e.square]) f("bought an owned square");
        cur[e.square] = { ownerId: e.playerId, level: 0, mortgaged: false };
        ctx.rules.buys++;
        break;
      case "rent": {
        const own = cur[e.square];
        if (!own) { f(`rent on unowned square ${e.square}`); break; }
        if (own.ownerId !== e.toId) f("rent paid to non-owner");
        if (own.mortgaged) f("rent on mortgaged square");
        if (e.fromId === e.toId) f("rent to self");
        if (S.wildernessRent === false && inW[e.toId]) f("rent to an owner in 광야 with wildernessRent off");
        let exp = expectedRent(curV, e.square, dice);
        if (pendingCard && pendingCard.pid === e.fromId) {
          if (pendingCard.rentTimes && SQUARES[e.square].type === "road") { exp = exp * pendingCard.rentTimes; ctx.rules.rentTimes++; }
          if (pendingCard.diceTimes && SQUARES[e.square].type === "utility") {
            if (cardRoll == null) f("diceTimes card: no roll event with purpose card before the rent");
            exp = cardRoll == null ? null : cardRoll * pendingCard.diceTimes;
            ctx.rules.diceTimes++;
          }
          pendingCard = null;
        }
        if (exp != null && exp !== e.amount) f(`rent on ${e.square} (${SQUARES[e.square].type} lv${own.level}) = ${e.amount}, expected ${exp}`);
        ctx.rules.rents++;
        break;
      }
      case "debt": {
        stepDebt = { playerId: e.playerId, amount: e.amount, toId: e.toId ?? null, fresh: true, idx: k };
        if (pendingCard && pendingCard.pid === e.playerId && e.reason === "rent") {
          // the rent became a debt: same amount rules
          const sqi = pos[e.playerId];
          if (isBuyable(sqi) && cur[sqi]) {
            let exp = expectedRent(curV, sqi, dice);
            if (pendingCard.rentTimes && SQUARES[sqi].type === "road") exp *= pendingCard.rentTimes;
            if (pendingCard.diceTimes && SQUARES[sqi].type === "utility") exp = cardRoll == null ? null : cardRoll * pendingCard.diceTimes;
            if (exp != null && exp !== e.amount) f(`rent debt on ${sqi} = ${e.amount}, expected ${exp}`);
          }
          pendingCard = null;
        }
        break;
      }
      case "pay":
        if (e.reason === "fine" && e.amount !== RULES.wildernessFine) f("fine " + e.amount);
        if (e.reason === "unmortgage") {
          const u = evs.slice(k + 1).find((x) => x.type === "unmortgage" || x.type === "mortgageFee");
          if (u && u.type === "unmortgage" && e.amount !== unmortgageCost(u.square)) f(`unmortgage cost ${e.amount}`);
        }
        if (e.reason === "build") {
          const b = evs.slice(k + 1).find((x) => x.type === "build");
          if (b && e.amount !== GROUPS[SQUARES[b.square].group].build) f(`build cost ${e.amount}`);
        }
        if (!(Number.isSafeInteger(e.amount) && e.amount > 0)) f("pay amount " + e.amount);
        break;
      case "mortgage":
        if (e.amount != null && e.amount !== SQUARES[e.square].mortgage) f("mortgage value " + e.amount);
        if (cur[e.square]) cur[e.square].mortgaged = true;
        break;
      case "unmortgage":
        if (cur[e.square]) cur[e.square].mortgaged = false;
        break;
      case "auctionEnd":
        if (e.winnerId) { if (cur[e.square]) f(`auction sold an owned square ${e.square}`); cur[e.square] = { ownerId: e.winnerId, level: 0, mortgaged: false }; }
        break;
      case "build": {
        const was = cur[e.square]?.level ?? 0;
        if (e.level !== was + 1) f(`build level ${was}→${e.level}`);
        if (sup) {
          if (e.level <= 4) { if (!(sup.house > 0)) f(`built a 기도처 on ${e.square} with no house stock`); sup.house--; }
          else { if (!(sup.hotel > 0)) f(`built a 성전 on ${e.square} with no hotel stock`); sup.hotel--; sup.house += 4; }
        }
        if (cur[e.square]) cur[e.square].level = e.level;
        ctx.rules.builds++;
        break;
      }
      case "sell": {
        const was = cur[e.square]?.level ?? 0;
        const want = (was - e.level) * halfBuild(e.square);
        if (e.amount != null && e.amount !== want) f(`sell refund ${e.amount} for ${was}→${e.level}, expected ${want}`);
        if (e.level >= was) f(`sell level ${was}→${e.level}`);
        // a single sell from a 성전 goes to 4, or lower only when the house stock is short
        if (was === 5 && e.level < 4 && sup && !evs.some((x) => ["bankrupt", "forgive", "kick"].includes(x.type))) {
          if (e.level !== Math.min(4, sup.house)) f(`hotel on ${e.square} sold down to ${e.level} with ${sup.house} houses in stock`);
          ctx.rules.hotelBreakdowns++;
          ctx.unevenOk ||= new Set();
          ctx.unevenOk.add(SQUARES[e.square].group);
        }
        if (sup) {
          if (was === 5) { sup.hotel++; sup.house -= Math.max(0, e.level); }
          else sup.house += was - e.level;
        }
        if (cur[e.square]) cur[e.square].level = e.level;
        break;
      }
      case "card": {
        const cd = CARD_BY_ID[e.cardId];
        if (!cd || cd.deck !== e.deck) { f("unknown card " + e.cardId); break; }
        ctx.rules.cards++;
        const fx = cd.effect;
        const p0 = pos[e.playerId];
        const mv = evs[k + 1]?.type === "move" && evs[k + 1].playerId === e.playerId ? evs[k + 1] : null;
        if (fx.type === "moveTo" && (!mv || mv.to !== fx.to)) f(`card ${e.cardId} should move to ${fx.to}`);
        if (fx.type === "moveBy" && (!mv || (p0 != null && mv.to !== (p0 + fx.steps + N) % N))) f(`card ${e.cardId} moveBy wrong`);
        if (fx.type === "nearest" && p0 != null) {
          const want = nearestOf(fx.kind === "road" ? ROADS : UTILS, p0);
          if (!mv || mv.to !== want) f(`card ${e.cardId} nearest ${fx.kind} from ${p0}: went to ${mv?.to}, expected ${want}`);
          pendingCard = { pid: e.playerId, rentTimes: fx.rentTimes, diceTimes: fx.diceTimes };
          cardRoll = null;
        }
        if (fx.type === "wilderness") { const w = nextOf("wilderness", e.playerId); if (!w || w.reason !== "card") f("wilderness card did not send to 광야"); }
        if (fx.type === "money" && fx.amount > 0) {
          const p = evs[k + 1];
          if (!(p?.type === "pay" && p.toId === e.playerId && p.amount === fx.amount && p.fromId == null)) f(`money card ${e.cardId} not paid`);
        }
        if (fx.type === "percent") {
          const cash = (byIdB[e.playerId]?.cash ?? 0) + (explain(evs.slice(0, k)).delta.get(e.playerId) || 0);
          const want2 = Math.floor((cash * fx.pct) / 100 / 5) * 5;
          const p = evs.slice(k + 1).find((x) => (x.type === "pay" || x.type === "debt") && (x.fromId === e.playerId || x.playerId === e.playerId));
          if (want2 > 0 && (!p || p.amount !== want2)) f(`percent card: paid ${p?.amount}, expected ${want2}`);
        }
        if (fx.type === "freeCard" && (byIdA[e.playerId]?.freeCards || 0) < 1 && !byIdA[e.playerId]?.bankrupt && !evs.slice(k + 1).some((x) => x.type === "trade" || x.type === "leaveWilderness")) f("freeCard not kept");
        break;
      }
      case "trade":
        // money or squares must not leave a player who is in debt (it would shrink what the creditor gets, and in
        // endless mode make the bank's 은혜의 탕감 bigger)
        if (stepDebt && (e.fromId === stepDebt.playerId || e.toId === stepDebt.playerId)) {
          const isFrom = e.fromId === stepDebt.playerId;
          const out = isFrom ? e.give || {} : e.get || {};
          const inn = isFrom ? e.get || {} : e.give || {};
          const val = (side) => (side.money || 0) + (side.squares || []).reduce((a, i) => a + (cur[i] && !cur[i].mortgaged ? SQUARES[i].mortgage : 0), 0);
          const net = val(inn) - val(out);
          ctx.rules.tradesInDebt = (ctx.rules.tradesInDebt || 0) + 1;
          if (net < 0) f(`ENGINE: trade ${isFrom ? "proposed by" : "answered by"} the debtor went through during the debt and took ${-net} of raisable value away (money ${out.money || 0}, squares ${JSON.stringify(out.squares || [])}) [debt ${stepDebt.amount}]`);
        }
        for (const i of [...(e.give?.squares || []), ...(e.get?.squares || [])]) {
          const q = SQUARES[i];
          if (q.type === "property" && GROUP_SQUARES[q.group].some((j) => cur[j]?.level > 0)) f(`traded square ${i} from a group with buildings`);
          if (!cur[i]) f(`traded unowned square ${i}`);
          else if (after.squares[i] && after.squares[i].mortgaged !== cur[i].mortgaged && !evs.slice(k + 1).some((x) => ["mortgageFee", "unmortgage", "mortgage", "forgive", "bankrupt", "kick"].includes(x.type))) f(`trade changed mortgage of ${i}`);
          // a mortgaged square received → the receiver owes a mortgage-fee choice
          if (cur[i]?.mortgaged && after.squares[i]?.mortgaged && after.phase === "playing") {
            const recv = e.give?.squares?.includes(i) ? e.toId : e.fromId;
            if (after.squares[i].ownerId === recv && !(after.mortgageFees || []).some((x) => x.playerId === recv && x.square === i) && !evs.slice(k + 1).some((x) => x.type === "mortgageFee" && x.square === i))
              f(`received mortgaged square ${i} by trade without a mortgage-fee choice`);
          }
        }
        for (const i of e.give?.squares || []) if (cur[i]) cur[i].ownerId = e.toId;
        for (const i of e.get?.squares || []) if (cur[i]) cur[i].ownerId = e.fromId;
        for (const i of e.give?.squares || []) if (after.squares[i] && after.squares[i].ownerId !== e.toId && !evs.slice(k + 1).some((x) => x.type === "bankrupt" || x.type === "kick")) f(`traded square ${i} not with receiver`);
        for (const i of e.get?.squares || []) if (after.squares[i] && after.squares[i].ownerId !== e.fromId && !evs.slice(k + 1).some((x) => x.type === "bankrupt" || x.type === "kick")) f(`traded square ${i} not with proposer`);
        break;
      case "mortgageFee": {
        ctx.rules.mortgageFees++;
        const want = e.lift ? unmortgageCost(e.square) : mortgageFeeOf(e.square);
        if (e.amount != null && e.amount !== want) f(`mortgageFee ${e.lift ? "lift" : "fee"} on ${e.square} = ${e.amount}, expected ${want}`);
        if (e.lift) { ctx.rules.feeLifts++; if (cur[e.square]) cur[e.square].mortgaged = false; }
        const later = evs.slice(k + 1).some((x) => ["bankrupt", "forgive", "trade", "kick", "mortgage", "unmortgage"].includes(x.type) && (x.square == null || x.square === e.square));
        if (!later && after.squares[e.square]) {
          if (!!after.squares[e.square].mortgaged === !!e.lift) f(`mortgageFee lift=${e.lift} left square ${e.square} mortgaged=${after.squares[e.square].mortgaged}`);
        }
        break;
      }
      case "bankrupt": {
        ctx.rules.bankrupts++;
        const wasM = Object.fromEntries((e.squares || []).map((i) => [i, !!cur[i]?.mortgaged])); // as of this event (a bot may mortgage earlier in the step)
        for (const i of e.squares || []) { if (e.toId && cur[i]) { cur[i].ownerId = e.toId; cur[i].level = 0; } else delete cur[i]; }
        if (S.mode === "endless" && !evs.some((x) => x.type === "kick" && x.playerId === e.playerId)) f("bankruptcy in endless mode");
        const later = evs.slice(k + 1).some((x) => x.type === "bankrupt" || x.type === "trade" || x.type === "auctionEnd");
        if (later || after.phase === "lobby") break; // lobby: the game ended and was restarted in the same call
        for (const i of e.squares || []) {
          const a = after.squares[i];
          if (e.toId) {
            if (!a || a.ownerId !== e.toId) f(`bankrupt square ${i} did not go to creditor`);
            else if (a.mortgaged !== wasM[i] && !evs.slice(k + 1).some((x) => (x.type === "mortgageFee" || x.type === "mortgage" || x.type === "unmortgage") && x.square === i)) f(`bankrupt square ${i} mortgage changed`);
            else if (a.level) f(`bankrupt square ${i} kept buildings`);
            if (a && a.mortgaged && after.phase === "playing" && !(after.mortgageFees || []).some((x) => x.playerId === e.toId && x.square === i) && !evs.slice(k + 1).some((x) => x.type === "mortgageFee" && x.square === i)) f(`received mortgaged square ${i} by bankruptcy without a mortgage-fee choice`);
          } else if (a) f(`bankrupt-to-bank square ${i} still owned`);
        }
        // bankrupt to the bank with auctions on: squares go to the auction queue
        if (!e.toId && S.auction && (e.squares || []).length && after.phase === "playing" && S.mode !== "endless") {
          const queued = (after.auction && e.squares.includes(after.auction.square)) || (after.auctionQueue || 0) > 0;
          if (!queued) f("bankrupt-to-bank squares were not put up for auction");
          else ctx.rules.bankAuctions++;
        }
        const bp = byIdB[e.playerId];
        if (bp) {
          const ownedBefore = Object.entries(before.squares).filter(([, s]) => s.ownerId === e.playerId).map(([i]) => Number(i)).sort((x, y) => x - y);
          const listed = [...(e.squares || [])].sort((x, y) => x - y);
          if (JSON.stringify(ownedBefore) !== JSON.stringify(listed) && !evs.slice(0, k).some((x) => x.type === "trade" || x.type === "auctionEnd" || x.type === "buy")) f(`bankrupt squares ${listed} vs owned ${ownedBefore}`);
          if (e.toId && bp.freeCards && byIdA[e.toId] && byIdA[e.toId].freeCards < (byIdB[e.toId]?.freeCards || 0) + bp.freeCards && !evs.slice(k + 1).some((x) => x.type === "card" || x.type === "trade" || x.type === "leaveWilderness")) f("creditor did not get the 구원의 손길 cards");
        }
        break;
      }
      case "forgive": {
        ctx.rules.forgives++;
        if (S.mode !== "endless") f("forgive event in classic mode");
        const d = stepDebt;
        stepDebt = null;
        forgivenSum[e.playerId] = (forgivenSum[e.playerId] || 0) + e.amount;
        if (!d || d.playerId !== e.playerId) { if (!c.botActed) f("forgive without a debt of that player"); break; }
        if ((e.toId ?? null) !== (d.toId ?? null)) f(`forgive creditor ${e.toId} vs debt creditor ${d.toId}`);
        const p = byIdB[e.playerId];
        // a debt that arose inside this step: cash/squares at that moment are not visible, only bound the bank part
        if (d.fresh) { if (!(e.amount > 0 && e.amount <= d.amount)) f(`forgive bank part ${e.amount} for an in-step debt of ${d.amount}`); }
        // what the debtor could raise at the moment of the forgive (an AI step earlier in the call may have changed it)
        // (the forgive itself first sells, mortgages and pays everything: walk back over those events)
        let j = k;
        while (j > 0 && (((evs[j - 1].type === "sell" || evs[j - 1].type === "mortgage") && evs[j - 1].playerId === e.playerId) || (evs[j - 1].type === "pay" && ((evs[j - 1].fromId === e.playerId && evs[j - 1].reason === "debt") || evs[j - 1].reason === "forgive")))) j--;
        const paid = evs.slice(j, k).filter((x) => x.type === "pay" && x.fromId === e.playerId).reduce((a, x) => a + x.amount, 0);
        const cashNow = p.cash + (explain(evs.slice(0, k)).delta.get(e.playerId) || 0);
        const can = d.fresh ? d.amount - e.amount : cashNow + paid + raisable({ squares: cur }, e.playerId);
        if (!(can < d.amount)) f(`forgive granted although ${p.name} could raise ${can} ≥ ${d.amount}`);
        if (e.amount !== d.amount - can) f(`forgive bank part ${e.amount}, expected ${d.amount} − ${can} = ${d.amount - can}`);
        const pa = byIdA[e.playerId];
        const later = evs.slice(k + 1).some((x) => x.toId === e.playerId || (x.type === "salary" && x.playerId === e.playerId) || ["trade", "mortgageFee", "buy", "unmortgage", "build"].includes(x.type));
        if (!later) {
          if (pa.cash !== 0) f(`after forgive ${pa.name} has cash ${pa.cash}, expected 0`);
          for (const [i, s] of Object.entries(after.squares)) {
            if (s.ownerId !== e.playerId) continue;
            if (!s.mortgaged) f(`after forgive square ${i} of ${pa.name} is not mortgaged`);
            if (s.level) f(`after forgive square ${i} of ${pa.name} still has buildings`);
          }
        }
        if (pa.bankrupt && !evs.slice(k + 1).some((x) => x.type === "kick" && x.playerId === e.playerId)) f("forgiven player is out");
        for (const q of Object.values(cur)) if (q.ownerId === e.playerId) { q.level = 0; q.mortgaged = true; }
        const fsum = evs.filter((x) => x.type === "forgive" && x.playerId === e.playerId).reduce((a, x) => a + x.amount, 0);
        if (pa.forgiven != null && p.forgiven != null && pa.forgiven - p.forgiven !== fsum) f(`forgiven grew ${pa.forgiven - p.forgiven}, forgive events say ${fsum}`);
        // the creditor got the whole debt: debtor's money + the bank's part
        if (d.toId) {
          const toCred = evs.slice(d.idx + 1, k).filter((x) => (x.type === "pay" || x.type === "rent") && x.toId === d.toId && x.fromId === e.playerId).reduce((s, x) => s + x.amount, 0);
          const bankPart = e.amount;
          if (toCred + bankPart !== d.amount) f(`forgive: creditor got ${toCred} + bank ${bankPart}, debt was ${d.amount}`);
        }
        break;
      }
      case "wilderness":
        inW[e.playerId] = true;
        if (after.turn?.playerId === e.playerId && after.turn.stage === "roll" && !evs.slice(k + 1).some((x) => x.type === "turn")) f("extra roll after being sent to 광야");
        break;
      case "leaveWilderness":
        inW[e.playerId] = false;
        break;
      case "kick":
        ctx.kicked.add(e.playerId);
        if (S.mode === "endless") for (const [i, q] of Object.entries(cur)) if (q.ownerId === e.playerId && !evs.slice(k + 1).some((x) => x.type === "bankrupt" && x.playerId === e.playerId)) delete cur[i];
        break;
      case "rejoin":
        ctx.rules.rejoins++;
        break;
      case "turn": {
        const liveA = after.players.filter((p) => !p.bankrupt || evs.slice(k).some((x) => (x.type === "bankrupt" || x.type === "kick") && x.playerId === p.id)).sort((a, b) => a.seat - b.seat);
        const prev = byIdA[turnPid];
        if (prev && round != null) {
          const nxt = liveA.find((p) => p.seat > prev.seat);
          const want = nxt || liveA[0];
          const wantRound = nxt ? round : round + 1;
          if (want && e.playerId !== want.id) f(`turn went to seat ${byIdA[e.playerId]?.seat}, expected seat ${want.seat} after ${prev.seat}`);
          if (e.round !== wantRound) f(`round ${e.round}, expected ${wantRound}`);
        }
        turnPid = e.playerId;
        round = e.round;
        turnDoubles = 0;
        break;
      }
      default:
        break;
    }
  }
  // salary: 200 per pass/landing on 새벽 기도; with doubleSalary a landing pays 400 in total
  for (const pid of new Set([...Object.keys(crossings), ...Object.keys(salaries)])) {
    const C = crossings[pid] || 0;
    const amt = salaryAmt[pid] || 0;
    if (!S.doubleSalary) {
      if (C !== (salaries[pid] || 0)) f(`passed 새벽 기도 ${C}× but got salary ${salaries[pid] || 0}×`);
    } else {
      const lo = RULES.salary * (C + (landWalk[pid] || 0));
      const hi = RULES.salary * (C + (landAll[pid] || 0));
      if (amt < lo || amt > hi || amt % RULES.salary) f(`doubleSalary: got ${amt} for ${C} passes, ${landWalk[pid] || 0} dice landings, ${landAll[pid] || 0} landings`);
    }
  }
  if (sup && after.supply && !evs.some((x) => x.type === "kick" || x.type === "bankrupt" || x.type === "forgive")) {
    if (sup.house !== after.supply.house || sup.hotel !== after.supply.hotel) f(`supply from events ${JSON.stringify(sup)} vs view ${JSON.stringify(after.supply)}`);
  }
  const lastRoll = evs.filter((x) => x.type === "roll" && x.purpose !== "card").at(-1);
  if (lastRoll && !lastRoll.doubles && after.phase === "playing" && after.turn?.playerId === lastRoll.playerId && after.turn.stage === "roll" && !evs.some((x) => x.type === "turn" && x.id > lastRoll.id)) f("extra roll without doubles");
}

// ---------- one step ----------
export function checkStep(c, ctx, fails) {
  const { before, after, res, body } = c;
  const pre = fails.length;
  if (c.botActed) ctx.rules.botSteps++;
  if (after.v < before.v) fails.push("v went down");
  const newEvents = after.events.filter((e) => e.id > ctx.lastEventId);
  if (newEvents.length && after.v === before.v) fails.push(`events ${newEvents.map((e) => e.type)} without v bump`);
  const timeEffect = (before.auction && c.now >= before.auction.endsAt) || c.botActed;
  if (res.error) {
    if (typeof res.error !== "string" || !/[가-힣]/.test(res.error)) fails.push("error not Korean: " + res.error);
    if (!timeEffect && after.v !== before.v) fails.push(`error "${res.error}" (${body.action}) but v changed`);
    ctx.errors++;
  }
  // pause: game actions refused with the save message; nothing moves while paused
  if (before.paused && after.paused) {
    if (GAME_ACTIONS.includes(body.action)) {
      if (!res.error) fails.push(`${body.action} accepted while paused`);
      else { ctx.rules.pausedRefused++; if (!PAUSED_MSG.test(res.error)) fails.push(`paused refusal message "${res.error}" does not say the game is saved`); }
    }
    const moved = newEvents.filter((e) => !["emote", "auto", "rejoin", "join", "pause", "kick", "leave"].includes(e.type) && !(e.type === "claimHost"));
    if (moved.length) fails.push(`game moved while paused: ${moved.map((e) => e.type)} [${body.action}]`);
    if (c.botActed) fails.push("a server bot acted while paused");
  }
  if (body.action === "pause" && !res.error && !after.paused) fails.push("pause accepted but view.paused is null");
  if (body.action === "resume" && !res.error && after.paused) fails.push("resume accepted but still paused");
  if (body.action === "pause" && !res.error && before.hostId !== body.playerId) fails.push("non-host paused the game");
  if (body.action === "resume" && !res.error && before.hostId !== body.playerId) fails.push("non-host resumed the game");
  // endless: bankrupt is refused; forgive is accepted exactly when the debtor can't raise the amount
  const endless = after.settings?.mode === "endless";
  if (endless && body.action === "bankrupt" && !res.error) fails.push("bankrupt accepted in endless mode");
  if (!endless && body.action === "forgive" && !res.error) fails.push("forgive accepted in classic mode");
  if (endless && body.action === "forgive" && before.debt && before.debt.playerId === body.playerId && !before.paused && !c.botActed) {
    const p = before.players.find((x) => x.id === body.playerId);
    const can = p.cash + raisable(before, p.id);
    if (res.error && can < before.debt.amount && !(before.mortgageFees || []).length) fails.push(`forgive refused ("${res.error}") although ${p.name} can raise only ${can} < ${before.debt.amount}`);
    if (res.error && can >= before.debt.amount) ctx.rules.forgiveRefusedOk++;
    if (!res.error && can >= before.debt.amount) fails.push(`forgive accepted although ${p.name} can raise ${can} ≥ ${before.debt.amount}`);
  }
  // pending mortgage fees block roll / endTurn / build / proposeTrade for that player
  if (["roll", "endTurn", "build", "proposeTrade"].includes(body.action) && !res.error && !c.botActed && (before.mortgageFees || []).some((x) => x.playerId === body.playerId)) fails.push(`${body.action} accepted with a pending mortgage fee`);
  // PIN rejoin
  if (c.kind === "rejoin") {
    if (c.expectError && !res.error) fails.push("rejoin with a wrong PIN accepted");
    if (c.expectError && res.error) ctx.rules.pinRefused++;
    if (!c.expectError && res.error && !/분|잠시|10/.test(res.error)) fails.push(`rejoin with the right PIN refused: ${res.error}`);
    if (!c.expectError && !res.error) {
      if (!res.player || res.player.id !== c.rejoinOf) fails.push("rejoin returned another seat");
      else if (res.player.token === c.oldToken) fails.push("rejoin kept the old token (old device not kicked)");
      else ctx.tokens.push(res.player.token);
    }
  }
  if (c.kind !== "rejoin" && body.action === "addBot" && !res.error && after.phase !== "lobby") fails.push("addBot accepted in game");
  // money accounting, rules from events
  const gap = newEvents.length && Number.isFinite(ctx.lastEventId) && newEvents[0].id !== ctx.lastEventId + 1;
  // a game that ended inside this call (a bot step) and was restarted by the action: money is reset, nothing to explain
  const restarted = before.phase === "playing" && after.phase === "lobby";
  if (gap) ctx.unverifiable++;
  else if (restarted) ctx.rules.restartedInCall = (ctx.rules.restartedInCall || 0) + 1;
  else {
    checkRules(newEvents, before, after, ctx, fails, c);
    const { delta, bankNet, potDelta } = explain(newEvents);
    let mismatch = false;
    for (const p of after.players) {
      const b = before.players.find((x) => x.id === p.id);
      if (!b) continue;
      const got = p.cash - b.cash;
      const exp = delta.get(p.id) || 0;
      if (got !== exp) { mismatch = true; fails.push(`cash of ${p.name} changed ${got}, events explain ${exp} [${body.action}] ${JSON.stringify(newEvents.filter((e) => /pay|rent|salary|buy|bankrupt|trade|auction|sell|mortgage|build|debt|forgive/.test(e.type))).slice(0, 600)}`); }
    }
    const totalGot = sumCash(after) + after.pot - (sumCash(before) + before.pot);
    const potGot = after.pot - before.pot;
    if (!mismatch && totalGot !== bankNet) fails.push(`system money changed ${totalGot}, bank flows in events ${bankNet} [${body.action}]`);
    if (potGot !== potDelta) fails.push(`pot changed ${before.pot}→${after.pot}, events explain ${potDelta} [${body.action}]`);
    if (!after.settings.pot && potGot !== 0) fails.push("pot moved with rule off");
  }
  if (newEvents.length) ctx.lastEventId = newEvents.at(-1).id;
  checkView(after, ctx, fails);
  if (fails.length > pre && ctx.samples.length < 8) ctx.samples.push({ seed: ctx.seed, step: c.step, kind: c.kind, body: { ...body, token: undefined }, err: res.error, fails: fails.slice(pre, pre + 4) });
}

// onStep handler factory: sets up token tracking and calls checkStep.
export function stepChecker(ctx, fails) {
  return (c) => {
    if (!ctx.tokens.length) {
      ctx.tokens = c.state.players.map((p) => p.token).filter(Boolean);
      ctx.lastEventId = Math.max(-1, ...c.before.events.map((e) => e.id));
    }
    checkStep(c, ctx, fails);
  };
}

// JSON round trip (state is stored as jsonb): nothing non-finite, and the view is identical before and after.
export function roundTripChecker(E, ctx, fails, viewerOf) {
  return (oldState, newState, now) => {
    if (!ctx.light || (ctx.rtN = (ctx.rtN || 0) + 1) % 10 === 0) {
      const bad = [];
      (function walk(o, p) {
        if (bad.length > 3) return;
        if (typeof o === "number") { if (!Number.isFinite(o)) bad.push(p); return; }
        if (o === undefined) return;
        if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) walk(v, p + "." + k);
      })(oldState, "state");
      if (bad.length) fails.push("state has non-finite numbers (lost in jsonb): " + bad.join(", "));
    }
    const id = viewerOf ? viewerOf(newState) : newState.hostId;
    const a = JSON.stringify(E.viewFor(oldState, id, now));
    const b = JSON.stringify(E.viewFor(newState, id, now));
    if (a !== b) fails.push("view differs after a JSON round trip of the state");
  };
}

// ---------- endless-mode tracking: economy per round, loops, stuck tables ----------
export const CHECKPOINTS = [1, 10, 30, 60, 120, 250, 500, 750, 1000, 1250, 1500, 2000];
function fnv(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36) + ":" + str.length;
}
export function endlessTracker(ctx, fails) {
  const T = { lastRound: null, seen: new Map(), lastTurnStep: 0, idleRun: 0, maxIdleRun: 0, rounds: 0, econ: {}, lastKey: null, maxCash: 0 };
  const f = (m) => { if (fails.length < 400) fails.push(m); };
  T.onStep = (c) => {
    const v = c.after;
    if (v.phase !== "playing") return;
    // nobody able to act (outside an auction/pause, where waiting is normal)
    if (c.kind === "idle" && !c.before.auction && !c.before.paused) { T.idleRun++; T.maxIdleRun = Math.max(T.maxIdleRun, T.idleRun); if (T.idleRun === 30) f(`stuck: nobody had a move for 30 steps (stage ${v.turn?.stage}, debt ${!!v.debt}, fees ${(v.mortgageFees || []).length})`); }
    else if (c.kind !== "idle") T.idleRun = 0;
    const key = v.turn ? v.turn.playerId + "|" + v.turn.round : null;
    if (key !== T.lastKey) {
      T.lastKey = key;
      T.lastTurnStep = c.step;
      // a full snapshot at every turn start (without the round number): the same table three times = a loop
      const snap = fnv(JSON.stringify([v.turn?.playerId, v.turn?.stage, v.players.map((p) => [p.cash, p.pos, p.inWilderness, p.wildernessTries, p.freeCards, p.bankrupt, p.forgiven]), v.squares, v.pot, v.supply]));
      const n = (T.seen.get(snap) || 0) + 1;
      T.seen.set(snap, n);
      if (n === 3) f(`loop: the same table state came back 3 times (round ${v.turn?.round})`);
    } else if (c.step - T.lastTurnStep === 4000 && !v.paused) f(`stuck: no turn change for 4000 steps (stage ${v.turn?.stage}, round ${v.turn?.round})`);
  };
  T.onRound = (v) => {
    const r = v.turn.round;
    if (T.lastRound != null && r !== T.lastRound + 1) f(`round counter jumped ${T.lastRound} → ${r}`);
    T.lastRound = r;
    T.rounds = r;
    const live = v.players.filter((p) => !p.bankrupt);
    const owned = Object.values(v.squares);
    const cash = live.reduce((s, p) => s + p.cash, 0);
    const mort = owned.filter((s) => s.mortgaged).length;
    const { houses, hotels } = builtCounts(v);
    const forgiven = v.players.reduce((s, p) => s + (p.forgiven || 0), 0);
    for (const p of live) {
      if (!Number.isFinite(p.cash) || p.cash > 1e9) f(`economy: ${p.name} cash ${p.cash} in round ${r}`);
      T.maxCash = Math.max(T.maxCash, p.cash);
    }
    if (!Number.isFinite(cash) || !Number.isFinite(forgiven)) f(`economy: non-finite totals in round ${r}`);
    if (CHECKPOINTS.includes(r)) {
      T.econ[r] = { cashPerPlayer: cash / live.length, mortgagedShare: owned.length ? mort / owned.length : 0, owned: owned.length, houses, hotels, forgivenPerPlayer: forgiven / v.players.length, maxCash: Math.max(...live.map((p) => p.cash)), zeroCash: live.filter((p) => p.cash === 0).length / live.length };
    }
  };
  return T;
}

// Merge per-game economy checkpoints into running sums: acc[r] = {n, sums...}
export function addEcon(acc, econ) {
  for (const [r, e] of Object.entries(econ)) {
    const a = (acc[r] ||= { n: 0 });
    a.n++;
    for (const [k, x] of Object.entries(e)) a[k] = (a[k] || 0) + x;
  }
  return acc;
}
export function econTable(acc) {
  const rows = Object.keys(acc).map(Number).sort((a, b) => a - b).map((r) => {
    const a = acc[r];
    const m = (k) => a[k] / a.n;
    return `| ${r} | ${a.n} | ${Math.round(m("cashPerPlayer"))} | ${Math.round(m("maxCash"))} | ${(100 * m("mortgagedShare")).toFixed(1)}% | ${m("owned").toFixed(1)} | ${m("houses").toFixed(1)} | ${m("hotels").toFixed(2)} | ${Math.round(m("forgivenPerPlayer"))} | ${(100 * m("zeroCash")).toFixed(1)}% |`;
  });
  return ["| round | games | cash/player | richest | mortgaged | owned sq | 기도처 | 성전 | forgiven/player | at 0 cash |", "|---|---|---|---|---|---|---|---|---|---|", ...rows].join("\n");
}

// Run one game with every check on. opts = runGameWith opts (+ endless tracking when settings.mode is endless).
// Engine bugs already reported in tests/README.md ("Bugs found"). runChecked returns their messages in `known`
// instead of `fails`, so the node tests stay green while the bug is open (a todo test tracks it); the mass runner
// (worker.mjs) counts them as failures. STRICT_KNOWN=1 makes them ordinary failures everywhere.
export const KNOWN_BUGS = [
  // (empty: README bug 4, a debtor giving value away by trade, was fixed in the engine)
];
export function runChecked(E, runGameWith, opts, ctxExtra = {}) {
  const ctx = newCtx(opts.seed, ctxExtra);
  const fails = [];
  const check = stepChecker(ctx, fails);
  const endless = opts.settings?.mode === "endless";
  const T = endless || opts.track ? endlessTracker(ctx, fails) : null;
  let crash = null;
  let out = null;
  try {
    out = runGameWith(E, {
      ...opts,
      onStep: (c) => { check(c); if (T) T.onStep(c); if (opts.onStep) opts.onStep(c); },
      onRound: (v, st) => { if (T) T.onRound(v); if (opts.onRound) opts.onRound(v, st); },
      onRoundTrip: roundTripChecker(E, ctx, fails),
    });
  } catch (e) {
    crash = `${e.message} | ${(e.stack || "").split("\n").slice(1, 3).join(" | ")}`;
  }
  const isKnown = (m) => !process.env.STRICT_KNOWN && KNOWN_BUGS.some((b) => b.re.test(m));
  return { out, ctx, fails: fails.filter((m) => !isKnown(m)), known: fails.filter(isKnown), crash, tracker: T };
}

// ---------- game plans (shared by the tests and the mass simulator) ----------
// Settings combinations cycle with the game index; player counts 2–8 cycle fastest.
export const CLASSIC_COMBOS = [];
for (const auction of [true, false])
  for (const pot of [false, true])
    for (const evenBuild of [true, false])
      for (const roundLimit of [0, 10, 20, 30])
        for (const doubleSalary of [false, true])
          for (const wildernessRent of [true, false])
            for (const startMoney of [1600, 1000, 3000]) CLASSIC_COMBOS.push({ mode: "classic", auction, pot, evenBuild, roundLimit, doubleSalary, wildernessRent, startMoney });
export const ENDLESS_COMBOS = [];
for (const auction of [true, false])
  for (const pot of [false, true])
    for (const evenBuild of [true, false])
      for (const doubleSalary of [false, true])
        for (const wildernessRent of [true, false])
          for (const startMoney of [1600, 1000, 3000]) ENDLESS_COMBOS.push({ mode: "endless", auction, pot, evenBuild, doubleSalary, wildernessRent, startMoney, roundLimit: 0 });

// classic game #g: players 2–8, every settings combo, some tables with server bots, auto-play, saves, rejoins
export function classicGameOpts(g, { seedBase = 1000, maxSteps = 30000 } = {}) {
  const players = 2 + (g % 7);
  const settings = CLASSIC_COMBOS[Math.floor(g / 7) % CLASSIC_COMBOS.length];
  const bots = g % 5 === 0 ? Math.floor(players / 2) : 0;
  return {
    players, seed: seedBase + g, settings, bots, maxSteps, track: true,
    pauseRate: 0.0015, roundTripRate: 0.003, rejoinRate: 0.0008, autoRate: g % 3 === 0 ? 0.0015 : 0,
  };
}
// endless game #g, played until `rounds` rounds (then the host ends it)
export function endlessGameOpts(g, { rounds = 120, seedBase = 50000 } = {}) {
  const players = 2 + (g % 7);
  const settings = { ...ENDLESS_COMBOS[Math.floor(g / 7) % ENDLESS_COMBOS.length] };
  if (g % 8 === 7) settings.roundLimit = 30; // the round limit still ends an endless game
  const bots = g % 4 === 0 ? Math.floor(players / 2) : 0;
  return {
    players, seed: seedBase + g, settings, bots, maxRounds: rounds, maxSteps: rounds * players * 60 + 2000,
    pauseRate: 0.001, roundTripRate: 0.002, rejoinRate: 0.0005, autoRate: g % 3 === 0 ? 0.001 : 0, rareRate: 0.0002,
  };
}
// multi-day endless game #g: 1000+ rounds, a "day" every 15–60 rounds (save, 1–3 days away, new phones, auto-play)
export function multiDayOpts(g, { rounds = 1500, seedBase = 90000 } = {}) {
  const players = 3 + (g % 6);
  const settings = { ...ENDLESS_COMBOS[(g * 5) % ENDLESS_COMBOS.length] };
  return {
    players, seed: seedBase + g, settings, bots: g % 3 === 1 ? 1 : 0, maxRounds: rounds, maxSteps: rounds * players * 60,
    days: { every: [15, 60] }, pauseRate: 0.0003, roundTripRate: 0.0005, rejoinRate: 0.0001, autoRate: 0.0003, rareRate: 0,
  };
}
// the fake clock start used by setupGame for a seed (to measure how many days a game spanned)
export const startOf = (seed) => 1_780_000_000_000 + (seed % 100000) * 1000;
