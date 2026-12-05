// Seeded bot games against server/engine.js with invariants checked after EVERY action.
// Run: node --test tests/sim.test.mjs        (default ~1–3 min)
//      SIM_GAMES=20000 node --test tests/sim.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { SQUARES, GROUPS, RULES, DECKS, ROAD_RENT, UTILITY_MULT } from "../server/board.js";
import * as BOTS from "./bots.mjs";
import { runGameWith, GROUP_SQUARES, mulberry32, setupGame, unmortgageCost } from "./bots.mjs";

const E = await import("../server/engine.js");

const GAMES = Number(process.env.SIM_GAMES || 1500);
const MAX_STEPS = Number(process.env.SIM_MAX_STEPS || 25000);
const TOTAL_CARDS = DECKS.grace.cards.length + DECKS.word.cards.length;
const isBuyable = (i) => ["property", "road", "utility"].includes(SQUARES[i]?.type);

// ---------- money accounting from events ----------
// Returns {delta: Map(playerId → explained cash change), bankNet: money that entered (+) / left (−) the
// players+pot system, potDelta: explained pot change, unknown: [events we could not account]}.
// Explicit money events: salary, buy, rent, pay. Implicit ones (no pay event of their own in the contract):
// sell (+half build cost), mortgage (+mortgage value). For build/unmortgage/auction/trade the contract has pay
// reasons; if the engine emits a matching `pay` we use it, otherwise we use the implied amount.
export function explain(events, before, settings) {
  const delta = new Map();
  const add = (id, n) => { if (id != null) delta.set(id, (delta.get(id) || 0) + n); };
  let bankNet = 0;
  let potDelta = 0;
  const unknown = [];
  const payReasons = new Set(events.filter((e) => e.type === "pay").map((e) => e.reason));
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
      case "sell": {
        if (!payReasons.has("sell")) {
          // the event carries the refund (a bankruptcy sells every level at once); else one level's refund
          const refund = e.amount ?? Math.floor(GROUPS[SQUARES[e.square].group].build * RULES.sellRate);
          add(e.playerId, refund); bankNet += refund;
        }
        break;
      }
      case "mortgage": {
        if (!payReasons.has("mortgage")) { const m = e.amount ?? SQUARES[e.square].mortgage; add(e.playerId, m); bankNet += m; }
        break;
      }
      case "unmortgage": {
        if (!payReasons.has("unmortgage")) { const c = Math.ceil(SQUARES[e.square].mortgage * RULES.unmortgageRate); add(e.playerId, -c); bankNet -= c; }
        break;
      }
      case "build": {
        if (!payReasons.has("build")) { const c = GROUPS[SQUARES[e.square].group].build; add(e.playerId, -c); bankNet -= c; }
        break;
      }
      case "auctionEnd": {
        if (e.winnerId && !payReasons.has("auction")) { add(e.winnerId, -e.amount); bankNet -= e.amount; }
        break;
      }
      case "trade": {
        if (!payReasons.has("trade")) {
          add(e.fromId, -(e.give?.money || 0) + (e.get?.money || 0));
          add(e.toId, (e.give?.money || 0) - (e.get?.money || 0));
        }
        break;
      }
      default: break;
    }
  }
  return { delta, bankNet, potDelta, unknown };
}

const sumCash = (v) => v.players.reduce((s, p) => s + p.cash, 0);

