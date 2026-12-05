// Tests server/handler.js makeHandler({url, key}) against a fake PostgREST + Realtime broadcast endpoint
// (global fetch is replaced). Run: node --test tests/handler.test.mjs
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeHandler } from "../server/handler.js";
import { mulberry32 } from "./bots.mjs";

// v2 features the integrator adds to handler.js; their tests are marked todo until the source mentions them
const HANDLER_SRC = readFileSync(new URL("../server/handler.js", import.meta.url), "utf8");
const HAS_PIN = /\bpin\b/.test(HANDLER_SRC);
const HAS_KEEP = /\bkeep\b/.test(HANDLER_SRC);

const URL_BASE = "https://fake.supabase.test";
const KEY = "service-key-123";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- fake PostgREST for table pl_rooms ----------
function makeFakeDb({ seed = 1, maxDelay = 0 } = {}) {
  const rnd = mulberry32(seed);
  const db = {
    rows: new Map(), // code -> {state: jsonString, v, updated_at}
    calls: [],
    broadcasts: [],
    forceInsertConflicts: 0, // next N inserts answer 409
    hangNextPatch: false, // apply next PATCH, then hang until aborted (simulates a timed-out write that landed)
    failNext: null, // {method, status}
    badAuth: 0,
  };
  const delay = () => (maxDelay ? sleep(Math.floor(rnd() * maxDelay)) : Promise.resolve());
  const filters = (u) => {
    const f = [];
    for (const [k, v] of u.searchParams) {
      if (k === "select") continue;
      const m = /^(eq|neq|lt|gt|is|not\.is)\.(.*)$/.exec(v);
      if (!m) throw new Error("unsupported filter " + k + "=" + v);
      f.push([k, m[1], m[2]]);
    }
    return f;
  };
  const match = (code, row, f) =>
    f.every(([k, op, val]) => {
      const have = k === "code" ? code : row[k];
      if (op === "eq") return String(have) === val;
      if (op === "neq") return String(have) !== val;
      if (op === "lt") return String(have) < val;
      if (op === "gt") return String(have) > val;
      const isv = (x) => (val === "null" ? x == null : val === "true" ? x === true : val === "false" ? x === false : false);
      if (op === "is") return isv(have);
      if (op === "not.is") return !isv(have);
      return false;
    });
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  db.fetch = async (url, opts = {}) => {
    const u = new URL(url);
    const method = (opts.method || "GET").toUpperCase();
    const headers = opts.headers || {};
    db.calls.push({ method, path: u.pathname, search: u.search, body: typeof opts.body === "string" ? opts.body : null });
    if (headers.apikey !== KEY || headers.Authorization !== `Bearer ${KEY}`) db.badAuth++;
    await delay();
    if (opts.signal?.aborted) throw Object.assign(new Error("aborted"), { name: "AbortError" });

    if (u.pathname === "/realtime/v1/api/broadcast") {
      assert.equal(method, "POST");
      db.broadcasts.push(JSON.parse(opts.body));
      return json({}, 202);
    }
    if (u.pathname !== "/rest/v1/pl_rooms") return json({ message: "not found" }, 404);
    if (db.failNext && db.failNext.method === method) {
      const { status } = db.failNext;
      db.failNext = null;
      return json({ message: "boom" }, status);
    }
    const f = filters(u);
    if (method === "GET") {
      const out = [];
      for (const [code, row] of db.rows) if (match(code, row, f)) out.push({ state: JSON.parse(row.state), v: row.v });
      return json(out);
    }
    if (method === "POST") {
      const b = JSON.parse(opts.body);
      if (db.forceInsertConflicts > 0) { db.forceInsertConflicts--; return json({ code: "23505" }, 409); }
      if (db.rows.has(b.code)) return json({ code: "23505", message: "duplicate key" }, 409);
      assert.equal(typeof b.v, "number");
      db.rows.set(b.code, { state: JSON.stringify(b.state), v: b.v, updated_at: new Date().toISOString(), keep: b.keep ?? false });
      return new Response(null, { status: 201 });
    }
    if (method === "PATCH") {
      const b = JSON.parse(opts.body);
      const hit = [];
      for (const [code, row] of db.rows) {
        if (!match(code, row, f)) continue;
        row.state = JSON.stringify(b.state);
        row.v = b.v;
        row.updated_at = b.updated_at ?? new Date().toISOString();
        if ("keep" in b) row.keep = b.keep;
        hit.push({ code });
      }
      if (db.hangNextPatch && hit.length) {
        db.hangNextPatch = false;
        await new Promise((_, rej) => {
          const t = setTimeout(() => rej(new Error("hung too long")), 20000);
          opts.signal?.addEventListener("abort", () => { clearTimeout(t); rej(Object.assign(new Error("timeout"), { name: "TimeoutError" })); });
        });
      }
      return json(hit);
    }
    if (method === "DELETE") {
      for (const [code, row] of [...db.rows]) if (match(code, row, f)) db.rows.delete(code);
      return new Response(null, { status: 204 });
    }
    return json({ message: "method" }, 405);
  };
  return db;
}

