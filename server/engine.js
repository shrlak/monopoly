// 약속의 땅 — rules engine. Pure ESM, no dependencies. Runs in Node 20+ and Deno.
// The state is plain JSON (stored as Postgres jsonb). Every exported function is synchronous
// and never throws: bad input gives {error: "한국어 메시지"}.
import {
  SQUARES, GROUPS, WILDERNESS, ROAD_RENT, UTILITY_MULT, RULES, DECKS, TOKENS, PLAYER_COLORS, BUILDING_SUPPLY,
} from "./board.js";
import { chooseBotAction } from "./bot.js";

const N = SQUARES.length;
const ONLINE_MS = 12000; // seen within this → online
const AFK_MS = 60000; // offline this long → skipTurn / claimHost
const AUTO_AFK_MS = 5 * 60000; // endless: offline this long → anyone may switch them to auto-play
const AUCTION_FIRST_MS = 15000; // first window of an auction
const AUCTION_BID_MS = 12000; // window after every bid
const MIN_BID = 10;
const BOT_MS = 900; // at most one bot step per this many ms
const PIN_WINDOW_MS = 10 * 60000;
const PIN_MAX_FAILS = 5;
const MAX_EVENTS = 60;
const VIEW_EVENTS = 40;
const MAX_OPEN_TRADES = 3;
const EMOJIS = ["🙏", "🙌", "😂", "😱", "👏", "🔥", "❤️", "😭"];
const START_MONEY = { min: 1000, max: 3000, step: 100 };
const ROUND_LIMITS = [0, 10, 15, 20, 25, 30];
const MODES = ["classic", "endless"];
const DEFAULT_SETTINGS = {
  startMoney: RULES.startMoney, roundLimit: 0, auction: true, pot: false, evenBuild: true,
  mode: "classic", doubleSalary: false, wildernessRent: true,
};
const BOOL_SETTINGS = ["auction", "pot", "evenBuild", "doubleSalary", "wildernessRent"];
const SUPPLY = { house: (BUILDING_SUPPLY && BUILDING_SUPPLY.house) || 32, hotel: (BUILDING_SUPPLY && BUILDING_SUPPLY.hotel) || 12 };
const TOKEN_KEYS = Object.keys(TOKENS);
const PAUSE_OK = new Set(["state", "resume", "emote", "claimHost", "setAuto"]);

// ---------- static lookups ----------
const GROUP_SQ = {};
const ROADS = [];
const UTILS = [];
SQUARES.forEach((s, i) => {
  if (s.type === "property") (GROUP_SQ[s.group] ||= []).push(i);
  if (s.type === "road") ROADS.push(i);
  if (s.type === "utility") UTILS.push(i);
});
const CARD = {};
const CARD_DECK = {};
for (const [deck, d] of Object.entries(DECKS)) for (const c of d.cards) { CARD[c.id] = c; CARD_DECK[c.id] = deck; }
const TRADABLE = new Set(["property", "road", "utility"]);

// ---------- per-call context (all calls are synchronous) ----------
let NOW = 0;
let RNG = defaultRng;

function defaultRng() {
  const c = globalThis.crypto;
  if (c && typeof c.getRandomValues === "function") {
    const a = new Uint32Array(1);
    c.getRandomValues(a);
    return a[0] / 4294967296;
  }
  return Math.random();
}
function rnd() {
  let x = Number(RNG());
  if (!(x >= 0 && x < 1)) x = Math.random();
  return x;
}
const randInt = (n) => Math.floor(rnd() * n);
const die = () => 1 + randInt(6);
function randStr(n, abc = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789") {
  let s = "";
  for (let i = 0; i < n; i++) s += abc[randInt(abc.length)];
  return s;
}
// secrets (device tokens, PINs) never come from a test rng
function secretStr(n, abc) {
  const keep = RNG;
  RNG = defaultRng;
  try { return randStr(n, abc); } finally { RNG = keep; }
}
const randPin = () => secretStr(4, "0123456789");
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const setNow = (now) => { NOW = Number.isFinite(Number(now)) && now != null ? Number(now) : Date.now(); };

// ---------- errors ----------
const fail = (key, ko, en, params) => ({ error: ko, errorKey: key, errorEn: en || ko, ...(params ? { errorParams: params } : {}) });
const GENERIC = () => fail("internal", "요청을 처리하지 못했어요. 다시 시도해 주세요", "Something went wrong. Please try again");

// ---------- small helpers ----------
function toInt(x) {
  const n = typeof x === "number" ? x : typeof x === "string" && x.trim() !== "" ? Number(x) : NaN;
  return Number.isSafeInteger(n) ? n : null;
}
function sqIndex(x) {
  const i = toInt(x);
  return i !== null && i >= 0 && i < N ? i : null;
}
function cleanName(name) {
  if (typeof name !== "string") return null;
  const n = name.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  const len = Array.from(n).length;
  return len >= 1 && len <= 12 ? n : null;
}
const sameName = (a, b) => a.toLocaleLowerCase() === b.toLocaleLowerCase();
const player = (st, id) => (id ? st.players.find((p) => p.id === id) || null : null);
const live = (st) => st.players.filter((p) => !p.bankrupt);
const cur = (st) => (st.turn ? player(st, st.turn.playerId) : null);
const isOnline = (p) => !!p.isBot || NOW - (p.lastSeen || 0) <= ONLINE_MS;
const isAuto = (p) => !!p && !p.bankrupt && !!(p.isBot || p.auto);
const endless = (st) => st.settings.mode === "endless";
const half = (g) => Math.floor(GROUPS[g].build * RULES.sellRate);
const liftCost = (q) => Math.ceil((q.mortgage * Math.round(RULES.unmortgageRate * 1000)) / 1000); // 90×1.1 must be 99
const feeOf = (q) => Math.ceil((q.mortgage * Math.round((RULES.mortgageTransferRate ?? 0.1) * 1000)) / 1000);

function emit(st, type, data = {}) {
  st.evN = (st.evN || 0) + 1;
  st.events.push({ id: st.evN, at: NOW, type, ...data });
  if (st.events.length > MAX_EVENTS) st.events.splice(0, st.events.length - MAX_EVENTS);
}

function freshDeck(deck) {
  return DECKS[deck].cards.map((c) => c.id);
}
function freeToken(st, want, exceptId) {
  const used = new Set(st.players.filter((p) => p.id !== exceptId).map((p) => p.tokenKey));
  if (typeof want === "string" && TOKENS[want] && !used.has(want)) return want;
  return TOKEN_KEYS.find((k) => !used.has(k)) || TOKEN_KEYS[0];
}
function uniqueId(st) {
  for (;;) {
    const id = "p" + secretStr(7);
    if (!st.players.some((p) => p.id === id)) return id;
  }
}
function newPlayer(st, name, tokenKey) {
  const seat = st.players.length;
  const p = {
    id: uniqueId(st),
    token: secretStr(32),
    pin: randPin(),
    name,
    tokenKey: freeToken(st, tokenKey, null),
    color: PLAYER_COLORS[seat % PLAYER_COLORS.length],
    seat,
    cash: st.settings.startMoney,
    pos: 0,
    inW: false,
    wTries: 0,
    cards: [],
    bankrupt: false,
    out: 0,
    ready: false,
    isBot: false,
    auto: false,
    forgiven: 0,
    lastSeen: NOW,
    emote: null,
  };
  st.players.push(p);
  return p;
}
function reseat(st) {
  st.players.forEach((p, i) => { p.seat = i; p.color = PLAYER_COLORS[i % PLAYER_COLORS.length]; });
}
function firstHuman(st) {
  const h = st.players.find((p) => !p.isBot);
  return h ? h.id : null;
}

// states saved by an older engine get the newer fields
function migrate(st) {
  st.settings = { ...DEFAULT_SETTINGS, ...(st.settings || {}) };
  if (!st.supply) {
    const s = { ...SUPPLY };
    for (const x of Object.values(st.sq || {})) {
      if (x.l >= RULES.maxLevel) s.hotel -= 1;
      else if (x.l > 0) s.house -= x.l;
    }
    st.supply = { house: Math.max(0, s.house), hotel: Math.max(0, s.hotel) };
  }
  if (!Array.isArray(st.aq)) st.aq = [];
  if (!Array.isArray(st.mfees)) st.mfees = [];
  if (!Array.isArray(st.q)) st.q = [];
  if (!Array.isArray(st.trades)) st.trades = [];
  if (st.paused === undefined) st.paused = null;
  if (!st.botAt) st.botAt = 0;
  if (!st.turnN) st.turnN = 0;
  for (const p of st.players) {
    if (typeof p.pin !== "string") p.pin = randPin();
    if (!p.forgiven) p.forgiven = 0;
    if (p.isBot === undefined) p.isBot = false;
    if (p.auto === undefined) p.auto = false;
    if (!Array.isArray(p.cards)) p.cards = [];
  }
}

// ---------- exported API ----------
export function randCode() {
  return randStr(5, "ABCDEFGHJKLMNPQRSTUVWXYZ23456789");
}

export function createState(code, name, opts = {}) {
  try {
    setNow(opts && opts.now);
    RNG = defaultRng;
    const n = cleanName(name);
    if (!n) return fail("badName", "이름은 1~12자로 적어 주세요", "Names must be 1–12 characters");
    const st = {
      code: String(code || ""),
      v: 1,
      phase: "lobby",
      hostId: null,
      createdAt: NOW,
      settings: { ...DEFAULT_SETTINGS },
      players: [],
      sq: {}, // index → {o: ownerId, l: level, m: mortgaged}
      supply: { ...SUPPLY },
      turn: null,
      turnN: 0,
      pendingBuy: null,
      auction: null,
      aq: [], // squares waiting for a bankruptcy auction
      debt: null,
      q: [], // payments waiting to be made, one at a time
      mfees: [], // received mortgaged squares waiting for the 10% / lift choice
      trades: [],
      tradeN: 0,
      pot: 0,
      decks: { grace: freshDeck("grace"), word: freshDeck("word") },
      events: [],
      evN: 0,
      outN: 0,
      paused: null,
      botAt: 0,
      result: null,
    };
    const p = newPlayer(st, n, opts && opts.tokenKey);
    st.hostId = p.id;
    emit(st, "join", { playerId: p.id, name: p.name });
    return { state: st, player: p };
  } catch (e) {
    return GENERIC();
  }
}

