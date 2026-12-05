# 약속의 땅 — tests (v2: 40 squares, endless mode, save & resume)

Everything here runs on plain Node 20+ (no npm install). Results of the big runs are in [`RESULTS.md`](RESULTS.md).

| file | what | run |
|---|---|---|
| `sim.test.mjs` | seeded classic games against `server/engine.js`, every invariant checked after **every** call; determinism; server AI / auto-play games; auction clock; scripted-dice scenarios | `node --test tests/sim.test.mjs` |
| `endless.test.mjs` | endless mode (무제한): nobody ever goes bankrupt, 은혜의 탕감 (forgive) rules, loop/stuck detection, economy sanity, multi-day 1000-round games | `node --test tests/endless.test.mjs` |
| `save-resume.test.mjs` | pause/resume, JSON save + 2-day gap + resume (auction clock), PIN rejoin and lockout, addBot, 1 human + 3 AI | `node --test tests/save-resume.test.mjs` |
| `handler.test.mjs` | `server/handler.js` against a fake PostgREST (`pl_rooms`) + fake Realtime; the v2 PIN / keep tests are `todo` until handler.js has them | `node --test tests/handler.test.mjs` |
| `engine.test.mjs` | unit tests of the engine (the ENGINE agent's file) | `node --test tests/engine.test.mjs` |
| `mass-sim.mjs` + `worker.mjs` | tens of thousands of games on all CPU cores (worker_threads), markdown summary | see below |
| `bots.mjs` | bot brain + game driver (library) | — |
| `invariants.mjs` | the checker (view, rules from events, money, endless tracker) + the game plans shared by the tests and the mass runner | — |
| `live-bots.mjs` | CLI: bot games against a deployed function over real HTTP | see below |

What CI should run (about 75 s on 4 CPUs; 89 tests, 6 of them `todo` for the open bugs below):

```sh
node --test tests/*.test.mjs
```

Sizes: `SIM_GAMES` (default 1000 classic games), `ENDLESS_GAMES` (200) × `ENDLESS_ROUNDS` (120),
`ENDLESS_LONG_GAMES` (2) × `ENDLESS_LONG_ROUNDS` (1000). Quick smoke: `SIM_GAMES=200 ENDLESS_GAMES=40 node --test tests/*.test.mjs`.

## mass-sim.mjs

```sh
node tests/mass-sim.mjs --games 30000 --mode classic
node tests/mass-sim.mjs --games 20000 --mode endless --rounds 120
node tests/mass-sim.mjs --games 100 --mode multiday --rounds 1500
```

Options: `--workers N` (default: CPU count), `--from N` (first game index), `--max-steps N`, `--chunk N`, `--full`
(otherwise the token-leak scan runs on every 25th view and the deep JSON round-trip comparison on every 10th; everything
else is checked on every call), `--md file` (append the markdown summary), `--json file`, `--quiet`. Exit code 1 if any
game failed an invariant or crashed. Game `g` is fully determined by `(mode, g)` (dice, clock and choices are seeded; only
engine-made ids differ), so a failure is replayed with `runOne(mode, g, {rounds})` from `worker.mjs`.

Game plans (`invariants.mjs`):

- **classic** game g: 2 + g % 7 players; settings cycle through all 384 combos of auction × pot × evenBuild ×
  roundLimit 0/10/20/30 × doubleSalary × wildernessRent × startMoney 1000/1600/3000; every 5th table has server AI seats
  (`addBot`), every 3rd has players switched to auto-play; random pauses (game actions tried while saved), JSON round
  trips, PIN rejoins (sometimes after a wrong PIN), `skipTurn` after 61 s of silence, kicks, `claimHost`, `endGame`, and
  2 % fuzz (random, mostly illegal actions with junk parameters, from any seat including AI seats).
- **endless** game g: the 96 endless combos (roundLimit 0, or 30 on every 8th table), host ends after `--rounds`.
- **multiday** game g: 3–8 players, endless, every 15–60 rounds a "night": the host saves, the state goes through JSON,
  the clock jumps 1–3 days, some players come back on a new device with their PIN, absent players are put on auto-play
  (by anyone after 5 min offline in endless), the host seat is claimed when the host is away, then the host resumes.

## What is checked after every engine call

`invariants.mjs` › `checkStep` — the view before, the view after and the new events:

- **Money**: every cash change is explained exactly by the step's events (salary, buy, rent, pay, sell / mortgage
  amounts, trade money, auction, build, unmortgage, mortgage fee, 은혜의 탕감); total money changes only by bank flows,
  the pot only by pot payments; no NaN/Infinity anywhere in the state (also after JSON round trips); cash a safe integer.