let realFetch;
let db;
let handler;
const call = async (body) => {
  const res = await handler(new Request("https://fn.test/promised-land", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: res.status, ...(await res.json()) };
};
const patches = () => db.calls.filter((c) => c.method === "PATCH").length;

function setup(opts) {
  db = makeFakeDb(opts);
  globalThis.fetch = db.fetch;
  handler = makeHandler({ url: URL_BASE, key: KEY });
}
beforeEach(() => { realFetch = globalThis.fetch; });
afterEach(() => { globalThis.fetch = realFetch; });

async function lobby(n) {
  const host = await call({ action: "create", name: "베드로", tokenKey: "dove" });
  assert.equal(host.ok, true, host.error);
  const ps = [host];
  for (let i = 1; i < n; i++) {
    const r = await call({ action: "join", code: host.code, name: "순례자" + i });
    assert.equal(r.ok, true, r.error);
    ps.push(r);
  }
  return { code: host.code, ps };
}
const actAs = (code, p, action, extra = {}) => call({ action, code, playerId: p.playerId, token: p.token, ...extra });

describe("handler: HTTP basics", () => {
  test("OPTIONS → CORS, GET → 405, bad json → 400, too large → 413", async () => {
    setup();
    const o = await handler(new Request("https://fn.test/x", { method: "OPTIONS" }));
    assert.equal(o.status, 200);
    assert.equal(o.headers.get("access-control-allow-origin"), "*");
    assert.match(o.headers.get("access-control-allow-headers"), /apikey/);
    const g = await handler(new Request("https://fn.test/x", { method: "GET" }));
    assert.equal(g.status, 405);
    const b = await handler(new Request("https://fn.test/x", { method: "POST", body: "{nope" }));
    assert.equal(b.status, 400);
    assert.equal((await b.json()).ok, false);
    const big = await handler(new Request("https://fn.test/x", { method: "POST", body: JSON.stringify({ action: "state", pad: "x".repeat(9000) }) }));
    assert.equal(big.status, 413);
  });

  test("unknown room and missing code give Korean errors", async () => {
    setup();
    const r = await call({ action: "state", code: "ZZZZZ", playerId: "p", token: "t" });
    assert.equal(r.ok, false);
    assert.match(r.error, /[가-힣]/);
    const r2 = await call({ action: "state" });
    assert.equal(r2.ok, false);
    assert.match(r2.error, /[가-힣]/);
  });

  test("database error → 500 with Korean message, no crash", async () => {
    setup();
    db.failNext = { method: "GET", status: 500 };
    const ce = console.error;
    console.error = () => {}; // the handler logs the failure; keep the test output clean
    let r;
    try { r = await call({ action: "state", code: "ABCDE", playerId: "p", token: "t" }); } finally { console.error = ce; }
    assert.equal(r.status, 500);
    assert.equal(r.ok, false);
    assert.match(r.error, /[가-힣]/);
  });
});

describe("handler: rooms", () => {
  test("create inserts a row; uses service key on every call", async () => {
    setup();
    const r = await call({ action: "create", name: "베드로", tokenKey: "dove" });
    assert.equal(r.ok, true, r.error);
    assert.match(r.code, /^[A-HJ-NP-Z2-9]{5}$/);
    assert.ok(r.playerId && r.token);
    assert.equal(r.view.phase, "lobby");
    assert.equal(r.view.meId, r.playerId);
    const row = db.rows.get(r.code);
    assert.ok(row, "row inserted");
    assert.equal(row.v, JSON.parse(row.state).v, "column v matches state.v");
    assert.equal(db.badAuth, 0);
    assert.ok(!JSON.stringify(r.view).includes(r.token), "view must not leak the token");
  });

  test("create retries with a new code on 409 duplicate", async () => {
    setup();
    db.forceInsertConflicts = 2;
    const r = await call({ action: "create", name: "베드로" });
    assert.equal(r.ok, true, r.error);
    assert.equal(db.calls.filter((c) => c.method === "POST" && c.path.endsWith("pl_rooms")).length, 3);
  });

  test("create gives up politely after many conflicts", async () => {
    setup();
    db.forceInsertConflicts = 100;
    const r = await call({ action: "create", name: "베드로" });
    assert.equal(r.ok, false);
    assert.match(r.error, /[가-힣]/);
  });

  test("join adds a seat, bumps v, broadcasts on pl:<CODE>", async () => {
    setup();
    const h = await call({ action: "create", name: "베드로" });
    const v0 = db.rows.get(h.code).v;
    const j = await call({ action: "join", code: h.code.toLowerCase(), name: "요한" });
    assert.equal(j.ok, true, j.error);
    assert.equal(j.code, h.code);
    assert.equal(j.view.players.length, 2);
    assert.equal(db.rows.get(h.code).v, v0 + 1);
    await sleep(5);
    const last = db.broadcasts.at(-1);
    assert.ok(last, "broadcast sent");
    assert.equal(last.messages[0].topic, `pl:${h.code}`);
    assert.equal(last.messages[0].event, "update");
    assert.equal(last.messages[0].payload.v, v0 + 1);
  });

  test("duplicate name in lobby is refused", async () => {
    setup();
    const h = await call({ action: "create", name: "베드로" });
    const j = await call({ action: "join", code: h.code, name: "베드로" });
    assert.equal(j.ok, false);
    assert.match(j.error, /[가-힣]/);
  });

  test("rejoin with own token returns the same seat (no duplicate)", async () => {
    setup();
    const { code, ps } = await lobby(2);
    const again = await call({ action: "join", code, name: "순례자1", token: ps[1].token });
    assert.equal(again.ok, true, again.error);
    assert.equal(again.playerId, ps[1].playerId);
    assert.equal(again.view.players.length, 2);
  });

  test("wrong token → kicked:true; right token works", async () => {
    setup();
    const { code, ps } = await lobby(2);
    const bad = await call({ action: "state", code, playerId: ps[1].playerId, token: "nope" });
    assert.equal(bad.ok, false);
    assert.equal(bad.kicked, true);
    const bad2 = await call({ action: "state", code, playerId: "ghost", token: ps[1].token });
    assert.equal(bad2.kicked, true);
    const good = await actAs(code, ps[1], "state");
    assert.equal(good.ok, true, good.error);
    assert.equal(good.view.meId, ps[1].playerId);
  });

  test("player token of one player cannot act as another", async () => {
    setup();
    const { code, ps } = await lobby(2);
    const r = await call({ action: "ready", ready: true, code, playerId: ps[1].playerId, token: ps[0].token });
    assert.equal(r.kicked, true);
  });

  test("state polls do not bump v, do not broadcast, and save at most once per 5 s", async () => {
    setup();
    const { code, ps } = await lobby(2);
    await sleep(5);
    const v = db.rows.get(code).v;
    const b = db.broadcasts.length;
    const p0 = patches();
    for (let i = 0; i < 4; i++) {
      const r = await actAs(code, ps[1], "state");
      assert.equal(r.ok, true);
    }
    assert.equal(db.rows.get(code).v, v);
    assert.ok(patches() - p0 <= 1, `state polls wrote ${patches() - p0} times`);
    await sleep(5);
    assert.equal(db.broadcasts.length, b);
  });

  test("engine errors come back with the current view and change nothing", async () => {
    setup();
    const { code, ps } = await lobby(2);
    const v = db.rows.get(code).v;
    const r = await actAs(code, ps[1], "start"); // not host
    assert.equal(r.ok, false);
    assert.match(r.error, /[가-힣]/);
    assert.ok(r.view && r.view.code === code);
    assert.equal(db.rows.get(code).v, v);
  });

  test("full flow: settings, ready, start, roll — every change saved with v+1 and broadcast", async () => {
    setup();
    const { code, ps } = await lobby(3);
    let r = await actAs(code, ps[0], "settings", { settings: { auction: false, roundLimit: 10 } });
    assert.equal(r.ok, true, r.error);
    assert.equal(r.view.settings.auction, false);
    assert.equal(r.view.settings.roundLimit, 10);
    for (const p of ps.slice(1)) assert.equal((await actAs(code, p, "ready", { ready: true })).ok, true);
    r = await actAs(code, ps[0], "start");
    assert.equal(r.ok, true, r.error);
    assert.equal(r.view.phase, "playing");
    const cur = ps.find((p) => p.playerId === r.view.turn.playerId);
    const vBefore = db.rows.get(code).v;
    const bBefore = db.broadcasts.length;
    r = await actAs(code, cur, "roll");
    assert.equal(r.ok, true, r.error);
    assert.equal(db.rows.get(code).v, r.view.v);
    assert.ok(r.view.v > vBefore);
    assert.ok(r.view.events.some((e) => e.type === "roll"));
    await sleep(5);
    assert.equal(db.broadcasts.length, bBefore + 1);
    assert.equal(db.broadcasts.at(-1).messages[0].payload.v, r.view.v);
    // others see the same state
    const other = ps.find((p) => p !== cur);
    const s = await actAs(code, other, "state");
    assert.equal(s.view.v, r.view.v);
    assert.equal(s.view.meId, other.playerId);
    for (const p of ps) assert.ok(!JSON.stringify(s.view).includes(p.token), "no tokens in view");
  });
});

describe("handler: concurrency (optimistic lock on v)", () => {
  test("7 phones joining at once all get a seat", async () => {
    setup({ maxDelay: 15, seed: 3 });
    const h = await call({ action: "create", name: "방장" });
    const v0 = db.rows.get(h.code).v;
    const rs = await Promise.all([1, 2, 3, 4, 5, 6, 7].map((i) => call({ action: "join", code: h.code, name: "동시" + i })));
    for (const r of rs) assert.equal(r.ok, true, r.error);
    const ids = new Set(rs.map((r) => r.playerId));
    assert.equal(ids.size, 7);
    const st = JSON.parse(db.rows.get(h.code).state);
    assert.equal(st.players.length, 8);
    assert.equal(db.rows.get(h.code).v, v0 + 7);
    assert.ok(patches() > 7, "some saves had to retry (lost the race)");
  });

  test("a 9th join is refused (max 8 players)", async () => {
    setup();
    const { code } = await lobby(8);
    const r = await call({ action: "join", code, name: "아홉째" });
    assert.equal(r.ok, false);
  });

  test("everyone pressing ready at once: no update is lost", async () => {
    setup({ maxDelay: 12, seed: 9 });
    const { code, ps } = await lobby(6);
    const rs = await Promise.all(ps.slice(1).map((p) => actAs(code, p, "ready", { ready: true })));
    for (const r of rs) assert.equal(r.ok, true, r.error);
    const view = (await actAs(code, ps[0], "state")).view;
    const readyGuests = view.players.filter((p) => p.id !== ps[0].playerId && p.ready).length;
    assert.equal(readyGuests, 5, JSON.stringify(view.players.map((p) => p.ready)));
  });

  test("two players grabbing the same token at once: exactly one wins", async () => {
    setup({ maxDelay: 10, seed: 5 });
    const { code, ps } = await lobby(3);
    const rs = await Promise.all([actAs(code, ps[1], "pickToken", { tokenKey: "harp" }), actAs(code, ps[2], "pickToken", { tokenKey: "harp" })]);
    assert.equal(rs.filter((r) => r.ok).length, 1, JSON.stringify(rs.map((r) => r.error)));
    const view = (await actAs(code, ps[0], "state")).view;
    assert.equal(view.players.filter((p) => p.tokenKey === "harp").length, 1);
  });

  test("double tap on roll: one roll happens, the other is refused or a no-op", async () => {
    setup({ maxDelay: 10, seed: 11 });
    const { code, ps } = await lobby(2);
    await actAs(code, ps[1], "ready", { ready: true });
    let r = await actAs(code, ps[0], "settings", { settings: { auction: false } });
    r = await actAs(code, ps[0], "start");
    assert.equal(r.ok, true, r.error);
    const cur = ps.find((p) => p.playerId === r.view.turn.playerId);
    const lastId = Math.max(0, ...r.view.events.map((e) => e.id));
    const rs = await Promise.all([actAs(code, cur, "roll"), actAs(code, cur, "roll")]);
    assert.ok(rs.some((x) => x.ok), "at least one roll worked");
    const view = (await actAs(code, cur, "state")).view;
    const rolls = view.events.filter((e) => e.id > lastId && e.type === "roll");
    // a double roll is allowed only when the first roll was doubles (stage back to roll)
    if (rolls.length === 2) assert.equal(rolls[0].doubles, true, "second roll only after doubles");
    else assert.equal(rolls.length, 1);
  });

  test("a write that times out but landed is recognised as saved (no double apply)", { timeout: 20000 }, async () => {
    setup();
    const { code, ps } = await lobby(2);
    const v = db.rows.get(code).v;
    db.hangNextPatch = true;
    const r = await actAs(code, ps[1], "ready", { ready: true });
    assert.equal(r.ok, true, r.error);
    assert.equal(db.rows.get(code).v, v + 1, "applied exactly once");
  });
});

// ---------- v2: PIN rejoin over HTTP, keep flag for endless / saved games ----------
async function startedGame(n, settings = {}) {
  const { code, ps } = await lobby(n);
  if (Object.keys(settings).length) assert.equal((await actAs(code, ps[0], "settings", { settings })).ok, true);
  for (const p of ps.slice(1)) assert.equal((await actAs(code, p, "ready", { ready: true })).ok, true);
  const st = await actAs(code, ps[0], "start");
  assert.equal(st.ok, true, st.error);
  return { code, ps };
}
// the player whose turn it is rolls (turn order is shuffled at start)
async function rollNow(g) {
  const v = (await actAs(g.code, g.ps[0], "state")).view;
  const p = g.ps.find((x) => x.playerId === v.turn.playerId);
  const r = await actAs(g.code, p, "roll");
  assert.equal(r.ok, true, r.error);
  return r;
}
const lastPatchBody = () => {
  const c = db.calls.filter((x) => x.method === "PATCH").at(-1);
  return c && c.body ? JSON.parse(c.body) : null;
};

describe("handler: v2 PIN rejoin", () => {
  test("join with name + PIN (no token) takes over the seat; the old device is kicked", { todo: HAS_PIN ? false : "handler.js does not pass body.pin to joinPlayer yet" }, async () => {
    setup();
    const { code, ps } = await startedGame(3);
    const me = await actAs(code, ps[1], "state");
    const pin = me.view.myPin;
    assert.match(pin, /^\d{4}$/);
    const j = await call({ action: "join", code, name: "순례자1", pin, tokenKey: "new-phone" });
    assert.equal(j.ok, true, j.error);
    assert.equal(j.playerId, ps[1].playerId);
    assert.notEqual(j.token, ps[1].token);
    const old = await actAs(code, ps[1], "state");
    assert.equal(old.kicked, true, "old token no longer works");
    const now = await call({ action: "state", code, playerId: j.playerId, token: j.token });
    assert.equal(now.ok, true, now.error);
    assert.ok(now.view.events.some((e) => e.type === "rejoin" && e.playerId === j.playerId));
  });

  test("wrong PINs are saved even though join fails: 5 wrong → the right PIN is locked out too", { todo: HAS_PIN ? false : "handler.js does not pass body.pin to joinPlayer yet" }, async () => {
    setup();
    const { code, ps } = await startedGame(2);
    const pin = (await actAs(code, ps[1], "state")).view.myPin;
    const wrong = String((Number(pin) + 1) % 10000).padStart(4, "0");
    for (let k = 0; k < 5; k++) {
      const r = await call({ action: "join", code, name: "순례자1", pin: wrong });
      assert.equal(r.ok, false);
      assert.match(r.error, /PIN/);
    }
    const right = await call({ action: "join", code, name: "순례자1", pin });
    assert.equal(right.ok, false, "locked after 5 wrong PINs (join errors with changed:true must still be saved)");
    assert.match(right.error, /분 뒤/);
  });
});

describe("handler: v2 keep flag (endless or saved games survive the 3-day cleanup)", () => {
  const todo = HAS_KEEP ? false : "handler.js does not send keep yet";
  test("PATCH body has keep:true in endless mode, keep falsy in a normal classic game", { todo }, async () => {
    setup();
    const a = await startedGame(2, { mode: "endless" });
    await rollNow(a);
    assert.equal(lastPatchBody().keep, true, "endless → keep");
    assert.equal(db.rows.get(a.code).keep, true);
    const b = await startedGame(2);
    await rollNow(b);
    assert.ok(!lastPatchBody().keep, "classic, not paused → no keep");
  });

  test("pausing a classic game sets keep:true; resuming clears it", { todo }, async () => {
    setup();
    const { code, ps } = await startedGame(2);
    assert.equal((await actAs(code, ps[0], "pause")).ok, true);
    assert.equal(lastPatchBody().keep, true, "paused → keep");
    assert.equal(db.rows.get(code).keep, true);
    assert.equal((await actAs(code, ps[0], "resume")).ok, true);
    assert.ok(!lastPatchBody().keep, "resumed classic → keep off");
  });

  test("cleanup removes stale normal rooms only; kept rooms stay (until a much longer limit)", { todo }, async () => {
    setup();
    const day = 864e5;
    const old = (d) => new Date(Date.now() - d * day).toISOString();
    const put = (code, keep, ageDays) => db.rows.set(code, { state: JSON.stringify({ v: 1, players: [] }), v: 1, updated_at: old(ageDays), keep });
    put("OLD001", false, 4);
    put("NEW001", false, 1);
    put("KEEP01", true, 20);
    put("KEEP02", true, 4);
    const realRandom = Math.random;
    Math.random = () => 0.01; // force the occasional cleanup on create
    try {
      const h = await call({ action: "create", name: "베드로" });
      assert.equal(h.ok, true, h.error);
    } finally {
      Math.random = realRandom;
    }
    await sleep(5);
    assert.ok(!db.rows.has("OLD001"), "3+ days without keep → removed");
    assert.ok(db.rows.has("NEW001"));
    assert.ok(db.rows.has("KEEP01") && db.rows.has("KEEP02"), "kept rooms survive the 3-day cleanup");
  });
});