export function joinPlayer(st, name, token, opts = {}) {
  try {
    setNow(opts && opts.now);
    RNG = defaultRng;
    if (!st || !Array.isArray(st.players)) return GENERIC();
    migrate(st);
    if (typeof token === "string" && token) {
      const p = st.players.find((x) => x.token === token);
      if (p) { p.lastSeen = NOW; return { player: p, changed: false }; }
    }
    const n = cleanName(name);
    const pin = opts && opts.pin != null ? String(opts.pin).trim() : "";
    if (pin && n) {
      const p = st.players.find((x) => !x.isBot && sameName(x.name, n));
      if (p) return pinRejoin(st, p, pin);
    }
    if (st.phase !== "lobby") {
      if (n && st.players.some((p) => sameName(p.name, n)))
        return fail("nameInUse", "이 이름은 다른 기기에서 쓰고 있어요. 처음 들어온 기기로 오거나 PIN 번호로 이어해 주세요", "This name is in use on another device — use your PIN to continue here");
      return fail("alreadyStarted", "이미 게임이 시작됐어요", "The game has already started");
    }
    if (!n) return fail("badName", "이름은 1~12자로 적어 주세요", "Names must be 1–12 characters");
    if (st.players.some((p) => sameName(p.name, n)))
      return fail("nameTaken", "같은 이름이 이미 있어요. 다른 이름을 써 주세요", "That name is taken. Please pick another");
    if (st.players.length >= RULES.maxPlayers)
      return fail("roomFull", `방이 가득 찼어요 (최대 ${RULES.maxPlayers}명)`, `The room is full (max ${RULES.maxPlayers})`);
    const p = newPlayer(st, n, opts && opts.tokenKey);
    if (!player(st, st.hostId) || player(st, st.hostId).isBot) st.hostId = p.id;
    emit(st, "join", { playerId: p.id, name: p.name });
    return { player: p, changed: true };
  } catch (e) {
    return GENERIC();
  }
}

// wrong PINs are counted in the state, so the reply says changed:true even on an error (the caller saves it)
function pinRejoin(st, p, pin) {
  if (p.pinLock && NOW < p.pinLock) {
    const min = Math.max(1, Math.ceil((p.pinLock - NOW) / 60000));
    return { ...fail("pinLocked", `PIN을 여러 번 틀렸어요. ${min}분 뒤에 다시 해 주세요`, `Too many wrong PINs. Try again in ${min} min`, { until: p.pinLock }), changed: false };
  }
  if (pin !== p.pin) {
    p.pinFails = (Array.isArray(p.pinFails) ? p.pinFails : []).filter((t) => NOW - t < PIN_WINDOW_MS);
    p.pinFails.push(NOW);
    if (p.pinFails.length >= PIN_MAX_FAILS) {
      p.pinLock = NOW + PIN_WINDOW_MS;
      p.pinFails = [];
      return { ...fail("pinLocked", "PIN을 여러 번 틀렸어요. 10분 뒤에 다시 해 주세요", "Too many wrong PINs. Try again in 10 min", { until: p.pinLock }), changed: true };
    }
    const left = PIN_MAX_FAILS - p.pinFails.length;
    return { ...fail("badPin", `PIN 번호가 맞지 않아요 (${left}번 더 할 수 있어요)`, `Wrong PIN (${left} tries left)`, { left }), changed: true };
  }
  p.token = secretStr(32);
  p.lastSeen = NOW;
  p.pinFails = [];
  p.pinLock = 0;
  emit(st, "rejoin", { playerId: p.id });
  return { player: p, changed: true };
}

export function applyAction(st, body, opts = {}) {
  setNow(opts && opts.now);
  RNG = opts && typeof opts.rng === "function" ? opts.rng : defaultRng;
  if (!st || !Array.isArray(st.players) || !body || typeof body !== "object") return GENERIC();
  const me = player(st, body.playerId);
  if (!me) return fail("notInRoom", "방에 없는 사람이에요. 다시 입장해 주세요", "You're not in this room");
  me.lastSeen = NOW;
  const before = JSON.stringify(st);
  let res;
  try {
    migrate(st);
    tick(st);
    botStep(st);
    const action = String(body.action ?? "");
    const fn = Object.prototype.hasOwnProperty.call(ACTIONS, action) ? ACTIONS[action] : null;
    if (!fn) res = fail("unknownAction", "알 수 없는 요청이에요", "Unknown action");
    else if (st.paused && st.phase === "playing" && !PAUSE_OK.has(action))
      res = fail("paused", "게임이 잠시 저장되어 있어요. 방장이 다시 시작하면 이어서 할 수 있어요", "The game is paused");
    else res = fn(st, me, body) || {};
  } catch (e) {
    // put the state back exactly as it was (with the fresh lastSeen)
    const o = JSON.parse(before);
    for (const k of Object.keys(st)) delete st[k];
    Object.assign(st, o);
    return GENERIC();
  }
  if (JSON.stringify(st) !== before) st.v = (st.v | 0) + 1;
  return res;
}

export function netWorth(st, playerId) {
  const p = player(st, playerId);
  if (!p) return 0;
  let w = p.cash;
  for (const [k, s] of Object.entries(st.sq || {})) {
    if (s.o !== playerId) continue;
    const q = SQUARES[k];
    w += s.m ? q.mortgage : q.price;
    if (q.type === "property") w += s.l * GROUPS[q.group].build;
  }
  return w;
}

// what a player could raise right now: cash + half of building costs + mortgage of unmortgaged squares
export function maxRaise(st, playerId) {
  const p = player(st, playerId);
  if (!p) return 0;
  let m = p.cash;
  for (const [k, s] of Object.entries(st.sq || {})) {
    if (s.o !== playerId) continue;
    const q = SQUARES[k];
    if (q.type === "property" && s.l) m += s.l * half(q.group);
    if (!s.m) m += q.mortgage;
  }
  return m;
}
export function canForgive(st, playerId) {
  return !!(st && st.phase === "playing" && st.settings && st.settings.mode === "endless" && st.debt &&
    st.debt.playerId === playerId && maxRaise(st, playerId) < st.debt.amount);
}

export function viewFor(st, playerId, now) {
  setNow(now);
  const playing = st.phase === "playing";
  const supply = st.supply || SUPPLY;
  const aq = st.aq || [];
  const mfees = st.mfees || [];
  const squares = {};
  for (const [k, s] of Object.entries(st.sq || {})) squares[k] = { ownerId: s.o, level: s.l, mortgaged: !!s.m };
  const meP = player(st, playerId);
  return {
    code: st.code,
    v: st.v,
    phase: st.phase,
    serverNow: NOW,
    hostId: st.hostId,
    meId: playerId || null,
    myPin: meP && typeof meP.pin === "string" ? meP.pin : null,
    settings: { ...DEFAULT_SETTINGS, ...st.settings },
    players: [...st.players]
      .sort((a, b) => a.seat - b.seat)
      .map((p) => ({
        id: p.id,
        name: p.name,
        tokenKey: p.tokenKey,
        color: p.color,
        seat: p.seat,
        cash: p.cash,
        pos: p.pos,
        inWilderness: !!p.inW,
        wildernessTries: p.wTries || 0,
        freeCards: (p.cards || []).length,
        bankrupt: !!p.bankrupt,
        ready: !!p.ready,
        online: isOnline(p),
        isHost: p.id === st.hostId,
        isBot: !!p.isBot,
        auto: !!p.auto,
        forgiven: p.forgiven || 0,
        emote: p.emote ? { emoji: p.emote.emoji, at: p.emote.at } : null,
      })),
    squares,
    supply: { house: supply.house, hotel: supply.hotel },
    turn: playing && st.turn
      ? { playerId: st.turn.playerId, stage: st.turn.stage, doubles: st.turn.doubles, round: st.turn.round, dice: st.turn.dice || null }
      : null,
    pendingBuy: playing && st.pendingBuy ? { ...st.pendingBuy } : null,
    auction: playing && st.auction
      ? { square: st.auction.square, highBid: st.auction.highBid, highBidderId: st.auction.highBidderId, endsAt: st.auction.endsAt, passed: [...st.auction.passed], ...(st.auction.fromId ? { fromBankrupt: st.auction.fromId } : {}) }
      : null,
    auctionQueue: playing ? aq.length : 0,
    debt: playing && st.debt ? { playerId: st.debt.playerId, amount: st.debt.amount, toId: st.debt.toId, reason: st.debt.reason } : null,
    mortgageFees: playing ? mfees.map((f) => ({ playerId: f.playerId, square: f.square, fee: f.fee, liftCost: f.liftCost })) : [],
    trades: playing ? st.trades.map((t) => ({ id: t.id, fromId: t.fromId, toId: t.toId, give: t.give, get: t.get, at: t.at })) : [],
    pot: st.pot || 0,
    decks: { grace: st.decks.grace.length, word: st.decks.word.length },
    paused: playing && st.paused ? { at: st.paused.at, by: st.paused.by } : null,
    events: st.events.slice(-VIEW_EVENTS),
    result: st.result || null,
  };
}