// Our own net worth (contract: cash + square prices (mortgaged → mortgage value) + building costs)
function worthOf(view, pid) {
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

// ---------- invariants ----------
function checkView(v, ctx, fails) {
  const f = (msg) => fails.push(msg);
  const ids = new Set(v.players.map((p) => p.id));
  const byId = Object.fromEntries(v.players.map((p) => [p.id, p]));
  // no secrets
  const js = JSON.stringify(v);
  for (const tok of ctx.tokens) if (tok && js.includes(tok)) f("view leaks a player token");
  for (const p of v.players) if ("token" in p) f("view player has a token field");
  if (typeof v.decks?.grace !== "number" || typeof v.decks?.word !== "number") f("decks must be counts, got " + JSON.stringify(v.decks));
  if (v.deck || v.state || v.order) f("view has extra secret-looking field");
  // cards: deck counts + held cards = all cards
  const held = v.players.reduce((s, p) => s + (p.freeCards || 0), 0);
  if (v.decks.grace + v.decks.word + held !== TOTAL_CARDS) f(`card count ${v.decks.grace}+${v.decks.word}+held ${held} ≠ ${TOTAL_CARDS}`);
  // players
  for (const p of v.players) {
    if (!Number.isInteger(p.cash)) f(`cash not integer: ${p.name} ${p.cash}`);
    if (p.cash < 0 && !(v.debt && v.debt.playerId === p.id)) f(`negative cash ${p.name} ${p.cash}`);
    if (!(p.pos >= 0 && p.pos < 36)) f(`bad pos ${p.pos}`);
    if (p.freeCards < 0) f("negative freeCards");
    if (p.bankrupt && p.freeCards) f(`bankrupt ${p.name} holds cards`);
    if (p.inWilderness && p.pos !== 9 && !p.bankrupt) f(`${p.name} inWilderness but pos ${p.pos}`);
  }
  // squares
  const groupLv = {};
  for (const [k, s] of Object.entries(v.squares)) {
    const i = Number(k);
    if (!isBuyable(i)) { f(`square ${i} (${SQUARES[i]?.type}) has an owner`); continue; }
    const o = byId[s.ownerId];
    if (!o) f(`square ${i} owner ${s.ownerId} not a player`);
    else if (o.bankrupt) f(`square ${i} owned by bankrupt ${o.name}`);
    if (!Number.isInteger(s.level || 0) || s.level < 0 || s.level > 5) f(`square ${i} level ${s.level}`);
    if (SQUARES[i].type !== "property" && s.level) f(`non-property ${i} has level ${s.level}`);
    if (s.mortgaged && s.level) f(`mortgaged ${i} has level ${s.level}`);
  }
  for (const [g, sqs] of Object.entries(GROUP_SQUARES)) {
    const lv = sqs.map((i) => v.squares[i]?.level || 0);
    const anyBuilt = lv.some((x) => x > 0);
    if (anyBuilt) {
      const owners = new Set(sqs.map((i) => v.squares[i]?.ownerId));
      if (owners.size !== 1 || owners.has(undefined)) f(`group ${g} has buildings but is not one owner's`);
      if (sqs.some((i) => v.squares[i]?.mortgaged)) f(`group ${g} has buildings and a mortgaged square`);
      if (v.settings.evenBuild !== false && Math.max(...lv) - Math.min(...lv) > 1) f(`group ${g} uneven ${lv}`);
    }
    groupLv[g] = lv;
  }
  if (!v.settings.pot && v.pot !== 0) f(`pot ${v.pot} with pot rule off`);
  if (v.pot < 0) f("negative pot");
  // turn
  if (v.phase === "playing") {
    if (!v.turn) f("playing without turn");
    else {
      const tp = byId[v.turn.playerId];
      if (!tp) f("turn player missing");
      else if (tp.bankrupt) f("turn player is bankrupt");
      if (!["roll", "buy", "auction", "wilderness", "debt", "done"].includes(v.turn.stage)) f("bad stage " + v.turn.stage);
      if (v.settings.roundLimit && v.turn.round > v.settings.roundLimit) f(`round ${v.turn.round} > limit ${v.settings.roundLimit}`);
      if ((v.turn.stage === "buy") !== !!v.pendingBuy) f(`stage ${v.turn.stage} vs pendingBuy ${JSON.stringify(v.pendingBuy)}`);
      if ((v.turn.stage === "auction") !== !!v.auction) f(`stage ${v.turn.stage} vs auction ${!!v.auction}`);
      if ((v.turn.stage === "debt") !== !!v.debt) f(`stage ${v.turn.stage} vs debt ${!!v.debt}`);
    }
    if (v.players.filter((p) => !p.bankrupt).length < 2) f("playing with < 2 live players");
    if (v.debt) {
      const d = byId[v.debt.playerId];
      if (!d || d.bankrupt) f("debtor missing/bankrupt");
      if (v.debt.toId != null && (!byId[v.debt.toId] || byId[v.debt.toId].bankrupt)) f("debt creditor not live");
      if (!(v.debt.amount > 0)) f("debt amount " + v.debt.amount);
    }
    if (v.auction) {
      if (!isBuyable(v.auction.square) || v.squares[v.auction.square]) f("auction square owned/unbuyable");
      if (v.auction.highBidderId && !ids.has(v.auction.highBidderId)) f("auction bidder unknown");
    }
    for (const t of v.trades) {
      if (!ids.has(t.fromId) || !ids.has(t.toId) || byId[t.fromId].bankrupt || byId[t.toId].bankrupt) f("trade with dead/unknown player");
    }
    const open = {};
    for (const t of v.trades) open[t.fromId] = (open[t.fromId] || 0) + 1;
    if (Object.values(open).some((n) => n > 3)) f("more than 3 open trades for one proposer");
  }
  // bankrupt players own nothing
  for (const p of v.players) if (p.bankrupt && Object.values(v.squares).some((s) => s.ownerId === p.id)) f(`bankrupt ${p.name} owns squares`);
  // events
  for (let k = 1; k < v.events.length; k++) if (!(v.events[k].id > v.events[k - 1].id)) f("event ids not strictly increasing");
  if (v.events.length > 40) f("more than 40 events in view");
  // end
  if (v.phase === "ended") {
    const r = v.result;
    if (!r) f("ended without result");
    else {
      if (!["lastStanding", "roundLimit", "host"].includes(r.reason)) f("bad end reason " + r.reason);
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
      if (r.winnerId && byId[r.winnerId]?.bankrupt) f("winner is bankrupt");
      if (r.reason === "roundLimit" && r.winnerId && r.ranking[0].id !== r.winnerId) f("roundLimit winner not top of ranking");
    }
  }
}

// ---------- rules checked from the event stream ----------
const ROADS = SQUARES.map((s, i) => (s.type === "road" ? i : -1)).filter((i) => i >= 0);
const UTILS = SQUARES.map((s, i) => (s.type === "utility" ? i : -1)).filter((i) => i >= 0);
const CARD_BY_ID = {};
for (const [deck, d] of Object.entries(DECKS)) for (const c of d.cards) CARD_BY_ID[c.id] = { ...c, deck };
const nearestOf = (list, pos) => list.reduce((best, j) => { const d = ((j - pos) % 36 + 36) % 36 || 36; return d < best.d ? { j, d } : best; }, { j: -1, d: 99 }).j;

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

function checkRules(evs, before, after, ctx, fails) {
  const f = (m) => fails.push(m);
  const byIdB = Object.fromEntries(before.players.map((p) => [p.id, p]));
  const byIdA = Object.fromEntries(after.players.map((p) => [p.id, p]));
  let dice = before.turn?.dice ? before.turn.dice[0] + before.turn.dice[1] : null;
  let turnPid = before.turn?.playerId;
  let round = before.turn?.round;
  const crossings = {};
  const salaries = {};
  for (let k = 0; k < evs.length; k++) {
    const e = evs[k];
    const nextOf = (type, pid) => evs.slice(k + 1).find((x) => x.type === type && (pid == null || x.playerId === pid));
    switch (e.type) {
      case "roll": {
        ctx.rules.rolls++;
        if (!(e.d1 >= 1 && e.d1 <= 6 && e.d2 >= 1 && e.d2 <= 6 && Number.isInteger(e.d1) && Number.isInteger(e.d2))) f(`bad dice ${e.d1},${e.d2}`);
        if (e.doubles !== (e.d1 === e.d2)) f("doubles flag wrong");
        dice = e.d1 + e.d2;
        const mv = nextOf("move", e.playerId);
        const wasIn = byIdB[e.playerId]?.inWilderness;
        if (!wasIn && mv && mv.kind === "walk" && evs.indexOf(mv) === k + 1 && mv.path.length !== dice) f(`walked ${mv.path.length} after rolling ${dice}`);
        if (!wasIn && e.doubles && before.turn?.doubles === 2) {
          const w = nextOf("wilderness", e.playerId);
          if (!w || w.reason !== "doubles") f("third doubles did not send to 광야");
          if (mv && mv.kind === "walk") f("third doubles still walked");
          ctx.rules.thirdDoubles++;
        }
        if (wasIn && !e.doubles && (byIdB[e.playerId].wildernessTries || 0) < 2 && mv) f("left 광야 without doubles before the 3rd try");
        break;
      }
      case "move": {
        if (!Array.isArray(e.path) || !e.path.length || e.path.at(-1) !== e.to) f(`move path/to mismatch ${JSON.stringify(e)}`);
        if (e.kind === "walk" || e.kind === "back") {
          let p = e.from;
          for (const s of e.path) {
            const want = (p + (e.kind === "back" ? 35 : 1)) % 36;
            if (s !== want) { f(`move path not step by step ${JSON.stringify(e.path)} from ${e.from} (${e.kind})`); break; }
            p = s;
          }
        }
        if (e.kind !== "back" && e.path.includes(0) && !(e.kind === "jump" && e.to === 9)) crossings[e.playerId] = (crossings[e.playerId] || 0) + 1;
        if (e.to === 27 && e.kind !== "back") {
          const w = nextOf("wilderness", e.playerId);
          if (!w || w.reason !== "whale") f("landed on 고래 뱃속 without going to 광야");
          else ctx.rules.whale++;
        }
        if (e.to === 9 && e.kind === "jump" && !nextOf("wilderness", e.playerId) && !evs.slice(k + 1, k + 2).some((x) => x.type === "wilderness")) f("jumped to 광야 without wilderness event");
        if (SQUARES[e.to]?.type === "tax" && e.kind !== "jump") {
          const t = evs.slice(k + 1).find((x) => (x.type === "pay" && x.reason === "tax" && x.fromId === e.playerId) || (x.type === "debt" && x.playerId === e.playerId));
          if (!t) f("landed on tax square without paying");
          else if (t.amount !== SQUARES[e.to].amount) f(`tax ${t.amount} ≠ ${SQUARES[e.to].amount}`);
        }
        break;
      }
      case "salary":
        salaries[e.playerId] = (salaries[e.playerId] || 0) + 1;
        if (e.amount !== RULES.salary) f("salary amount " + e.amount);
        break;
      case "buy":
        if (e.price !== SQUARES[e.square]?.price) f(`bought ${e.square} for ${e.price}`);
        if (before.squares[e.square]) f("bought an owned square");
        ctx.rules.buys++;
        break;
      case "rent": {
        const own = before.squares[e.square];
        if (!own) { f(`rent on unowned square ${e.square}`); break; }
        if (own.ownerId !== e.toId) f("rent paid to non-owner");
        if (own.mortgaged) f("rent on mortgaged square");
        if (e.fromId === e.toId) f("rent to self");
        const exp = expectedRent(before, e.square, dice);
        if (exp != null && exp !== e.amount) f(`rent on ${e.square} (${SQUARES[e.square].type} lv${own.level}) = ${e.amount}, expected ${exp}`);
        ctx.rules.rents++;
        break;
      }
      case "pay":
        if (e.reason === "fine" && e.amount !== RULES.wildernessFine) f("fine " + e.amount);
        if (e.reason === "unmortgage") {
          const u = evs.slice(k + 1).find((x) => x.type === "unmortgage");
          if (u && e.amount !== unmortgageCost(u.square)) f(`unmortgage cost ${e.amount}`);
        }
        if (e.reason === "build") {
          const b = evs.slice(k + 1).find((x) => x.type === "build");
          if (b && e.amount !== GROUPS[SQUARES[b.square].group].build) f(`build cost ${e.amount}`);
        }
        if (!(e.amount > 0)) f("pay amount " + e.amount);
        break;
      case "mortgage":
        if (e.amount != null && e.amount !== SQUARES[e.square].mortgage) f("mortgage value " + e.amount);
        break;
      case "build": {
        const was = before.squares[e.square]?.level || 0;
        if (e.level !== was + 1) f(`build level ${was}→${e.level}`);
        ctx.rules.builds++;
        break;
      }
      case "card": {
        const c = CARD_BY_ID[e.cardId];
        if (!c || c.deck !== e.deck) { f("unknown card " + e.cardId); break; }
        ctx.rules.cards++;
        const fx = c.effect;
        const pos = byIdB[e.playerId] ? evs.slice(0, k).filter((x) => x.type === "move" && x.playerId === e.playerId).at(-1)?.to : null;
        const mv = evs[k + 1]?.type === "move" && evs[k + 1].playerId === e.playerId ? evs[k + 1] : null;
        if (fx.type === "moveTo" && (!mv || mv.to !== fx.to)) f(`card ${e.cardId} should move to ${fx.to}`);
        if (fx.type === "moveBy" && (!mv || (pos != null && mv.to !== (pos + fx.steps + 36) % 36))) f(`card ${e.cardId} moveBy wrong`);
        if (fx.type === "nearest" && pos != null) {
          const want = nearestOf(fx.kind === "road" ? ROADS : UTILS, pos);
          if (!mv || mv.to !== want) f(`card ${e.cardId} nearest ${fx.kind} from ${pos}: went to ${mv?.to}, expected ${want}`);
        }
        if (fx.type === "wilderness") { const w = nextOf("wilderness", e.playerId); if (!w || w.reason !== "card") f("wilderness card did not send to 광야"); }
        if (fx.type === "money" && fx.amount > 0) {
          const p = evs[k + 1];
          if (!(p?.type === "pay" && p.toId === e.playerId && p.amount === fx.amount && p.fromId == null)) f(`money card ${e.cardId} not paid`);
        }
        if (fx.type === "percent") {
          // cash at the moment of drawing = cash before the step + money moved by this step's earlier events
          const cash = (byIdB[e.playerId]?.cash ?? 0) + (explain(evs.slice(0, k), before).delta.get(e.playerId) || 0);
          const want2 = Math.floor((cash * fx.pct) / 100 / 5) * 5;
          const p = evs.slice(k + 1).find((x) => (x.type === "pay" || x.type === "debt") && (x.fromId === e.playerId || x.playerId === e.playerId));
          if (want2 > 0 && (!p || p.amount !== want2)) f(`percent card: paid ${p?.amount}, expected ${want2}`);
        }
        if (fx.type === "freeCard" && (byIdA[e.playerId]?.freeCards || 0) < 1 && !byIdA[e.playerId]?.bankrupt) f("freeCard not kept");
        break;
      }
      case "sell": {
        const was = before.squares[e.square]?.level || 0;
        const want = Math.floor((was - e.level) * GROUPS[SQUARES[e.square].group].build * RULES.sellRate);
        if (e.amount != null && e.amount !== want) f(`sell refund ${e.amount} for ${was}→${e.level}, expected ${want}`);
        if (e.level >= was) f(`sell level ${was}→${e.level}`);
        break;
      }
      case "trade":
        for (const i of [...(e.give?.squares || []), ...(e.get?.squares || [])]) {
          const q = SQUARES[i];
          if (q.type === "property" && GROUP_SQUARES[q.group].some((j) => before.squares[j]?.level > 0)) f(`traded square ${i} from a group with buildings`);
          if (!before.squares[i]) f(`traded unowned square ${i}`);
          else if (after.squares[i] && after.squares[i].mortgaged !== before.squares[i].mortgaged) f(`trade changed mortgage of ${i}`);
        }
        for (const i of e.give?.squares || []) if (after.squares[i] && after.squares[i].ownerId !== e.toId && !evs.slice(k + 1).some((x) => x.type === "bankrupt")) f(`traded square ${i} not with receiver`);
        for (const i of e.get?.squares || []) if (after.squares[i] && after.squares[i].ownerId !== e.fromId && !evs.slice(k + 1).some((x) => x.type === "bankrupt")) f(`traded square ${i} not with proposer`);
        break;
      case "bankrupt": {
        ctx.rules.bankrupts = (ctx.rules.bankrupts || 0) + 1;
        const later = evs.slice(k + 1).some((x) => x.type === "bankrupt" || x.type === "trade");
        if (later) break;
        for (const i of e.squares || []) {
          const a = after.squares[i];
          if (e.toId) {
            if (!a || a.ownerId !== e.toId) f(`bankrupt square ${i} did not go to creditor`);
            else if (a.mortgaged !== !!before.squares[i]?.mortgaged) f(`bankrupt square ${i} mortgage changed`);
            else if (a.level) f(`bankrupt square ${i} kept buildings`);
          } else if (a) f(`bankrupt-to-bank square ${i} still owned`);
        }
        const bp = byIdB[e.playerId];
        if (bp) {
          const ownedBefore = Object.entries(before.squares).filter(([, s]) => s.ownerId === e.playerId).map(([i]) => Number(i)).sort((x, y) => x - y);
          const listed = [...(e.squares || [])].sort((x, y) => x - y);
          if (JSON.stringify(ownedBefore) !== JSON.stringify(listed) && !evs.slice(0, k).some((x) => x.type === "trade" || x.type === "auctionEnd" || x.type === "buy")) f(`bankrupt squares ${listed} vs owned ${ownedBefore}`);
          if (e.toId && bp.freeCards && byIdA[e.toId] && byIdA[e.toId].freeCards < (byIdB[e.toId]?.freeCards || 0) + bp.freeCards && !evs.slice(k + 1).some((x) => x.type === "card")) f("creditor did not get the 구원의 손길 cards");
        }
        break;
      }
      case "wilderness":
        if (after.turn?.playerId === e.playerId && after.turn.stage === "roll" && !evs.slice(k + 1).some((x) => x.type === "turn")) f("extra roll after being sent to 광야");
        break;
      case "turn": {
        // next live player in seat order; round goes up on wrap
        const liveA = after.players.filter((p) => !p.bankrupt || evs.slice(k).some((x) => x.type === "bankrupt" && x.playerId === p.id)).sort((a, b) => a.seat - b.seat);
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
        break;
      }
      default:
        break;
    }
  }
  for (const pid of new Set([...Object.keys(crossings), ...Object.keys(salaries)])) {
    if ((crossings[pid] || 0) !== (salaries[pid] || 0)) f(`passed 새벽 기도 ${crossings[pid] || 0}× but got salary ${salaries[pid] || 0}×`);
  }
  // stage after a plain (non-double) roll by the turn player is never "roll"
  const lastRoll = evs.filter((x) => x.type === "roll").at(-1);
  if (lastRoll && !lastRoll.doubles && after.phase === "playing" && after.turn?.playerId === lastRoll.playerId && after.turn.stage === "roll") f("extra roll without doubles");
}

function checkStep(c, ctx, fails) {
  const { before, after, res, body } = c;
  const pre = fails.length;
  checkView(after, ctx, fails);
  // v
  if (after.v < before.v) fails.push("v went down");
  const newEvents = after.events.filter((e) => e.id > ctx.lastEventId);
  if (newEvents.length && after.v === before.v) fails.push(`events ${newEvents.map((e) => e.type)} without v bump`);
  if (res.error) {
    if (typeof res.error !== "string" || !/[가-힣]/.test(res.error)) fails.push("error not Korean: " + res.error);
    const timeEffect = before.auction && c.now >= before.auction.endsAt;
    if (!timeEffect && after.v !== before.v) fails.push(`error "${res.error}" (${body.action}) but v changed`);
    ctx.errors++;
  }
  // money accounting
  // event ids are consecutive in this engine; a gap means the 40-event window dropped some of this step's events
  const gap = newEvents.length && Number.isFinite(ctx.lastEventId) && newEvents[0].id !== ctx.lastEventId + 1;
  if (gap) ctx.unverifiable++;
  else {
    checkRules(newEvents, before, after, ctx, fails);
    const { delta, bankNet, potDelta } = explain(newEvents, before, after.settings);
    let mismatch = false;
    for (const p of after.players) {
      const b = before.players.find((x) => x.id === p.id);
      if (!b) continue;
      const got = p.cash - b.cash;
      const exp = delta.get(p.id) || 0;
      if (got !== exp) { mismatch = true; fails.push(`cash of ${p.name} changed ${got}, events explain ${exp} [${body.action}] ${JSON.stringify(newEvents.filter((e) => /pay|rent|salary|buy|bankrupt|trade|auction|sell|mortgage|build|debt/.test(e.type)))}`); }
    }
    // players + pot form one system: only bank flows change its total; the pot itself moves only by pot-tagged payments
    const totalGot = sumCash(after) + after.pot - (sumCash(before) + before.pot);
    const potGot = after.pot - before.pot;
    if (!mismatch && totalGot !== bankNet) fails.push(`system money changed ${totalGot}, bank flows in events ${bankNet} [${body.action}]`);
    if (potGot !== potDelta) fails.push(`pot changed ${before.pot}→${after.pot}, events explain ${potDelta} [${body.action}] ${JSON.stringify(newEvents.filter((e) => e.type === "pay"))}`);
    if (!after.settings.pot && potGot !== 0) fails.push("pot moved with rule off");
  }
  if (newEvents.length) ctx.lastEventId = newEvents.at(-1).id;
  if (fails.length > pre) {
    // keep the first few contexts for the report
    if (ctx.samples.length < 8) ctx.samples.push({ seed: ctx.seed, step: c.step, body: { ...body, token: undefined }, err: res.error, fails: fails.slice(pre, pre + 4) });
  }
}

const COMBOS = [];
for (const auction of [true, false])
  for (const pot of [false, true])
    for (const evenBuild of [true, false])
      for (const roundLimit of [0, 10, 20]) COMBOS.push({ auction, pot, evenBuild, roundLimit });

test(`sim: ${GAMES} seeded bot games, invariants after every action`, { timeout: 30 * 60 * 1000 }, () => {
  const t0 = Date.now();
  const totals = { games: 0, ended: 0, capped: 0, actions: 0, errors: 0, fuzz: 0, unverifiable: 0, reasons: {}, byPlayers: {}, bankrupts: 0, auctions: 0, trades: 0, skips: 0, timeouts: 0, debts: 0 };
  const allFails = [];
  const samples = [];
  const rules = { rolls: 0, rents: 0, buys: 0, builds: 0, cards: 0, whale: 0, thirdDoubles: 0 };
  const botErrors = {};
  const crashes = [];
  for (let g = 0; g < GAMES; g++) {
    const players = 2 + (g % 7);
    const settings = COMBOS[Math.floor(g / 7) % COMBOS.length];
    const seed = 1000 + g;
    const ctx = { seed, tokens: [], lastEventId: -Infinity, errors: 0, unverifiable: 0, samples, rules };
    const fails = [];
    let out;
    try {
      out = runGameWith(E, {
        players, seed, settings, maxSteps: MAX_STEPS,
        onStep: (c) => {
          if (!ctx.tokens.length) {
            ctx.tokens = c.state.players.map((p) => p.token).filter(Boolean);
            ctx.lastEventId = Math.max(-1, ...c.before.events.map((e) => e.id));
          }
          checkStep(c, ctx, fails);
        },
      });
    } catch (e) {
      crashes.push(`seed ${seed} (${players}p ${JSON.stringify(settings)}): ${e.stack?.split("\n").slice(0, 3).join(" | ")}`);
      continue;
    }
    totals.games++;
    totals.actions += out.stats.steps;
    totals.errors += out.stats.errors;
    totals.fuzz += out.stats.fuzz;
    totals.skips += out.stats.skips;
    totals.timeouts += out.stats.timeouts;
    totals.unverifiable += ctx.unverifiable;
    for (const [k, n] of Object.entries(out.stats.errorsByAction)) if (!k.startsWith("fuzz:")) botErrors[k] = (botErrors[k] || 0) + n;
    totals.auctions += out.stats.actions.bid || 0;
    totals.trades += out.stats.actions.respondTrade || 0;
    totals.debts += (out.stats.actions.payDebt || 0) + (out.stats.actions.bankrupt || 0);
    totals.bankrupts += out.view.players.filter((p) => p.bankrupt).length;
    const pk = players + "p";
    totals.byPlayers[pk] = (totals.byPlayers[pk] || 0) + 1;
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
    `\n[sim] engine errors ${totals.errors} (fuzz actions ${totals.fuzz}), bids ${totals.auctions}, trade answers ${totals.trades}, debt resolutions ${totals.debts}, bankrupt players ${totals.bankrupts}, skipTurn tries ${totals.skips}, clock jumps ${totals.timeouts}` +
    `\n[sim] rule checks: ${JSON.stringify(rules)}; bot (non-fuzz) errors ${JSON.stringify(botErrors)}` +
    `\n[sim] steps whose events fell out of the 40-event window (not verifiable) ${totals.unverifiable}` +
    `\n[sim] invariant failures ${allFails.length}${allFails.length ? "\n  " + [...new Set(allFails.map((s) => s.replace(/^seed \d+ \(\dp[^)]*\): /, "")))].slice(0, 25).join("\n  ") : ""}`);
  if (samples.length) console.log("[sim] first failing steps:\n" + samples.map((s) => JSON.stringify(s)).join("\n"));
  assert.deepEqual(crashes.slice(0, 10), [], "engine threw");
  assert.equal(allFails.length, 0, "invariants broken (see log above)");
  assert.ok(totals.ended / totals.games > 0.99, `too many games did not end: ${totals.capped}`);
});

test("sim: same seed → same game (deterministic with injected rng and clock)", () => {
  const a = runGameWith(E, { players: 4, seed: 77, settings: {}, maxSteps: 3000 });
  const b = runGameWith(E, { players: 4, seed: 77, settings: {}, maxSteps: 3000 });
  // player ids/tokens are made with the engine's own crypto randomness, so compare with ids replaced by names
  const strip = (v) => {
    let js = JSON.stringify({ ...v, serverNow: 0, code: 0 });
    for (const p of v.players) js = js.split(p.id).join("@" + p.name);
    return js;
  };
  assert.equal(strip(a.view), strip(b.view));
});

test("sim: 13 s after the last bid the auction closes on the next call", () => {
  // play until an auction starts, then jump the clock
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
      } else break;
      g.now += 1000;
      E.applyAction(g.state, { ...body, playerId: cur }, { now: g.now, rng: g.rng });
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
function table(players, settings, seed = 5) {
  const g = setupGame(E, { players, seed, settings });
  const rng = scriptedRng(seed);
  const ids = g.seats.map((p) => p.id);
  const view = () => E.viewFor(g.state, ids[0], g.now);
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

test("scenario: third doubles → 광야; three failed tries → fine and forced move; doubles in 광야 → leave without extra roll", () => {
  const T = table(2, { auction: false });
  let v = T.view();
  const A = v.turn.playerId;
  const B = v.players.find((p) => p.id !== A).id;
  // A: (2,2) → 4 감사 헌금 (tax 150), roll again
  T.rng.dice(2, 2);
  v = T.act(A, "roll");
  assert.equal(v.players.find((p) => p.id === A).pos, 4);
  assert.equal(v.players.find((p) => p.id === A).cash, 1600 - 150);
  assert.equal(v.turn.stage, "roll");
  // (4,4) → 12 헤브론, decline (auction off) → roll again
  T.rng.dice(4, 4);
  v = T.act(A, "roll");
  assert.equal(v.turn.stage, "buy");
  assert.deepEqual(v.pendingBuy, { square: 12, price: SQUARES[12].price });
  v = T.act(A, "decline");
  assert.equal(v.turn.stage, "roll");
  assert.equal(v.squares[12], undefined);
  // third doubles → 광야, no movement by dice, turn ends
  let mark = lastId(v);
  T.rng.dice(5, 5);
  v = T.act(A, "roll");
  let me = v.players.find((p) => p.id === A);
  assert.equal(me.pos, 9);
  assert.equal(me.inWilderness, true);
  assert.equal(v.turn.stage, "done");
  const ev = evSince(v, mark);
  assert.ok(ev.some((e) => e.type === "wilderness" && e.reason === "doubles"));
  assert.ok(!ev.some((e) => e.type === "salary"));
  v = T.act(A, "endTurn");
  assert.equal(v.turn.playerId, B);
  const quietB = (faces) => { T.rng.dice(...faces); let w = T.act(B, "roll"); if (w.turn.stage === "buy") w = T.act(B, "decline"); while (w.turn.stage === "roll") { T.rng.dice(1, 2); w = T.act(B, "roll"); if (w.turn.stage === "buy") w = T.act(B, "decline"); } assert.equal(w.turn.stage, "done", JSON.stringify(w.turn)); return T.act(B, "endTurn"); };
  v = quietB([1, 2]); // B → 3
  // A in 광야: two failed tries
  assert.equal(v.turn.stage, "wilderness");
  assert.ok(T.tryAct(A, "endTurn").error, "must act in 광야 first");
  T.rng.dice(1, 2);
  v = T.act(A, "roll");
  assert.equal(v.players.find((p) => p.id === A).pos, 9);
  assert.equal(v.players.find((p) => p.id === A).wildernessTries, 1);
  assert.equal(v.turn.stage, "done");
  v = T.act(A, "endTurn");
  v = quietB([1, 2]); // B → 6
  T.rng.dice(2, 3);
  v = T.act(A, "roll");
  assert.equal(v.players.find((p) => p.id === A).wildernessTries, 2);
  v = T.act(A, "endTurn");
  v = quietB([1, 2]); // B → 9 (visiting)
  // third failed try: pay 50, move by the roll (1+3 → 13 실로)
  mark = lastId(v);
  const cashBefore = v.players.find((p) => p.id === A).cash;
  T.rng.dice(1, 3);
  v = T.act(A, "roll");
  me = v.players.find((p) => p.id === A);
  assert.equal(me.inWilderness, false);
  assert.equal(me.pos, 13);
  assert.equal(me.cash, cashBefore - RULES.wildernessFine);
  assert.ok(evSince(v, mark).some((e) => e.type === "leaveWilderness" && e.how === "forced"));
  assert.equal(v.turn.stage, "buy");
  v = T.act(A, "decline");
  assert.equal(v.turn.stage, "done");
  v = T.act(A, "endTurn");
  v = quietB([1, 2]); // B → 12
  // A to 광야 again via 고래 뱃속: 13 + (6+... ) → use dice 6,5 = 11 → 24? choose 27 - 13 = 14 = (6,8) impossible; go via card-free route: roll 6+4=10 → 23 road, decline
  T.rng.dice(6, 4);
  v = T.act(A, "roll");
  if (v.turn.stage === "buy") v = T.act(A, "decline");
  v = T.act(A, "endTurn");
  v = quietB([1, 2]); // B → 15
  T.rng.dice(1, 3); // 23 → 27 고래 뱃속
  mark = lastId(v);
  v = T.act(A, "roll");
  me = v.players.find((p) => p.id === A);
  assert.equal(me.pos, 9);
  assert.equal(me.inWilderness, true);
  assert.ok(evSince(v, mark).some((e) => e.type === "wilderness" && e.reason === "whale"));
  assert.ok(!evSince(v, mark).some((e) => e.type === "salary"), "no salary on the way to 광야");
  v = T.act(A, "endTurn");
  v = quietB([1, 2]);
  // doubles in 광야 → leave and move, but no extra roll
  T.rng.dice(3, 3); // 9 → 15 라마 (B may own it? B is at 18, declined everything)
  mark = lastId(v);
  v = T.act(A, "roll");
  me = v.players.find((p) => p.id === A);
  assert.equal(me.inWilderness, false);
  assert.equal(me.pos, 15);
  assert.ok(evSince(v, mark).some((e) => e.type === "leaveWilderness" && e.how === "doubles"));
  if (v.turn.stage === "buy") v = T.act(A, "decline");
  assert.equal(v.turn.stage, "done", "no extra roll after leaving 광야 with doubles");
});

test("scenario: payFine and useCard in 광야, then a normal roll", () => {
  const T = table(2, { auction: false }, 9);
  let v = T.view();
  const A = v.turn.playerId;
  const B = v.players.find((p) => p.id !== A).id;
  T.rng.dice(5, 5); T.act(A, "roll"); v = T.view();
  if (v.turn.stage === "buy") v = T.act(A, "decline");
  // A at 10 after a double; roll (6,5) → 21? (10+11=21 바벨론)
  while (v.turn.stage === "roll") { T.rng.dice(6, 5); v = T.act(A, "roll"); if (v.turn.stage === "buy") v = T.act(A, "decline"); }
  v = T.act(A, "endTurn");
  T.rng.dice(1, 2); v = T.act(B, "roll"); if (v.turn.stage === "buy") v = T.act(B, "decline");
  v = T.act(B, "endTurn");
  // A: 21 + 6 = 27 고래 뱃속 → 광야
  T.rng.dice(4, 2);
  v = T.act(A, "roll");
  assert.equal(v.players.find((p) => p.id === A).inWilderness, true);
  v = T.act(A, "endTurn");
  T.rng.dice(1, 2); v = T.act(B, "roll"); if (v.turn.stage === "buy") v = T.act(B, "decline");
  v = T.act(B, "endTurn");
  assert.ok(T.tryAct(A, "useCard").error, "no card → error");
  const cash = v.players.find((p) => p.id === A).cash;
  v = T.act(A, "payFine");
  assert.equal(v.players.find((p) => p.id === A).cash, cash - 50);
  assert.equal(v.players.find((p) => p.id === A).inWilderness, false);
  assert.equal(v.turn.stage, "roll");
  T.rng.dice(1, 2);
  v = T.act(A, "roll");
  assert.equal(v.players.find((p) => p.id === A).pos, 12);
});

test("scenario: auction — bids must rise by 10 and fit cash; everyone else passing ends it", () => {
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
  assert.ok(T.tryAct(B, "bid", { amount: 5 }).error, "below minimum step");
  assert.ok(T.tryAct(B, "bid", { amount: 99999 }).error, "more than cash");
  v = T.act(B, "bid", { amount: 40 });
  assert.ok(T.tryAct(C, "bid", { amount: 45 }).error, "must beat by 10");
  assert.ok(T.tryAct(B, "passBid").error, "top bidder can't pass");
  v = T.act(C, "bid", { amount: 50 });
  v = T.act(A, "passBid");
  assert.ok(v.auction, "B has not passed yet");
  assert.ok(T.tryAct(A, "proposeTrade", { toId: B, give: { money: 10 }, get: {} }).error, "no trades during auction");
  v = T.act(B, "passBid");
  assert.equal(v.auction, null);
  assert.equal(v.squares[3].ownerId, C);
  assert.equal(v.players.find((p) => p.id === C).cash, 1600 - 50);
  assert.equal(v.turn.playerId, A);
  assert.equal(v.turn.stage, "done");
});

test("scenario: build needs the whole group, builds evenly, sells evenly; mortgage blocked by buildings", () => {
  const T = table(2, { auction: false }, 33);
  let v = T.view();
  const A = v.turn.playerId;
  const B = v.players.find((p) => p.id !== A).id;
  // A buys 1 하란 (0→1 with 1+... impossible: min roll 2) → go 0→3 브엘세바 (1,2), buy
  T.rng.dice(1, 2); v = T.act(A, "roll"); v = T.act(A, "buy");
  assert.ok(T.tryAct(A, "build", { square: 3 }).error, "needs whole group");
  v = T.act(A, "endTurn");
  // B: 0 → 1 impossible; let B take nothing: roll (2,2)=4 tax then (1,2)... keep simple: B rolls 3+4=7 → 7 홍해, decline
  T.rng.dice(3, 4); v = T.act(B, "roll"); if (v.turn.stage === "buy") v = T.act(B, "decline");
  v = T.act(B, "endTurn");
  // A: 3 → 1 needs 34 steps: go round: (6,6)=12 → 15 (double), decline; (6,6)=12 → 27 whale... avoid. Use trade instead:
  // give A square 1 through a sequence: A walks to 1 via 3→...→1 is 34 steps; use doubles 6,6 then 6,5 etc.
  T.rng.dice(6, 5); v = T.act(A, "roll"); if (v.turn.stage === "buy") v = T.act(A, "decline"); // 3 → 14 road
  v = T.act(A, "endTurn");
  T.rng.dice(1, 2); v = T.act(B, "roll"); if (v.turn.stage === "buy") v = T.act(B, "decline"); v = T.act(B, "endTurn");
  T.rng.dice(6, 5); v = T.act(A, "roll"); if (v.turn.stage === "buy") v = T.act(A, "decline"); // 14 → 25
  v = T.act(A, "endTurn");
  T.rng.dice(1, 2); v = T.act(B, "roll"); if (v.turn.stage === "buy") v = T.act(B, "decline"); v = T.act(B, "endTurn");
  T.rng.dice(4, 3); v = T.act(A, "roll"); if (v.turn.stage === "buy") v = T.act(A, "decline"); // 25 → 32 road
  v = T.act(A, "endTurn");
  T.rng.dice(1, 2); v = T.act(B, "roll"); if (v.turn.stage === "buy") v = T.act(B, "decline"); v = T.act(B, "endTurn");
  T.rng.dice(1, 4); v = T.act(A, "roll"); // 32 → 1 (passes 0: +200)
  assert.equal(v.players.find((p) => p.id === A).pos, 1);
  v = T.act(A, "buy");
  // whole patriarchs group (1, 3) now
  const cash0 = v.players.find((p) => p.id === A).cash;
  v = T.act(A, "build", { square: 1 });
  assert.equal(v.squares[1].level, 1);
  assert.equal(v.players.find((p) => p.id === A).cash, cash0 - GROUPS.patriarchs.build);
  assert.ok(T.tryAct(A, "build", { square: 1 }).error, "even building: 3 first");
  v = T.act(A, "build", { square: 3 });
  v = T.act(A, "build", { square: 3 });
  assert.ok(T.tryAct(A, "sell", { square: 1 }).error, "even selling: 3 first");
  assert.ok(T.tryAct(A, "mortgage", { square: 1 }).error, "no mortgage with buildings in group");
  assert.ok(T.tryAct(B, "build", { square: 1 }).error, "not owner");
  const c1 = T.view().players.find((p) => p.id === A).cash;
  v = T.act(A, "sell", { square: 3 });
  assert.equal(v.squares[3].level, 1);
  assert.equal(v.players.find((p) => p.id === A).cash, c1 + GROUPS.patriarchs.build / 2);
  v = T.act(A, "sell", { square: 3 });
  v = T.act(A, "sell", { square: 1 });
  v = T.act(A, "mortgage", { square: 1 });
  assert.equal(v.squares[1].mortgaged, true);
  assert.ok(T.tryAct(A, "build", { square: 3 }).error, "no building with a mortgaged square in the group");
  const c2 = v.players.find((p) => p.id === A).cash;
  v = T.act(A, "unmortgage", { square: 1 });
  assert.equal(v.players.find((p) => p.id === A).cash, c2 - unmortgageCost(1));
});

test("scenario: trade swaps squares, money and 구원의 손길; buildings block trading; max 3 open offers", () => {
  // play a seeded bot game until someone holds a free card, then trade it
  for (let seed = 1; seed < 400; seed++) {
    const T = table(3, { auction: false }, seed);
    let v = T.view();
    let found = null;
    for (let k = 0; k < 600 && v.phase === "playing" && !found; k++) {
      const cur = v.turn.playerId;
      if (v.turn.stage === "buy") v = T.act(cur, v.players.find((p) => p.id === cur).cash > v.pendingBuy.price + 200 ? "buy" : "decline");
      else if (v.turn.stage === "roll" || v.turn.stage === "wilderness") v = T.act(cur, "roll");
      else if (v.turn.stage === "done") v = T.act(cur, "endTurn");
      else if (v.turn.stage === "debt") { const d = v.debt.playerId; v = T.act(d, v.players.find((p) => p.id === d).cash >= v.debt.amount ? "payDebt" : "bankrupt"); }
      else break;
      const holder = v.players.find((p) => p.freeCards > 0 && !p.bankrupt);
      const other = holder && v.players.find((p) => p.id !== holder.id && !p.bankrupt && Object.values(v.squares).some((s) => s.ownerId === p.id));
      if (holder && other && v.phase === "playing" && !v.debt && !v.auction) found = { holder, other };
    }
    if (!found) continue;
    const { holder, other } = found;
    const sq = Number(Object.keys(v.squares).find((k) => v.squares[k].ownerId === other.id && !v.squares[k].level));
    if (!Number.isInteger(sq)) continue;
    const h0 = holder.cash, o0 = other.cash;
    let r = T.tryAct(holder.id, "proposeTrade", { toId: other.id, give: { squares: [], money: 30, cards: 1 }, get: { squares: [sq], money: 0, cards: 0 } });
    assert.ok(!r.error, r.error);
    v = T.view();
    const tr = v.trades.at(-1);
    assert.equal(tr.fromId, holder.id);
    assert.ok(T.tryAct(holder.id, "respondTrade", { tradeId: tr.id, accept: true }).error, "proposer can't accept own offer");
    v = T.act(other.id, "respondTrade", { tradeId: tr.id, accept: true });
    assert.equal(v.squares[sq].ownerId, holder.id);
    assert.equal(v.players.find((p) => p.id === holder.id).cash, h0 - 30);
    assert.equal(v.players.find((p) => p.id === other.id).cash, o0 + 30);
    assert.equal(v.players.find((p) => p.id === other.id).freeCards, other.freeCards + 1);
    assert.equal(v.trades.length, 0);
    // max 3 open offers
    for (let i = 0; i < 3; i++) assert.ok(!T.tryAct(holder.id, "proposeTrade", { toId: other.id, give: { money: 10 }, get: {} }).error);
    assert.ok(T.tryAct(holder.id, "proposeTrade", { toId: other.id, give: { money: 10 }, get: {} }).error, "4th open offer refused");
    // cancel by someone else refused, by proposer ok
    const t0 = T.view().trades[0];
    assert.ok(T.tryAct(other.id, "cancelTrade", { tradeId: t0.id }).error);
    assert.ok(!T.tryAct(holder.id, "cancelTrade", { tradeId: t0.id }).error);
    // empty and impossible trades
    assert.ok(T.tryAct(holder.id, "proposeTrade", { toId: other.id, give: {}, get: {} }).error, "empty");
    assert.ok(T.tryAct(holder.id, "proposeTrade", { toId: other.id, give: { money: 1e9 }, get: {} }).error, "more money than cash");
    assert.ok(T.tryAct(holder.id, "proposeTrade", { toId: holder.id, give: { money: 1 }, get: {} }).error, "self");
    return;
  }
  assert.fail("no game produced a 구원의 손길 holder");
});

test("restart: ended → lobby with same players, fresh money; a second game plays to the end with invariants", () => {
  const ctx = { seed: 4242, tokens: [], lastEventId: -Infinity, errors: 0, unverifiable: 0, samples: [], rules: { rolls: 0, rents: 0, buys: 0, builds: 0, cards: 0, whale: 0, thirdDoubles: 0 } };
  const fails = [];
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
  for (const p of v.players) { assert.equal(p.cash, 1600); assert.equal(p.bankrupt, false); assert.equal(p.freeCards, 0); }
  assert.equal(v.decks.grace + v.decks.word, TOTAL_CARDS);
  // a fresh game in the same room
  for (const p of others) { now += 100; assert.ok(!E.applyAction(st, { action: "ready", ready: true, playerId: p.id }, { now }).error); }
  const rng = mulberry32(99);
  now += 100;
  assert.ok(!E.applyAction(st, { action: "start", playerId: host }, { now, rng }).error);
  v = E.viewFor(st, host, now);
  assert.equal(v.phase, "playing");
  ctx.tokens = st.players.map((p) => p.token);
  ctx.lastEventId = v.events.at(-1).id;
  const byId = Object.fromEntries(st.players.map((p) => [p.id, p]));
  for (let step = 0; step < MAX_STEPS && v.phase === "playing"; step++) {
    const { nextMove } = BOTS;
    const mv = nextMove(v, rng) || { actorId: v.turn.playerId, body: { action: "state" }, advanceMs: 13000 };
    now += mv.advanceMs ?? 1500;
    const res = E.applyAction(st, { ...mv.body, playerId: mv.actorId, token: byId[mv.actorId].token }, { now, rng }) || {};
    const after = E.viewFor(st, host, now);
    checkStep({ step, body: mv.body, res, before: v, after, now }, ctx, fails);
    v = after;
  }
  assert.equal(v.phase, "ended");
  assert.deepEqual(fails.slice(0, 5), []);
});

test("viewFor is pure (does not change the state) and hides tokens for every viewer", () => {
  const out = runGameWith(E, { players: 5, seed: 3131, settings: { pot: true }, maxSteps: 400 });
  const before = JSON.stringify(out.state);
  for (const p of out.state.players) {
    const v = E.viewFor(out.state, p.id, out.now);
    assert.equal(v.meId, p.id);
    const js = JSON.stringify(v);
    for (const q of out.state.players) assert.ok(!js.includes(q.token));
  }
  E.viewFor(out.state, null, out.now);
  E.viewFor(out.state, "stranger", out.now);
  assert.equal(JSON.stringify(out.state), before);
});