- **Board / stock**: 40 squares; owners are live players; mortgaged ⇒ no buildings; even building (except right after a
  성전 had to be broken down with too few 기도처 in stock); `supply + built = 32 기도처 / 12 성전` at all times, and the
  stock recomputed from the step's events equals the view's.
- **Rules from events**: dice and doubles; walking step by step mod 40; third doubles → 광야; leaving 광야 only by
  doubles, fine, card or after the third try; 고래 뱃속; taxes 150 / 100; salary (and `doubleSalary` exactly on 새벽 기도);
  every landing on an owned square is charged; recomputed rent (levels, full group, roads, wells with the dice);
  "nearest" cards with `rentTimes` / `diceTimes`; no rent while the owner is in 광야 when `wildernessRent` is off; card
  effects; build/sell levels and stock, hotel breakdown to min(4, stock); mortgage-fee choices (keep: 10 % now and 110 %
  later; lift: 110 % now) block roll / endTurn / build / trade until answered; trades; bankruptcy (squares and cards to
  the creditor, or to the bank auction queue with auctions on); turn order and round counter.
- **Endless**: `bankrupt` is always refused; `forgive` is accepted exactly when cash + everything sellable/mortgageable
  < debt; afterwards the debtor has 0 cash, everything mortgaged, no buildings, `forgiven` grew by the bank's part, and
  the creditor got the whole debt.
- **Save & resume**: while paused every game action is refused with the "저장" message and nothing moves (no auction
  timeout, no AI step); only the host pauses and resumes; resume shifts an open auction's clock by the pause length.
- **PIN**: tokens and other players' PINs are never in a view; `myPin` only for oneself; rejoin with the right PIN keeps
  the seat and changes the token; a wrong PIN is refused and counted.
- **Errors**: Korean; an error never changes the state, unless a time effect or an AI step happened in the same call.
- **Endless tracker** (endless / multiday): a snapshot hash at every turn start (3 identical ⇒ loop), stuck watchdogs,
  round counter only +1, turn order cycles, economy checkpoints (cash per player, richest, mortgaged share, 기도처, 성전,
  forgiven per player, share of players at 0 cash).

## live-bots.mjs (after deploy, not part of `node --test`)

```sh
node tests/live-bots.mjs --games 3 --players 4
node tests/live-bots.mjs --games 1 --players 4 --bots 2 --mode endless --round-limit 10 --pause on --pin on
```

Options: `--games` `--players 2..8` `--bots N` (server AI seats) `--mode classic|endless` `--seed` `--max-steps`
`--round-limit` `--auction` `--pot` `--even-build` `--double-salary` `--wilderness-rent` `--start-money`, `--pause on`
(the host saves and resumes once; a roll meanwhile must be refused), `--pin on` (one player rejoins from a "new phone"
with name + PIN; the old token must be kicked), `--delay`, `--url` / `--key` (default from `web/config.js`), `--quiet`.
Tried only against a local HTTP wrapper of `handler.js` with an in-memory database, never against the live URL.

## Bugs found (round 2) — all four fixed

All four were fixed by the integrator after round 2 (handler: `pin`, saving changed join errors, `keep` flag + 3-day/60-day cleanup; engine: `validateTrade` refuses a trade that leaves a debtor with less raisable value). The todo flags and the `KNOWN_BUGS` entry are gone; the notes below are kept as the record.

1. **handler.js does not support PIN rejoin** (integrator). `join` calls `E.joinPlayer(state, body.name, body.token,
   { now, tokenKey })` without `pin: body.pin`, so "continue on another device with my PIN" cannot work over HTTP: a join
   with a taken name during a game answers "이 이름은 다른 기기에서 쓰고 있어요…". Seen with `live-bots.mjs --pin on`
   against the current handler. Tests: `handler.test.mjs` › "v2 PIN rejoin" (todo).
2. **Wrong PINs are never saved** (integrator). `joinPlayer` returns `{error, changed: true}` for a wrong PIN (the fail
   count and the 10-minute lock live in the state), but `handle()` does `if (r.error) return …` before saving, so the
   5-tries lock can never trigger over HTTP. Fix: when `r.error && r.changed`, bump `v`, save (retry on a lost race),
   then return the error. Test: "wrong PINs are saved even though join fails" (todo).