// ---------- time effects ----------
function tick(st) {
  if (st.phase === "playing" && !st.paused && st.auction && NOW >= st.auction.endsAt) endAuction(st);
}

// ---------- bots / auto-play ----------
function botCandidates(st) {
  const out = [];
  const add = (p) => { if (isAuto(p) && !out.includes(p)) out.push(p); };
  const seats = [...st.players].sort((a, b) => a.seat - b.seat);
  if (st.debt) add(player(st, st.debt.playerId));
  if (st.auction) for (const p of seats) if (p.id !== st.auction.highBidderId && !st.auction.passed.includes(p.id)) add(p);
  for (const f of st.mfees) add(player(st, f.playerId));
  for (const t of st.trades) add(player(st, t.toId));
  add(cur(st));
  return out;
}
function botFallbacks(st, p) {
  const list = [];
  if (st.debt && st.debt.playerId === p.id) {
    list.push({ action: "payDebt" }, { action: endless(st) ? "forgive" : "bankrupt" });
    return list;
  }
  if (st.auction && st.auction.highBidderId !== p.id && !st.auction.passed.includes(p.id)) list.push({ action: "passBid" });
  for (const f of st.mfees) if (f.playerId === p.id) list.push({ action: "mortgageFee", square: f.square, lift: false });
  for (const t of st.trades) if (t.toId === p.id) list.push({ action: "respondTrade", tradeId: t.id, accept: false });
  if (st.turn && st.turn.playerId === p.id) {
    const s = st.turn.stage;
    if (s === "buy") list.push({ action: "decline" });
    if (s === "wilderness") list.push({ action: "useCard" }, { action: "payFine" }, { action: "roll" });
    if (s === "roll") list.push({ action: "roll" });
    if (s === "done") list.push({ action: "endTurn" });
  }
  return list;
}
function runAs(st, p, body) {
  const fn = Object.prototype.hasOwnProperty.call(ACTIONS, body.action) ? ACTIONS[body.action] : null;
  if (!fn || body.action === "state") return fail("unknownAction", "", "");
  return fn(st, p, { ...body, playerId: p.id }) || {};
}
// applies at most ONE action for a bot / auto-play player that must act now
function botStep(st) {
  if (st.phase !== "playing" || st.paused || !st.turn) return;
  if (NOW - (st.botAt || 0) < BOT_MS) return;
  const cands = botCandidates(st);
  if (!cands.length) return;
  const snapshot = JSON.stringify(st);
  try {
    for (const p of cands) {
      let body = null;
      try { body = chooseBotAction(st, p.id, NOW); } catch (e) { body = null; }
      if (!body || typeof body !== "object" || !body.action) continue; // nothing to do for this one
      let r = runAs(st, p, body);
      if (r.error) {
        for (const fb of botFallbacks(st, p)) {
          r = runAs(st, p, fb);
          if (!r.error) { body = fb; break; }
        }
      }
      if (!r.error) {
        if (body.action === "proposeTrade") p.botTradeTurn = st.turnN || 0;
        if (p.isBot) p.lastSeen = NOW;
        st.botAt = NOW;
        return;
      }
    }
  } catch (e) {
    const o = JSON.parse(snapshot);
    for (const k of Object.keys(st)) delete st[k];
    Object.assign(st, o);
    st.botAt = NOW;
  }
}

// ---------- money ----------
function gain(st, p, amount, reason) {
  p.cash += amount;
  emit(st, "pay", { fromId: null, toId: p.id, amount, reason });
}
// queue a payment; it is made (or becomes a debt) when the queue drains
function charge(st, fromId, toId, amount, reason, extra = {}) {
  if (!(amount > 0)) return;
  st.q.push({ f: fromId, t: toId, a: amount, r: reason, s: extra.square ?? null, pot: !!extra.pot });
}
function transfer(st, it) {
  const payer = player(st, it.f);
  const to = player(st, it.t);
  payer.cash -= it.a;
  if (to) to.cash += it.a;
  else if (it.pot) st.pot += it.a;
  if (it.r === "rent") emit(st, "rent", { fromId: payer.id, toId: to ? to.id : null, square: it.s, amount: it.a });
  else emit(st, "pay", { fromId: payer.id, toId: to ? to.id : null, amount: it.a, reason: it.r, ...(it.pot && !to ? { toPot: true } : {}) });
}
// pays queued payments in order; returns false when one became a debt
function drainQueue(st) {
  while (st.q.length) {
    const it = st.q.shift();
    const payer = player(st, it.f);
    if (!payer || payer.bankrupt) continue;
    if (it.t) {
      const to = player(st, it.t);
      if (!to || to.bankrupt) continue;
    }
    if (payer.cash >= it.a) { transfer(st, it); continue; }
    st.debt = { playerId: it.f, amount: it.a, toId: it.t || null, reason: it.r, pot: !!it.pot, square: it.s };
    st.turn.stage = "debt";
    emit(st, "debt", { playerId: it.f, amount: it.a, toId: it.t || null, reason: it.r });
    return false;
  }
  return true;
}

// ---------- turn flow ----------
function setTurn(st, p, round) {
  st.turnN = (st.turnN || 0) + 1;
  const base = p.inW ? "wilderness" : "roll";
  // base: the stage to come back to while nothing has been rolled yet this turn
  st.turn = { playerId: p.id, stage: base, base, doubles: 0, round, again: false, dice: null, after: null };
  st.pendingBuy = null;
  st.auction = null;
  st.debt = null;
  st.q = st.q.filter((it) => it.r === "mortgageFee"); // an answered fee still has to be paid
  emit(st, "turn", { playerId: p.id, round });
}

function startQueuedAuction(st) {
  while (st.aq.length) {
    const it = st.aq.shift();
    if (st.sq[it.square]) continue;
    st.auction = { square: it.square, highBid: 0, highBidderId: null, endsAt: NOW + AUCTION_FIRST_MS, passed: [], fromId: it.fromId || null };
    emit(st, "auctionStart", { square: it.square, fromBankrupt: it.fromId || null });
    return true;
  }
  return false;
}

// moves the game along until it has to wait for someone. Safe to call at any time.
function proceed(st) {
  for (let guard = 0; guard < 60; guard++) {
    if (st.phase !== "playing" || !st.turn) return;
    const t = st.turn;
    if (st.debt) { t.stage = "debt"; return; }
    if (st.auction) { t.stage = "auction"; return; }
    if (st.aq.length && startQueuedAuction(st)) { t.stage = "auction"; return; }
    if (st.pendingBuy) { t.stage = "buy"; return; }
    if (!drainQueue(st)) return;
    const p = cur(st);
    if (!p || p.bankrupt) return;
    if (t.after) {
      const a = t.after;
      t.after = null;
      if (a.t === "leave") {
        leaveWilderness(st, p, a.how);
        moveSteps(st, p, a.steps, "walk");
        land(st, p, 0);
      }
      continue;
    }
    t.stage = t.base ? t.base : t.again && !p.inW ? "roll" : "done";
    return;
  }
}

function nextTurn(st) {
  if (st.phase !== "playing") return;
  const alive = live(st).sort((a, b) => a.seat - b.seat);
  if (alive.length <= 1) return finish(st, "lastStanding");
  const c = cur(st);
  const seat = c ? c.seat : -1;
  let round = st.turn ? st.turn.round : 1;
  let next = alive.find((p) => p.seat > seat);
  if (!next) { next = alive[0]; round += 1; }
  if (st.settings.roundLimit > 0 && round > st.settings.roundLimit) return finish(st, "roundLimit");
  setTurn(st, next, round);
  proceed(st);
}

function finish(st, reason) {
  const ranking = st.players
    .map((p) => ({ id: p.id, worth: p.bankrupt ? 0 : netWorth(st, p.id), cash: p.bankrupt ? 0 : p.cash, b: p.bankrupt ? 1 : 0, o: p.out || 0 }))
    .sort((a, b) => a.b - b.b || b.worth - a.worth || b.cash - a.cash || b.o - a.o)
    .map(({ id, worth, cash }) => ({ id, worth, cash }));
  const winnerId = ranking.length ? ranking[0].id : null;
  st.phase = "ended";
  st.result = { winnerId, ranking, reason };
  st.pendingBuy = null;
  st.auction = null;
  st.aq = [];
  st.debt = null;
  st.q = [];
  st.mfees = [];
  st.trades = [];
  st.paused = null;
  if (st.turn) { st.turn.stage = "done"; st.turn.after = null; }
  emit(st, "end", { winnerId, reason });
}

function moveSteps(st, p, steps, kind) {
  const from = p.pos;
  const path = [];
  const n = Math.abs(steps);
  for (let i = 1; i <= n; i++) path.push((((from + Math.sign(steps) * i) % N) + N) % N);
  if (!path.length) return;
  p.pos = path[path.length - 1];
  emit(st, "move", { playerId: p.id, from, to: p.pos, path, kind });
  if (steps > 0 && from + steps >= N) {
    const amount = st.settings.doubleSalary && p.pos === 0 ? RULES.salary * 2 : RULES.salary;
    p.cash += amount;
    emit(st, "salary", { playerId: p.id, amount });
  }
}

function sendToWilderness(st, p, reason) {
  const from = p.pos;
  p.pos = WILDERNESS;
  emit(st, "move", { playerId: p.id, from, to: WILDERNESS, path: [WILDERNESS], kind: "jump" });
  p.inW = true;
  p.wTries = 0;
  emit(st, "wilderness", { playerId: p.id, reason });
  if (st.turn && st.turn.playerId === p.id) { st.turn.again = false; st.turn.after = null; }
}
function leaveWilderness(st, p, how) {
  p.inW = false;
  p.wTries = 0;
  emit(st, "leaveWilderness", { playerId: p.id, how });
}

function rentFor(st, i, own) {
  const q = SQUARES[i];
  const mine = (j) => st.sq[j] && st.sq[j].o === own.o;
  if (q.type === "property") {
    if (own.l > 0) return q.rent[own.l];
    return q.rent[0] * (GROUP_SQ[q.group].every(mine) ? 2 : 1);
  }
  if (q.type === "road") return ROAD_RENT[ROADS.filter(mine).length] || 0;
  if (q.type === "utility") {
    const d = st.turn && st.turn.dice ? st.turn.dice[0] + st.turn.dice[1] : 7;
    return d * (UTILITY_MULT[UTILS.filter(mine).length] || 0);
  }
  return 0;
}

// mod (from a "nearest" card): {rentTimes} for roads, {diceTimes} for utilities
function land(st, p, depth, mod = null) {
  const i = p.pos;
  const q = SQUARES[i];
  switch (q.type) {
    case "property":
    case "road":
    case "utility": {
      const own = st.sq[i];
      if (!own) { st.pendingBuy = { square: i, price: q.price }; return; }
      if (own.o === p.id || own.m) return;
      const owner = player(st, own.o);
      if (!owner || owner.bankrupt) return;
      if (owner.inW && st.settings.wildernessRent === false) return;
      let amount;
      if (q.type === "utility" && mod && mod.diceTimes) {
        const d1 = die(), d2 = die();
        emit(st, "roll", { playerId: p.id, d1, d2, doubles: d1 === d2, purpose: "card" });
        amount = (d1 + d2) * mod.diceTimes;
      } else {
        amount = rentFor(st, i, own);
        if (q.type === "road" && mod && mod.rentTimes) amount *= mod.rentTimes;
      }
      charge(st, p.id, owner.id, amount, "rent", { square: i });
      return;
    }
    case "card":
      if (depth > 0) return; // card moves resolve one level deep
      drawCard(st, p, q.deck, depth);
      return;
    case "tax":
      charge(st, p.id, null, q.amount, "tax", { pot: st.settings.pot });
      return;
    case "whale":
      sendToWilderness(st, p, "whale");
      return;
    case "sabbath":
      if (st.settings.pot && st.pot > 0) {
        const a = st.pot;
        st.pot = 0;
        p.cash += a;
        emit(st, "pay", { fromId: null, toId: p.id, amount: a, reason: "pot", fromPot: true });
      }
      return;
    default:
      return;
  }
}

function countBuildings(st, pid) {
  let houses = 0, hotels = 0;
  for (const s of Object.values(st.sq)) {
    if (s.o !== pid || !s.l) continue;
    if (s.l >= RULES.maxLevel) hotels += 1;
    else houses += s.l;
  }
  return { houses, hotels };
}

function drawCard(st, p, deck, depth) {
  const arr = st.decks[deck];
  if (!arr || !arr.length) return;
  const id = arr.shift();
  const card = CARD[id];
  emit(st, "card", { playerId: p.id, deck, cardId: id });
  if (!card) return;
  const e = card.effect;
  if (e.type === "freeCard") { p.cards.push(id); return; }
  arr.push(id);
  const others = () => live(st).filter((o) => o.id !== p.id).sort((a, b) => a.seat - b.seat);
  switch (e.type) {
    case "money":
      if (e.amount >= 0) gain(st, p, e.amount, "card");
      else charge(st, p.id, null, -e.amount, "card", { pot: st.settings.pot });
      return;
    case "collectEach":
      for (const o of others()) charge(st, o.id, p.id, e.amount, "card");
      return;
    case "payEach":
      for (const o of others()) charge(st, p.id, o.id, e.amount, "card");
      return;
    case "moveTo": {
      const steps = ((((e.to - p.pos) % N) + N) % N) || N;
      moveSteps(st, p, steps, "jump");
      land(st, p, depth + 1);
      return;
    }
    case "moveBy":
      if (!e.steps) return;
      moveSteps(st, p, e.steps, e.steps < 0 ? "back" : "walk");
      land(st, p, depth + 1);
      return;
    case "nearest": {
      const list = e.kind === "road" ? ROADS : UTILS;
      let best = N;
      for (const j of list) best = Math.min(best, ((((j - p.pos) % N) + N) % N) || N);
      moveSteps(st, p, best, "jump");
      land(st, p, depth + 1, { rentTimes: e.rentTimes || 0, diceTimes: e.diceTimes || 0 });
      return;
    }
    case "wilderness":
      sendToWilderness(st, p, "card");
      return;
    case "repairs": {
      const { houses, hotels } = countBuildings(st, p.id);
      charge(st, p.id, null, houses * e.house + hotels * e.hotel, "card", { pot: st.settings.pot });
      return;
    }
    case "percent": {
      const amt = Math.floor((Math.max(0, p.cash) * e.pct) / 100 / 5) * 5;
      charge(st, p.id, null, amt, "card", { pot: st.settings.pot });
      return;
    }
    default:
      return;
  }
}

// ---------- auction ----------
function endAuction(st) {
  const a = st.auction;
  if (!a) return;
  st.auction = null;
  const w = player(st, a.highBidderId);
  if (w && !w.bankrupt && a.highBid > 0 && w.cash >= a.highBid && !st.sq[a.square]) {
    w.cash -= a.highBid;
    st.sq[a.square] = { o: w.id, l: 0, m: false };
    emit(st, "pay", { fromId: w.id, toId: null, amount: a.highBid, reason: "auction" });
    emit(st, "auctionEnd", { square: a.square, winnerId: w.id, amount: a.highBid });
  } else {
    emit(st, "auctionEnd", { square: a.square, winnerId: null, amount: 0 });
  }
  proceed(st);
}
function checkAuctionEnd(st) {
  const a = st.auction;
  if (!a) return;
  const need = live(st).filter((p) => p.id !== a.highBidderId);
  if (need.every((p) => a.passed.includes(p.id))) endAuction(st);
}

// ---------- buildings ↔ stock ----------
// removes every building of pid; returns {refund}; buildings go back to the bank's stock
function stripBuildings(st, pid) {
  let total = 0;
  for (const [k, s] of Object.entries(st.sq)) {
    if (s.o !== pid || !s.l) continue;
    const q = SQUARES[k];
    const refund = s.l * half(q.group);
    if (s.l >= RULES.maxLevel) st.supply.hotel += 1;
    else st.supply.house += s.l;
    s.l = 0;
    total += refund;
    const p = player(st, pid);
    p.cash += refund;
    emit(st, "sell", { playerId: pid, square: Number(k), level: 0, amount: refund });
  }
  return total;
}
function cleanFees(st) {
  st.mfees = st.mfees.filter((f) => {
    const s = st.sq[f.square];
    const p = player(st, f.playerId);
    return s && s.o === f.playerId && s.m && p && !p.bankrupt;
  });
}
function addFee(st, pid, i) {
  const q = SQUARES[i];
  st.mfees = st.mfees.filter((f) => f.square !== i);
  st.mfees.push({ playerId: pid, square: i, fee: feeOf(q), liftCost: liftCost(q) });
}
const hasFees = (st, pid) => st.mfees.some((f) => f.playerId === pid);