3. **Saved and endless rooms are deleted after 3 days** (integrator). `cleanup()` deletes every row with
   `updated_at < now − 3 days`; there is no keep flag, so a paused game or a long endless game left over a weekend is
   lost. The todo tests expect `keep: true` in the PATCH body when `state.settings.mode === "endless"` or `state.paused`
   (falsy otherwise), and a cleanup that spares kept rows (e.g. `…&keep=is.false`, plus a much longer limit for kept
   rows). All five todo tests pass against a scratch copy of handler.js with those three changes.

4. **A player in debt can give money away by trade** (engine). Neither `proposeTrade` nor `respondTrade` looks at
   `st.debt`, so a debtor can offer cash to another player (a third player or the creditor) and have it accepted, and an offer made *before* the debt
   can be accepted *during* it (server AIs do this on their own). In endless mode the bank's 은혜의 탕감 then pays that
   money again (the forgiven amount grows by what was given away); in classic the creditor gets less at bankruptcy.
   Repro (deterministic): endless game 11928 (seed 61928) of the mass run, step 549 — 베드로 owes 440 rent to
   AI 순례자 1 with 344 cash; that AI (the creditor) accepts 베드로's older offer "310 달란트 for square 25", 베드로
   mortgages everything, pays 369 and the bank forgives 71, although before the trade 베드로 could raise 589 and pay
   the whole 440. Endless game 724 (seed 50724) step 962, with a third player: 마리아 owes 850 to AI 순례자 1, AI 순례자 2
   accepts 마리아's older offer "square 11 + 170 달란트 for square 13", and the bank forgives 680 instead of 510. Scripted repro: `endless.test.mjs` › "a debtor cannot give
   money away by trade while in debt" (todo): find any debt, the debtor proposes all their cash to another player,
   who accepts — both calls succeed. Suggested fix: while `st.debt` is set, refuse (at proposal and at acceptance) a
   trade in which the debtor gives more raisable value (money + mortgage value of unmortgaged squares) than they get.
   The checker reports such trades as `ENGINE: trade … during the debt …`. Until the fix, `sim.test.mjs` and
   `endless.test.mjs` print them as "KNOWN ENGINE BUG" and stay green (`STRICT_KNOWN=1` makes them fail); `mass-sim.mjs`
   counts them as failures. Once fixed, delete the entry in `KNOWN_BUGS` (`invariants.mjs`) and the `todo` flag.

Observations for the ENGINE / UI agents:

- **A buy can wait under a bankruptcy auction.** When the host kicks a player (classic, auctions on) while the current
  player is deciding whether to buy, the kicked player's squares go to the bank auction queue at once: the stage becomes
  `auction` while `pendingBuy` is still set, and returns to `buy` after the queue. Correct, but the UI must show the
  auction (not the buy dialog) whenever `turn.stage === "auction"`. Repro: classic game 874 (seed 1874), step 55.
- **Endless money inflates without bound**: at round 1500 the richest player at a table holds about 1.5 million 달란트
  on average (3.7 million at most; start 1000–3000), cash per player averages about 370 000, while 42 % of players sit
  at 0 cash with everything mortgaged and the bank has forgiven about 380 000 per player. Not a rule violation; a
  balance question (economy tables in `RESULTS.md`).
- `applyAction` trusts `body.playerId`; only the handler's token check stops a caller acting as another seat (AI seats get
  a secret token, so they are safe over HTTP). The fuzzer acts as AI seats on purpose, and the engine stays consistent.
- Driver refusals that are not bugs are counted apart in the summaries: `stale:` = an AI seat moved inside the same call
  before the driver's action (a bid raced by an AI, a fee owed after an AI trade); `probe:` = the bot deliberately tried
  `forgive` / `bankrupt` in endless while it could still pay, to check they are refused.

Checker fixes made while running (test-side, not engine bugs; the first full runs reported them as failures): two forgivenesses in one call (an AI step and the
action); a square an AI mortgaged in the same call before going bankrupt; a mortgage fee answered by an AI in the same
call; a game that ended in an AI step and was restarted by a fuzz `restart` in the same call; a pending buy under a
bankruptcy auction (above).

Round 1 notes (still true): unmortgage cost is exact `ceil(m × 1.1)` in integer maths; an auction with no bid stays
open 15 s, then 12 s after each bid; ids and tokens come from the engine's crypto randomness, so replays match move for
move with different ids.