// ---------- bankruptcy ----------
function goBankrupt(st, pid, toId, opts = {}) {
  const p = player(st, pid);
  if (!p || p.bankrupt) return;
  const creditor = toId && toId !== pid ? player(st, toId) : null;
  const cred = creditor && !creditor.bankrupt ? creditor : null;
  // buildings go back to the bank at half price first
  stripBuildings(st, pid);
  if (p.cash > 0) {
    const amount = p.cash;
    if (cred) cred.cash += amount;
    p.cash = 0;
    emit(st, "pay", { fromId: pid, toId: cred ? cred.id : null, amount, reason: "debt" });
  }
  const squares = [];
  const toAuction = !cred && !opts.noAuction && st.settings.auction && st.phase === "playing";
  for (const [k, s] of Object.entries(st.sq)) {
    if (s.o !== pid) continue;
    const i = Number(k);
    squares.push(i);
    if (cred) {
      s.o = cred.id;
      if (s.m) addFee(st, cred.id, i);
    } else {
      delete st.sq[k];
      if (toAuction) st.aq.push({ square: i, fromId: pid });
    }
  }
  if (cred) cred.cards.push(...p.cards);
  else for (const id of p.cards) if (CARD_DECK[id]) st.decks[CARD_DECK[id]].push(id);
  p.cards = [];
  p.bankrupt = true;
  p.inW = false;
  p.wTries = 0;
  p.ready = false;
  p.auto = false;
  st.outN = (st.outN || 0) + 1;
  p.out = st.outN;
  st.trades = st.trades.filter((t) => t.fromId !== pid && t.toId !== pid);
  st.q = st.q.filter((it) => it.f !== pid && it.t !== pid);
  st.mfees = st.mfees.filter((f) => f.playerId !== pid);
  cleanFees(st);
  if (st.debt && (st.debt.playerId === pid || st.debt.toId === pid)) st.debt = null;
  if (st.auction) {
    st.auction.passed = st.auction.passed.filter((x) => x !== pid);
    if (st.auction.highBidderId === pid) { st.auction.highBidderId = null; st.auction.highBid = 0; }
  }
  emit(st, "bankrupt", { playerId: pid, toId: cred ? cred.id : null, squares });
}
function afterBankrupt(st, pid) {
  if (st.phase !== "playing") return;
  if (live(st).length <= 1) return finish(st, "lastStanding");
  if (st.turn && st.turn.playerId === pid) {
    if (st.auction) {
      const s = st.auction.square;
      st.auction = null;
      emit(st, "auctionEnd", { square: s, winnerId: null, amount: 0 });
    }
    return nextTurn(st);
  }
  if (st.auction) checkAuctionEnd(st);
  proceed(st);
}
function payDebtNow(st, p) {
  const d = st.debt;
  const to = player(st, d.toId);
  p.cash -= d.amount;
  if (to && !to.bankrupt) to.cash += d.amount;
  else if (d.pot) st.pot += d.amount;
  emit(st, "pay", { fromId: p.id, toId: to && !to.bankrupt ? to.id : null, amount: d.amount, reason: "debt", ...(d.pot && !to ? { toPot: true } : {}) });
  st.debt = null;
  proceed(st);
}
// endless mode: sell everything, mortgage everything, pay what there is; the bank pays the rest
function doForgive(st, p) {
  const d = st.debt;
  stripBuildings(st, p.id);
  for (const [k, s] of Object.entries(st.sq)) {
    if (s.o !== p.id || s.m) continue;
    const q = SQUARES[k];
    s.m = true;
    p.cash += q.mortgage;
    emit(st, "mortgage", { playerId: p.id, square: Number(k), amount: q.mortgage });
  }
  const to = player(st, d.toId);
  const cred = to && !to.bankrupt ? to : null;
  const paid = Math.min(p.cash, d.amount);
  if (paid > 0) {
    p.cash -= paid;
    if (cred) cred.cash += paid;
    else if (d.pot) st.pot += paid;
    emit(st, "pay", { fromId: p.id, toId: cred ? cred.id : null, amount: paid, reason: "debt", ...(d.pot && !cred ? { toPot: true } : {}) });
  }
  const bank = d.amount - paid;
  if (bank > 0 && cred) {
    cred.cash += bank;
    emit(st, "pay", { fromId: null, toId: cred.id, amount: bank, reason: "forgive" });
  }
  p.forgiven = (p.forgiven || 0) + bank;
  emit(st, "forgive", { playerId: p.id, toId: cred ? cred.id : null, amount: bank });
  st.debt = null;
  proceed(st);
}
// one step of raising money for a debt: mortgage a square in a group without buildings, else sell a building
function raiseStep(st, p) {
  const mine = Object.keys(st.sq).map(Number).filter((i) => st.sq[i].o === p.id);
  const free = mine.filter((i) => !st.sq[i].m && !groupHasBuildings(st, i)).sort((a, b) => SQUARES[a].mortgage - SQUARES[b].mortgage);
  if (free.length) return !ACTIONS.mortgage(st, p, { square: free[0] }).error;
  for (const i of mine) {
    const s = st.sq[i];
    if (!s.l) continue;
    const g = GROUP_SQ[SQUARES[i].group];
    if (s.l < Math.max(...g.map((j) => (st.sq[j] ? st.sq[j].l : 0)))) continue;
    if (!ACTIONS.sell(st, p, { square: i }).error) return true;
  }
  return false;
}
function forceDebt(st, p) {
  const d = st.debt;
  if (!d) return;
  if (endless(st)) {
    for (let g = 0; g < 80 && st.debt === d && p.cash < d.amount && maxRaise(st, p.id) >= d.amount; g++) if (!raiseStep(st, p)) break;
    if (st.debt !== d) return;
    if (p.cash >= d.amount) return payDebtNow(st, p);
    return doForgive(st, p);
  }
  if (p.cash >= d.amount) return payDebtNow(st, p);
  goBankrupt(st, p.id, d.toId);
  afterBankrupt(st, p.id);
}

// ---------- trade checks ----------
function normSide(x) {
  if (x == null) x = {};
  if (typeof x !== "object") return null;
  const money = x.money == null || x.money === "" ? 0 : toInt(x.money);
  const cards = x.cards == null || x.cards === "" ? 0 : toInt(x.cards);
  if (money === null || money < 0 || cards === null || cards < 0) return null;
  const raw = x.squares == null ? [] : x.squares;
  if (!Array.isArray(raw) || raw.length > N) return null;
  const squares = [];
  for (const s of raw) {
    const i = sqIndex(s);
    if (i === null) return null;
    if (!squares.includes(i)) squares.push(i);
  }
  squares.sort((a, b) => a - b);
  return { squares, money, cards };
}
function groupHasBuildings(st, i) {
  const q = SQUARES[i];
  if (q.type !== "property") return false;
  return GROUP_SQ[q.group].some((j) => st.sq[j] && st.sq[j].l > 0);
}
function checkSide(st, owner, side, payCheck) {
  for (const i of side.squares) {
    const s = st.sq[i];
    if (!TRADABLE.has(SQUARES[i].type) || !s || s.o !== owner.id)
      return fail("tradeNotOwned", `${owner.name}님의 땅이 아닌 곳이 들어 있어요`, "A square in the offer isn't owned by that player");
    if (groupHasBuildings(st, i))
      return fail("tradeBuildings", "건물이 있는 색깔 묶음의 땅은 거래할 수 없어요. 먼저 건물을 팔아 주세요", "Squares in a group with buildings can't be traded");
    if (st.mfees.some((f) => f.square === i))
      return fail("tradeFeePending", "저당 수수료를 아직 정하지 않은 땅은 거래할 수 없어요", "Decide the mortgage fee on that square first");
  }
  if (side.cards > owner.cards.length)
    return fail("tradeCards", `${owner.name}님에게 구원의 손길 카드가 모자라요`, "Not enough get-out cards");
  if (payCheck && side.money > owner.cash)
    return fail("tradeMoney", `${owner.name}님의 달란트가 모자라요`, "Not enough money for this trade");
  return null;
}
function validateTrade(st, from, to, give, get, full) {
  if (!from || from.bankrupt || !to || to.bankrupt)
    return fail("tradePlayer", "거래할 수 없는 사람이에요", "That player can't trade");
  if (!give.squares.length && !give.money && !give.cards && !get.squares.length && !get.money && !get.cards)
    return fail("tradeEmpty", "주고받을 것을 하나 이상 골라 주세요", "Pick at least one thing to trade");
  const err = checkSide(st, from, give, true) || checkSide(st, to, get, full);
  if (err) return err;
  // while a player is in debt, a trade must not take raisable value (money, unmortgaged squares) away from them:
  // it would shrink what the creditor gets, and in endless mode the bank's 은혜의 탕감 would pay it a second time
  if (st.debt && (st.debt.playerId === from.id || st.debt.playerId === to.id)) {
    const val = (side) => side.money + side.squares.reduce((a, i) => a + (st.sq[i] && !st.sq[i].m ? SQUARES[i].mortgage : 0), 0);
    const isFrom = st.debt.playerId === from.id;
    const net = isFrom ? val(get) - val(give) : val(give) - val(get);
    if (net < 0)
      return fail("tradeInDebt", "빚을 갚는 중에는 내 몫이 줄어드는 거래를 할 수 없어요", "While in debt, a trade can't leave the debtor with less");
  }
  return null;
}
function doTrade(st, from, to, give, get) {
  from.cash -= give.money; to.cash += give.money;
  to.cash -= get.money; from.cash += get.money;
  for (const i of give.squares) { st.sq[i].o = to.id; if (st.sq[i].m) addFee(st, to.id, i); }
  for (const i of get.squares) { st.sq[i].o = from.id; if (st.sq[i].m) addFee(st, from.id, i); }
  to.cards.push(...from.cards.splice(0, give.cards));
  from.cards.push(...to.cards.splice(0, get.cards));
}

// ---------- guards ----------
const notLobby = () => fail("notLobby", "게임이 이미 시작됐어요", "The game has already started");
const notPlaying = () => fail("notPlaying", "지금은 게임 중이 아니에요", "No game is running");
const notHost = () => fail("notHost", "방장만 할 수 있어요", "Only the host can do that");
const outPlayer = () => fail("bankrupt", "파산해서 지금은 구경만 할 수 있어요", "You're out of the game — watching only");
const notYourTurn = () => fail("notYourTurn", "내 차례가 아니에요", "It's not your turn");
const wrongStage = () => fail("wrongStage", "지금은 할 수 없어요", "You can't do that right now");
const noCash = () => fail("noCash", "달란트가 모자라요", "Not enough money");
const feesFirst = () => fail("feesFirst", "먼저 넘겨받은 저당 땅의 수수료를 정해 주세요", "First decide on the mortgaged squares you received");

function myTurnFree(st, me) {
  return st.phase === "playing" && st.turn && st.turn.playerId === me.id && st.turn.stage !== "auction" && st.turn.stage !== "debt";
}
const isDebtor = (st, me) => st.phase === "playing" && st.debt && st.debt.playerId === me.id;

function ownSquare(st, me, body) {
  const i = sqIndex(body.square);
  if (i === null) return { err: fail("badSquare", "칸을 다시 골라 주세요", "Pick a square") };
  const s = st.sq[i];
  if (!s || s.o !== me.id) return { err: fail("notOwner", "내 땅이 아니에요", "You don't own that square") };
  return { i, s, q: SQUARES[i] };
}

// ---------- actions ----------
const ACTIONS = {
  state() { return {}; },

  // ----- lobby -----
  ready(st, me, body) {
    if (st.phase !== "lobby") return notLobby();
    me.ready = !!body.ready;
    return {};
  },
  pickToken(st, me, body) {
    if (st.phase !== "lobby") return notLobby();
    const k = body.tokenKey;
    if (typeof k !== "string" || !TOKENS[k]) return fail("badToken", "말을 다시 골라 주세요", "Pick a token");
    if (st.players.some((p) => p.id !== me.id && p.tokenKey === k))
      return fail("tokenTaken", "다른 사람이 이미 고른 말이에요", "Someone already picked that token");
    me.tokenKey = k;
    return {};
  },
  settings(st, me, body) {
    if (st.phase !== "lobby") return notLobby();
    if (st.hostId !== me.id) return notHost();
    const s = body.settings;
    if (!s || typeof s !== "object") return fail("badSettings", "설정을 다시 확인해 주세요", "Check the settings");
    const next = { ...st.settings };
    if ("startMoney" in s) {
      const m = toInt(s.startMoney);
      if (m === null || m < START_MONEY.min || m > START_MONEY.max || m % START_MONEY.step)
        return fail("badStartMoney", "시작 달란트는 1000~3000 사이, 100 단위로 정해 주세요", "Starting money must be 1000–3000 in steps of 100");
      next.startMoney = m;
    }
    if ("roundLimit" in s) {
      const r = toInt(s.roundLimit);
      if (r === null || !ROUND_LIMITS.includes(r))
        return fail("badRoundLimit", "라운드 수는 없음, 10, 15, 20, 25, 30 중에서 골라 주세요", "Round limit must be none, 10, 15, 20, 25 or 30");
      next.roundLimit = r;
    }
    if ("mode" in s) {
      if (!MODES.includes(s.mode)) return fail("badMode", "게임 방식은 클래식이나 무제한 중에서 골라 주세요", "Mode must be classic or endless");
      next.mode = s.mode;
    }
    for (const k of BOOL_SETTINGS) {
      if (!(k in s)) continue;
      if (typeof s[k] !== "boolean") return fail("badSettings", "설정을 다시 확인해 주세요", "Check the settings");
      next[k] = s[k];
    }
    st.settings = next;
    for (const p of st.players) p.cash = next.startMoney;
    return {};
  },
  addBot(st, me) {
    if (st.phase !== "lobby") return notLobby();
    if (st.hostId !== me.id) return notHost();
    if (st.players.length >= RULES.maxPlayers)
      return fail("roomFull", `방이 가득 찼어요 (최대 ${RULES.maxPlayers}명)`, `The room is full (max ${RULES.maxPlayers})`);
    let k = 1;
    while (st.players.some((p) => sameName(p.name, `AI 순례자 ${k}`))) k++;
    const p = newPlayer(st, `AI 순례자 ${k}`, null);
    p.isBot = true;
    p.ready = true;
    emit(st, "addBot", { playerId: p.id, name: p.name });
    return {};
  },
  setAuto(st, me, body) {
    if (st.phase === "ended") return notPlaying();
    const target = body.targetId ? player(st, body.targetId) : me;
    if (!target) return fail("noPlayer", "그런 사람이 없어요", "No such player");
    if (target.isBot) return fail("autoBot", "AI 순례자는 언제나 스스로 움직여요", "AI players always play by themselves");
    if (target.bankrupt) return fail("alreadyOut", "이미 게임에서 나간 사람이에요", "That player is already out");
    if (target.id !== me.id && st.hostId !== me.id) {
      const away = NOW - (target.lastSeen || 0) > AUTO_AFK_MS;
      if (!(endless(st) && away))
        return fail("autoOther", "다른 사람의 자동 진행은 방장만 바꿀 수 있어요 (무제한 모드에서는 5분 넘게 자리를 비운 사람도 바꿀 수 있어요)", "Only the host can change someone else's auto-play");
    }
    const on = !!body.on;
    if (!!target.auto === on) return {};
    target.auto = on;
    emit(st, "auto", { playerId: target.id, on, byId: me.id });
    return {};
  },
  kick(st, me, body) {
    if (st.hostId !== me.id) return notHost();
    const t = player(st, body.targetId);
    if (!t) return fail("noPlayer", "그런 사람이 없어요", "No such player");
    if (t.id === me.id) return fail("kickSelf", "자기 자신은 내보낼 수 없어요", "You can't remove yourself");
    if (st.phase === "lobby") {
      st.players = st.players.filter((p) => p.id !== t.id);
      reseat(st);
      emit(st, "kick", { playerId: t.id, name: t.name });
      return {};
    }
    if (st.phase !== "playing") return wrongStage();
    if (t.bankrupt) return fail("alreadyOut", "이미 게임에서 나간 사람이에요", "That player is already out");
    emit(st, "kick", { playerId: t.id, name: t.name });
    goBankrupt(st, t.id, null, { noAuction: endless(st) });
    afterBankrupt(st, t.id);
    return {};
  },
  leave(st, me) {
    if (st.phase !== "lobby") return {}; // in game the phone just forgets the session
    st.players = st.players.filter((p) => p.id !== me.id);
    reseat(st);
    if (st.hostId === me.id) st.hostId = firstHuman(st);
    emit(st, "leave", { playerId: me.id, name: me.name });
    return {};
  },
  start(st, me) {
    if (st.phase !== "lobby") return notLobby();
    if (st.hostId !== me.id) return notHost();
    if (st.players.length < RULES.minPlayers) return fail("needPlayers", `${RULES.minPlayers}명 이상 모여야 시작할 수 있어요`, `Need at least ${RULES.minPlayers} players`);
    if (st.players.some((p) => p.id !== me.id && !p.ready && !p.isBot)) return fail("notReady", "아직 준비하지 않은 사람이 있어요", "Not everyone is ready");
    const ps = shuffle([...st.players]);
    ps.forEach((p, i) => {
      Object.assign(p, { seat: i, color: PLAYER_COLORS[i % PLAYER_COLORS.length], cash: st.settings.startMoney, pos: 0, inW: false, wTries: 0, cards: [], bankrupt: false, out: 0, emote: null, forgiven: 0 });
    });
    st.players = ps;
    Object.assign(st, { sq: {}, trades: [], q: [], debt: null, auction: null, aq: [], mfees: [], pendingBuy: null, pot: 0, result: null, outN: 0, paused: null, botAt: 0, supply: { ...SUPPLY } });
    st.decks = { grace: shuffle(freshDeck("grace")), word: shuffle(freshDeck("word")) };
    st.phase = "playing";
    emit(st, "start", {});
    setTurn(st, ps[0], 1);
    return {};
  },

  // ----- save / resume -----
  pause(st, me) {
    if (st.phase !== "playing") return notPlaying();
    if (st.hostId !== me.id) return notHost();
    if (st.paused) return fail("alreadyPaused", "이미 저장되어 멈춰 있어요", "Already paused");
    st.paused = { at: NOW, by: me.id };
    emit(st, "pause", { playerId: me.id });
    return {};
  },
  resume(st, me) {
    if (st.phase !== "playing") return notPlaying();
    if (st.hostId !== me.id) return notHost();
    if (!st.paused) return fail("notPaused", "멈춰 있는 게임이 아니에요", "The game isn't paused");
    const gap = Math.max(0, NOW - st.paused.at);
    if (st.auction) st.auction.endsAt += gap; // the auction clock stood still while paused
    st.paused = null;
    st.botAt = NOW;
    emit(st, "resume", { playerId: me.id });
    return {};
  },

  // ----- turn -----
  roll(st, me) {
    if (st.phase !== "playing") return notPlaying();
    if (me.bankrupt) return outPlayer();
    const t = st.turn;
    if (t.playerId !== me.id) return notYourTurn();
    if (t.stage !== "roll" && t.stage !== "wilderness") return wrongStage();
    if (hasFees(st, me.id)) return feesFirst();
    const d1 = die(), d2 = die();
    const dbl = d1 === d2;
    t.dice = [d1, d2];
    t.base = null;
    emit(st, "roll", { playerId: me.id, d1, d2, doubles: dbl });
    if (t.stage === "roll") {
      if (dbl) {
        t.doubles += 1;
        if (t.doubles >= 3) {
          sendToWilderness(st, me, "doubles");
          proceed(st);
          return {};
        }
      }
      t.again = dbl;
      moveSteps(st, me, d1 + d2, "walk");
      land(st, me, 0);
      proceed(st);
      return {};
    }
    // in 광야: try for doubles
    t.again = false;
    if (dbl) {
      leaveWilderness(st, me, "doubles");
      moveSteps(st, me, d1 + d2, "walk");
      land(st, me, 0);
    } else {
      me.wTries += 1;
      if (me.wTries >= RULES.wildernessMaxTries) {
        charge(st, me.id, null, RULES.wildernessFine, "fine", { pot: st.settings.pot });
        t.after = { t: "leave", how: "forced", steps: d1 + d2 };
      }
    }
    proceed(st);
    return {};
  },
  buy(st, me) {
    if (st.phase !== "playing") return notPlaying();
    const t = st.turn;
    if (t.playerId !== me.id) return notYourTurn();
    if (t.stage !== "buy" || !st.pendingBuy) return wrongStage();
    const { square, price } = st.pendingBuy;
    if (me.cash < price) return fail("noCashBuy", "달란트가 모자라요. 저당을 잡히거나 안 사기를 골라 주세요", "Not enough money — mortgage something or decline");
    me.cash -= price;
    st.sq[square] = { o: me.id, l: 0, m: false };
    st.pendingBuy = null;
    emit(st, "buy", { playerId: me.id, square, price });
    proceed(st);
    return {};
  },
  decline(st, me) {
    if (st.phase !== "playing") return notPlaying();
    const t = st.turn;
    if (t.playerId !== me.id) return notYourTurn();
    if (t.stage !== "buy" || !st.pendingBuy) return wrongStage();
    const { square } = st.pendingBuy;
    st.pendingBuy = null;
    if (st.settings.auction) {
      st.auction = { square, highBid: 0, highBidderId: null, endsAt: NOW + AUCTION_FIRST_MS, passed: [] };
      emit(st, "auctionStart", { square });
    }
    proceed(st);
    return {};
  },
  bid(st, me, body) {
    if (st.phase !== "playing") return notPlaying();
    if (me.bankrupt) return outPlayer();
    const a = st.auction;
    if (!a) return fail("noAuction", "경매가 이미 끝났어요", "The auction is over");
    const amount = toInt(body.amount);
    if (a.highBidderId === me.id) return fail("alreadyHigh", "이미 가장 높게 부른 사람이에요", "You already have the top bid");
    const min = Math.max(MIN_BID, a.highBid + 1);
    if (amount === null || amount < min)
      return fail("bidLow", `${min}달란트 이상 불러 주세요`, `Bid at least ${min}`, { min });
    if (amount > me.cash) return fail("bidCash", "가진 달란트보다 많이 부를 수 없어요", "You can't bid more than you have");
    a.highBid = amount;
    a.highBidderId = me.id;
    a.endsAt = NOW + AUCTION_BID_MS;
    a.passed = [];
    emit(st, "bid", { playerId: me.id, amount });
    return {};
  },
  passBid(st, me) {
    if (st.phase !== "playing") return notPlaying();
    if (me.bankrupt) return outPlayer();
    const a = st.auction;
    if (!a) return fail("noAuction", "경매가 이미 끝났어요", "The auction is over");
    if (a.highBidderId === me.id) return fail("highCantPass", "가장 높게 부른 사람은 포기할 수 없어요", "The top bidder can't pass");
    if (!a.passed.includes(me.id)) a.passed.push(me.id);
    checkAuctionEnd(st);
    return {};
  },
  payFine(st, me) {
    if (st.phase !== "playing") return notPlaying();
    const t = st.turn;
    if (t.playerId !== me.id) return notYourTurn();
    if (t.stage !== "wilderness" || !me.inW) return wrongStage();
    const fine = RULES.wildernessFine;
    if (me.cash < fine) return noCash();
    me.cash -= fine;
    if (st.settings.pot) st.pot += fine;
    emit(st, "pay", { fromId: me.id, toId: null, amount: fine, reason: "fine", ...(st.settings.pot ? { toPot: true } : {}) });
    leaveWilderness(st, me, "fine");
    t.stage = "roll";
    t.base = "roll";
    return {};
  },
  useCard(st, me) {
    if (st.phase !== "playing") return notPlaying();
    const t = st.turn;
    if (t.playerId !== me.id) return notYourTurn();
    if (t.stage !== "wilderness" || !me.inW) return wrongStage();
    if (!me.cards.length) return fail("noCard", "구원의 손길 카드가 없어요", "You don't have a get-out card");
    const id = me.cards.shift();
    if (CARD_DECK[id]) st.decks[CARD_DECK[id]].push(id);
    leaveWilderness(st, me, "card");
    t.stage = "roll";
    t.base = "roll";
    return {};
  },
  endTurn(st, me) {
    if (st.phase !== "playing") return notPlaying();
    const t = st.turn;
    if (t.playerId !== me.id) return notYourTurn();
    if (t.stage !== "done") return t.stage === "roll" ? fail("mustRoll", "먼저 주사위를 굴려 주세요", "Roll first") : wrongStage();
    if (hasFees(st, me.id)) return feesFirst();
    nextTurn(st);
    return {};
  },

  // ----- property management -----
  build(st, me, body) {
    if (st.phase !== "playing") return notPlaying();
    if (me.bankrupt) return outPlayer();
    const r = ownSquare(st, me, body);
    if (r.err) return r.err;
    const { i, s, q } = r;
    if (!myTurnFree(st, me)) return fail("buildTurn", "건물은 내 차례에만 지을 수 있어요", "You can build only on your turn");
    if (hasFees(st, me.id)) return feesFirst();
    if (q.type !== "property") return fail("buildType", "이 칸에는 건물을 지을 수 없어요", "You can't build here");
    const group = GROUP_SQ[q.group];
    if (!group.every((j) => st.sq[j] && st.sq[j].o === me.id))
      return fail("buildGroup", "같은 색 땅을 모두 가져야 지을 수 있어요", "You need the whole color group");
    if (group.some((j) => st.sq[j].m)) return fail("buildMortgaged", "저당 잡힌 땅이 있는 묶음에는 지을 수 없어요", "Lift the mortgages in this group first");
    if (s.l >= RULES.maxLevel) return fail("buildMax", "이미 성전이 세워졌어요", "Already at the top level");
    if (st.settings.evenBuild && s.l > Math.min(...group.map((j) => st.sq[j].l)))
      return fail("buildEven", "고르게 지어야 해요. 같은 색의 다른 땅에 먼저 지어 주세요", "Build evenly across the group");
    const toHotel = s.l + 1 >= RULES.maxLevel;
    if (toHotel ? st.supply.hotel < 1 : st.supply.house < 1)
      return toHotel
        ? fail("noHotelStock", "은행에 남은 성전이 없어요. 누군가 성전을 팔 때까지 기다려 주세요", "The bank has no temples left")
        : fail("noHouseStock", "은행에 남은 기도처가 없어요. 누군가 기도처를 팔 때까지 기다려 주세요", "The bank has no prayer houses left");
    const cost = GROUPS[q.group].build;
    if (me.cash < cost) return noCash();
    me.cash -= cost;
    if (toHotel) { st.supply.hotel -= 1; st.supply.house += RULES.maxLevel - 1; }
    else st.supply.house -= 1;
    s.l += 1;
    emit(st, "pay", { fromId: me.id, toId: null, amount: cost, reason: "build" });
    emit(st, "build", { playerId: me.id, square: i, level: s.l });
    return {};
  },
  sell(st, me, body) {
    if (st.phase !== "playing") return notPlaying();
    if (me.bankrupt) return outPlayer();
    const r = ownSquare(st, me, body);
    if (r.err) return r.err;
    const { i, s, q } = r;
    if (!myTurnFree(st, me) && !isDebtor(st, me)) return fail("sellTurn", "내 차례이거나 빚을 갚을 때만 팔 수 있어요", "Sell on your turn or while in debt");
    if (q.type !== "property" || !s.l) return fail("sellNone", "팔 건물이 없어요", "No building to sell");
    if (st.settings.evenBuild && s.l < Math.max(...GROUP_SQ[q.group].map((j) => (st.sq[j] ? st.sq[j].l : 0))))
      return fail("sellEven", "고르게 팔아야 해요. 건물이 더 많은 땅부터 팔아 주세요", "Sell evenly across the group");
    let level;
    if (s.l >= RULES.maxLevel) {
      // a temple turns back into 4 prayer houses — as many as the bank still has
      level = Math.min(RULES.maxLevel - 1, st.supply.house);
      st.supply.hotel += 1;
      st.supply.house -= level;
    } else {
      level = s.l - 1;
      st.supply.house += 1;
    }
    const refund = (s.l - level) * half(q.group);
    const short = s.l - level > 1;
    s.l = level;
    me.cash += refund;
    emit(st, "sell", { playerId: me.id, square: i, level, amount: refund, ...(short ? { short: true } : {}) });
    return {};
  },
  mortgage(st, me, body) {
    if (st.phase !== "playing") return notPlaying();
    if (me.bankrupt) return outPlayer();
    const r = ownSquare(st, me, body);
    if (r.err) return r.err;
    const { i, s, q } = r;
    if (!myTurnFree(st, me) && !isDebtor(st, me)) return fail("mortgageTurn", "내 차례이거나 빚을 갚을 때만 저당 잡힐 수 있어요", "Mortgage on your turn or while in debt");
    if (s.m) return fail("alreadyMortgaged", "이미 저당 잡힌 땅이에요", "Already mortgaged");
    if (groupHasBuildings(st, i)) return fail("mortgageBuildings", "같은 색 묶음의 건물을 먼저 팔아 주세요", "Sell the buildings in this group first");
    s.m = true;
    me.cash += q.mortgage;
    emit(st, "mortgage", { playerId: me.id, square: i, amount: q.mortgage });
    return {};
  },
  unmortgage(st, me, body) {
    if (st.phase !== "playing") return notPlaying();
    if (me.bankrupt) return outPlayer();
    const r = ownSquare(st, me, body);
    if (r.err) return r.err;
    const { i, s, q } = r;
    const pendingFee = st.mfees.some((f) => f.playerId === me.id && f.square === i);
    if (!myTurnFree(st, me) && !pendingFee) return fail("unmortgageTurn", "저당은 내 차례에만 풀 수 있어요", "Lift mortgages on your turn");
    if (!s.m) return fail("notMortgaged", "저당 잡힌 땅이 아니에요", "Not mortgaged");
    const cost = liftCost(q);
    if (me.cash < cost) return noCash();
    me.cash -= cost;
    s.m = false;
    if (pendingFee) {
      st.mfees = st.mfees.filter((f) => f.square !== i);
      emit(st, "pay", { fromId: me.id, toId: null, amount: cost, reason: "unmortgage" });
      emit(st, "mortgageFee", { playerId: me.id, square: i, lift: true, amount: cost });
      emit(st, "unmortgage", { playerId: me.id, square: i });
      return {};
    }
    emit(st, "pay", { fromId: me.id, toId: null, amount: cost, reason: "unmortgage" });
    emit(st, "unmortgage", { playerId: me.id, square: i });
    return {};
  },
  mortgageFee(st, me, body) {
    if (st.phase !== "playing") return notPlaying();
    if (me.bankrupt) return outPlayer();
    const i = sqIndex(body.square);
    const f = i === null ? null : st.mfees.find((x) => x.playerId === me.id && x.square === i);
    if (!f) return fail("noFee", "정할 저당 수수료가 없어요", "No mortgage fee to decide there");
    const s = st.sq[i];
    if (body.lift) {
      if (me.cash < f.liftCost) return noCash();
      me.cash -= f.liftCost;
      s.m = false;
      st.mfees = st.mfees.filter((x) => x !== f);
      emit(st, "pay", { fromId: me.id, toId: null, amount: f.liftCost, reason: "unmortgage" });
      emit(st, "mortgageFee", { playerId: me.id, square: i, lift: true, amount: f.liftCost });
      emit(st, "unmortgage", { playerId: me.id, square: i });
      return {};
    }
    st.mfees = st.mfees.filter((x) => x !== f);
    emit(st, "mortgageFee", { playerId: me.id, square: i, lift: false, amount: f.fee });
    if (me.cash >= f.fee) {
      me.cash -= f.fee;
      emit(st, "pay", { fromId: me.id, toId: null, amount: f.fee, reason: "mortgageFee" });
      return {};
    }
    // can't pay: it becomes a debt to the bank (made as soon as the table is free)
    charge(st, me.id, null, f.fee, "mortgageFee");
    proceed(st);
    return {};
  },

  // ----- debt -----
  payDebt(st, me) {
    if (st.phase !== "playing") return notPlaying();
    if (!isDebtor(st, me)) return fail("noDebt", "갚을 빚이 없어요", "You have no debt");
    if (me.cash < st.debt.amount) return fail("debtCash", "아직 달란트가 모자라요. 건물을 팔거나 저당을 잡혀 보세요", "Still not enough — sell or mortgage first");
    payDebtNow(st, me);
    return {};
  },
  bankrupt(st, me) {
    if (st.phase !== "playing") return notPlaying();
    if (!isDebtor(st, me)) return fail("noDebt", "갚을 빚이 없어요", "You have no debt");
    if (endless(st))
      return fail("noBankruptEndless", "무제한 모드에서는 파산하지 않아요. 갚을 길이 없으면 은혜의 탕감을 받으세요", "No bankruptcy in endless mode — ask for forgiveness instead");
    goBankrupt(st, me.id, st.debt.toId);
    afterBankrupt(st, me.id);
    return {};
  },
  forgive(st, me) {
    if (st.phase !== "playing") return notPlaying();
    if (!isDebtor(st, me)) return fail("noDebt", "갚을 빚이 없어요", "You have no debt");
    if (!endless(st)) return fail("forgiveClassic", "은혜의 탕감은 무제한 모드에서만 받을 수 있어요", "Forgiveness is only in endless mode");
    if (maxRaise(st, me.id) >= st.debt.amount)
      return fail("forgiveCanPay", "아직 갚을 길이 있어요. 건물을 팔거나 저당을 잡혀 갚아 주세요", "You can still raise the money — sell or mortgage first");
    doForgive(st, me);
    return {};
  },

  // ----- trades -----
  proposeTrade(st, me, body) {
    if (st.phase !== "playing") return notPlaying();
    if (me.bankrupt) return outPlayer();
    if (st.auction) return fail("tradeAuction", "경매 중에는 거래할 수 없어요", "No trading during an auction");
    if (hasFees(st, me.id)) return feesFirst();
    const to = player(st, body.toId);
    if (!to || to.id === me.id || to.bankrupt) return fail("tradePlayer", "거래할 상대를 다시 골라 주세요", "Pick someone to trade with");
    const give = normSide(body.give);
    const get = normSide(body.get);
    if (!give || !get) return fail("tradeBad", "거래 내용을 다시 확인해 주세요", "Check the trade");
    if (st.trades.filter((t) => t.fromId === me.id).length >= MAX_OPEN_TRADES)
      return fail("tradeMax", `거래 제안은 한 번에 ${MAX_OPEN_TRADES}개까지 할 수 있어요`, `At most ${MAX_OPEN_TRADES} open offers`);
    const err = validateTrade(st, me, to, give, get, false);
    if (err) return err;
    st.tradeN = (st.tradeN || 0) + 1;
    const id = "t" + st.tradeN;
    st.trades.push({ id, fromId: me.id, toId: to.id, give, get, at: NOW });
    emit(st, "tradeOffer", { tradeId: id, fromId: me.id, toId: to.id });
    return {};
  },
  respondTrade(st, me, body) {
    if (st.phase !== "playing") return notPlaying();
    const tr = st.trades.find((t) => t.id === body.tradeId);
    if (!tr) return fail("noTrade", "이미 끝난 거래예요", "That offer is gone");
    if (tr.toId !== me.id) return fail("tradeNotYours", "나에게 온 거래가 아니에요", "That offer isn't for you");
    if (!body.accept) {
      st.trades = st.trades.filter((t) => t.id !== tr.id);
      emit(st, "tradeDeclined", { tradeId: tr.id });
      return {};
    }
    if (st.auction) return fail("tradeAuction", "경매 중에는 거래할 수 없어요", "No trading during an auction");
    const from = player(st, tr.fromId);
    const err = validateTrade(st, from, me, tr.give, tr.get, true);
    if (err) return fail("tradeChanged", "상황이 바뀌어서 이 거래는 할 수 없어요: " + err.error, "Things changed — this trade can't go through: " + err.errorEn);
    doTrade(st, from, me, tr.give, tr.get);
    st.trades = st.trades.filter((t) => t.id !== tr.id);
    emit(st, "trade", { fromId: from.id, toId: me.id, give: tr.give, get: tr.get });
    return {};
  },
  cancelTrade(st, me, body) {
    if (st.phase !== "playing") return notPlaying();
    const tr = st.trades.find((t) => t.id === body.tradeId);
    if (!tr) return fail("noTrade", "이미 끝난 거래예요", "That offer is gone");
    if (tr.fromId !== me.id) return fail("tradeNotYours", "내가 제안한 거래만 취소할 수 있어요", "You can cancel only your own offers");
    st.trades = st.trades.filter((t) => t.id !== tr.id);
    emit(st, "tradeDeclined", { tradeId: tr.id, cancelled: true });
    return {};
  },

  // ----- room management -----
  skipTurn(st, me) {
    if (st.phase !== "playing") return notPlaying();
    if (endless(st) && st.hostId !== me.id) return fail("skipHost", "무제한 모드에서는 방장만 차례를 넘길 수 있어요", "In endless mode only the host can skip");
    const c = cur(st);
    const debtor = st.debt ? player(st, st.debt.playerId) : null;
    if (debtor && c && debtor.id !== c.id) {
      if (isAuto(debtor)) return fail("skipAuto", "자동으로 진행되고 있어요. 조금만 기다려 주세요", "Auto-play is handling it");
      if (NOW - debtor.lastSeen <= AFK_MS) return fail("skipWait", "빚을 정리하는 중이에요. 조금만 기다려 주세요", "Someone is settling a debt — please wait");
      forceDebt(st, debtor);
      return {};
    }
    if (c && isAuto(c)) return fail("skipAuto", "자동으로 진행되고 있어요. 조금만 기다려 주세요", "Auto-play is handling it");
    if (!c || NOW - c.lastSeen <= AFK_MS)
      return fail("skipOnline", "차례인 사람이 1분 넘게 자리를 비워야 건너뛸 수 있어요", "You can skip only after the player has been away for a minute");
    for (let g = 0; g < 60 && st.phase === "playing" && st.turn && st.turn.playerId === c.id; g++) {
      if (st.auction) { endAuction(st); continue; }
      if (st.debt) {
        const d = player(st, st.debt.playerId);
        if (d.id !== c.id && NOW - d.lastSeen <= AFK_MS) break;
        forceDebt(st, d);
        continue;
      }
      if (st.pendingBuy) { st.pendingBuy = null; proceed(st); continue; }
      const f = st.mfees.find((x) => x.playerId === c.id);
      if (f) { ACTIONS.mortgageFee(st, c, { square: f.square, lift: false }); continue; }
      nextTurn(st);
      break;
    }
    return {};
  },
  endGame(st, me) {
    if (st.phase !== "playing") return notPlaying();
    if (st.hostId !== me.id) return notHost();
    finish(st, "host");
    return {};
  },
  restart(st, me) {
    if (st.phase !== "ended") return fail("notEnded", "게임이 끝난 뒤에 다시 할 수 있어요", "You can restart after the game ends");
    if (st.hostId !== me.id) return notHost();
    st.players.sort((a, b) => a.seat - b.seat);
    reseat(st);
    for (const p of st.players) Object.assign(p, { cash: st.settings.startMoney, pos: 0, inW: false, wTries: 0, cards: [], bankrupt: false, out: 0, ready: !!p.isBot, emote: null, forgiven: 0 });
    Object.assign(st, { phase: "lobby", sq: {}, turn: null, pendingBuy: null, auction: null, aq: [], debt: null, q: [], mfees: [], trades: [], pot: 0, result: null, outN: 0, paused: null, supply: { ...SUPPLY } });
    st.decks = { grace: freshDeck("grace"), word: freshDeck("word") };
    return {};
  },
  claimHost(st, me) {
    if (st.hostId === me.id) return fail("alreadyHost", "이미 방장이에요", "You're already the host");
    if (me.isBot) return notHost();
    const h = player(st, st.hostId);
    if (h && !h.isBot && NOW - h.lastSeen < AFK_MS) return fail("hostOnline", "방장이 1분 넘게 자리를 비워야 방장을 맡을 수 있어요", "The host must be away for a minute first");
    st.hostId = me.id;
    return {};
  },
  emote(st, me, body) {
    if (!EMOJIS.includes(body.emoji)) return fail("badEmoji", "보낼 수 없는 이모지예요", "That emoji can't be sent");
    if (me.emote && NOW - me.emote.at < 700) return fail("emoteFast", "잠시 후에 다시 보내 주세요", "Slow down a little");
    me.emote = { emoji: body.emoji, at: NOW };
    emit(st, "emote", { playerId: me.id, emoji: body.emoji });
    return {};
  },
};
