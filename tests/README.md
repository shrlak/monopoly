# 약속의 땅 — tests

Everything here runs on plain Node 20+ (no npm install).

| file | what | run |
|---|---|---|
| `sim.test.mjs` | thousands of seeded bot games against `server/engine.js`, invariants checked after **every** action, plus scripted-dice scenarios | `node --test tests/sim.test.mjs` |
| `handler.test.mjs` | `server/handler.js` against a fake PostgREST (`pl_rooms`) + fake Realtime broadcast endpoint | `node --test tests/handler.test.mjs` |
| `engine.test.mjs` | unit tests of the engine (written by the ENGINE agent) | `node --test tests/engine.test.mjs` |
| `bots.mjs` | bot brain + game driver (library, used by the two files above and by `live-bots.mjs`) | — |
| `live-bots.mjs` | CLI: full bot games against the **live** function over real HTTP | see below |

Everything at once (what CI should run):

```sh
node --test tests/sim.test.mjs tests/handler.test.mjs tests/engine.test.mjs
```

Default size is 1500 games (≈ 90 s, ~710 k engine actions). A 6000-game run (2.85 M actions, ~6 min) also passed. Bigger or smaller:

```sh
SIM_GAMES=20000 node --test tests/sim.test.mjs            # ~20 min
SIM_GAMES=200 node --test tests/sim.test.mjs              # quick smoke
SIM_MAX_STEPS=40000 SIM_GAMES=500 node --test tests/sim.test.mjs
```

The sim prints a summary like:

```
[sim] 1500 games, 712681 actions in 87.9s
[sim] ended 1500 ({"lastStanding":476,"host":47,"roundLimit":977}), capped 0, crashes 0
[sim] engine errors 14502 (fuzz actions 14443), bids 19059, trade answers 13462, debt resolutions 5225, bankrupt players 1996, ...
[sim] rule checks: {"rolls":282999,"rents":131172,"buys":34287,"builds":35525,"cards":21850,"whale":7650,"thirdDoubles":976,"bankrupts":1996}
[sim] invariant failures 0
```

On a failure it lists the distinct messages and the first failing steps (seed, step number, action) — rerun one game with
`runGameWith(E, {players, seed, settings})` from `bots.mjs` to reproduce it exactly (dice and clock are seeded; only the
player ids, which the engine makes with its own crypto randomness, differ between runs).

## bots.mjs

- `chooseFor(view, meId, rng)` — one player's sensible legal move from the public view only: roll; buy when cash stays above
  a buffer (else decline); bid in steps of 10–40 up to a random share of the price, or pass; build evenly on full groups;
  lift mortgages when rich; in 광야 use the 구원의 손길 card / pay the fine / try for doubles; in debt sell buildings
  (evenly), then mortgage, then `payDebt` or `bankrupt`; `endTurn`.
- `proposeFor` / `respondFor` — trades: buy a square that helps finish a group (sometimes adding a square or a card), buy a
  card for 60; accept when the offer is worth ≥ 115 % and doesn't break a full group (sometimes accept bad offers too);
  cancel the oldest when 3 are open.
- `nextMove(view, rng)` — who acts next at the table: the debtor, an auction bidder, a trade answer, a random proposal or
  emote, else the current player. Sometimes jumps the clock 13 s during an auction to test the timeout.
- `runGameWith(E, {players, seed, settings, maxSteps, fuzzRate, skipRate, rareRate, onStep})` — drives the engine directly
  (`createState` / `joinPlayer` / `applyAction` / `viewFor`) with a seeded rng and a fake clock advanced 1–3 s per action.
  Extras mixed in: 2 % fuzz (random, mostly illegal actions with junk params from random players), 0.2 % "everyone went
  quiet": clock +61 s then another player calls `skipTurn`, 0.04 % room events (host kicks someone mid-game, host
  `endGame`, `claimHost` after 61 s). `runGame(opts)` imports the engine itself.

## What sim.test.mjs checks

Settings combos (cycled over all games): auction on/off × pot on/off × evenBuild on/off × roundLimit 0/10/20, with 2–8
players.

After **every** action (`before` view → `after` view + the new events):

- **Money**: every player's cash change is explained exactly by the step's events (`salary`, `buy`, `rent`, `pay`, `sell`
  amount, `mortgage` amount, `trade` money; `pay` events for build/unmortgage/auction/fine/tax/card/debt). The total
  of all cash + 구제함 changes only by bank flows; the pot moves only by pot-tagged payments (`toPot` / `fromPot`). No
  negative cash unless that player is the current debtor. Pot stays 0 with the pot rule off.
- **Board**: owners are live players; only property/road/utility squares are owned; levels 0–5 only on properties;
  mortgaged squares have level 0; a group with buildings has one owner and no mortgaged square; evenBuild ⇒ levels
  within 1 in each group; deck counts + held 구원의 손길 cards = all 28 cards.
- **Turn**: exactly one turn player while playing, never bankrupt; stage matches `pendingBuy` / `auction` / `debt`;
  round never above the limit; turn passes to the next live seat, round +1 on wrap; ≥ 2 live players while playing.
- **Rules from events**: dice 1–6 and the doubles flag; walking exactly d1+d2 squares step by step; third doubles → 광야
  with no walk; leaving 광야 only by doubles / fine / card / after the 3rd try; no extra roll after a plain roll or after
  being sent to 광야; salary exactly once per pass/landing on 새벽 기도 and never on a backward move or a jump to 광야;
  고래 뱃속 → 광야; tax = 150; fine = 50; buy price = list price on an unowned square; **every rent amount** recomputed
  (level rent, doubled base rent for a full group, road count table, utility dice × multiplier with the dice just rolled);
  card effects (move targets, nearest road/well, back 3, money cards, percent of cash rounded down to 5, 광야 card, free
  card kept); build cost / level +1; sell refund = half cost per level (bankruptcy sells all at once); mortgage value;
  unmortgage = ceil(mortgage × 1.1); trades never move squares from a built group and keep mortgages; bankruptcy hands
  the listed squares (mortgage kept, buildings gone) and cards to the creditor, or frees them to the bank.
- **Errors**: Korean strings; an error never changes the state (`v` unchanged) unless a time effect (expired auction)
  happened.
- **Events/view**: ids strictly increasing and gap-free per step; ≤ 40 in the view; no player token anywhere in the view;
  decks are counts, never card order.
- **End**: every game ends (winner or round limit or host) within the step cap (25 000 actions); `lastStanding` ⇒ exactly
  one live player and it is the winner; ranking sorted by worth; each live player's worth = cash + prices (mortgage value
  when mortgaged) + building costs, recomputed independently.

Other tests in the file: determinism (same seed → same game), auction closes 12 s after the last bid on the next call,
scripted-dice scenarios (third doubles, three failed 광야 tries → forced fine + move, doubles out of 광야 without an extra
roll, payFine / useCard, 고래 뱃속), auction bid rules, build/sell evenly + mortgage rules, trades with cards and the
3-offer limit, `restart` → lobby → a second full game with invariants, `viewFor` purity and token hiding for every viewer.

The checker was sanity-checked by mutating a copy of the engine (no rent doubling, no salary when landing on 새벽 기도,
full-price sell refund, bankrupt cards not passed on): each mutation is caught within 40 games.

## What handler.test.mjs checks

`makeHandler({url, key})` with `globalThis.fetch` replaced by an in-memory PostgREST for `pl_rooms` (GET `?code=eq.X`,
POST insert with 409 on duplicates, PATCH with `v=eq.N` optimistic lock returning the updated rows, DELETE
`updated_at=lt.X`) and the Realtime broadcast endpoint, with optional random latency so requests interleave:

- OPTIONS/CORS, GET → 405, bad JSON → 400, > 8 kB → 413, database failure → 500 with a Korean message.
- create (code format, row inserted, column `v` = `state.v`, service key on every call, no token in the view), retry on
  409, polite give-up after many conflicts; join (case-insensitive code, v+1, broadcast on topic `pl:<CODE>` event
  `update` payload `{v}`), duplicate name refused, rejoin by token returns the same seat, 9th player refused.
- wrong token / unknown player id / another player's token → `kicked: true`.
- `state` polls: no v bump, no broadcast, at most one write per 5 s.
- engine errors return the current view and change nothing.
- full flow settings → ready → start → roll: every change saved with the new v and broadcast once; other players see it.
- concurrency: 7 joins at once all get seats (some saves lose the race and retry), 5 simultaneous `ready`s all land, two
  players picking the same token at once → exactly one wins, double-tap on `roll` → one roll (a second only after
  doubles), a write that times out but landed is recognised as saved (no double apply; takes ~5 s).

## live-bots.mjs (run after deploy, not part of `node --test`)

```sh
node tests/live-bots.mjs --games 3 --players 4
node tests/live-bots.mjs --games 1 --players 8 --round-limit 0 --max-steps 6000 --pot on
```

Options: `--games N` `--players 2..8` `--seed N` `--max-steps N` (then host `endGame`) `--round-limit 0|10|15|20|25|30`
`--auction on|off` `--pot on|off` `--delay ms` (pause between actions) `--url` / `--key` (default: `window.BACKEND.fnUrl`
/ `anonKey` from `web/config.js`, sent as header `apikey`) `--quiet`.

It creates a real room, joins the bots, sets settings, readies, starts, then plays with the same bot brain using the
latest view from each reply (auctions close by everyone passing; when nobody has a move it polls `state` like a phone).
Prints per-game result and ranking, request timings (median / p90 / p99 / max, per action) and error counts; exits 1
if a game failed or any 5xx / network error happened. Rooms it creates are ordinary rooms (the function cleans up rooms
older than 3 days). It was dry-run against a local HTTP wrapper of `handler.js` with an in-memory database (2 games,
0 errors) — not against the live URL.

## Bugs found

None open. Notes from writing the tests against the contract:

- **Fixed by the engine agent while the tests were being written**: `unmortgage` cost uses integer maths, so it is
  ceil(mortgage × 1.1) = 99 for a 90 mortgage (plain `Math.ceil(90 * 1.1)` in floating point gives 100). The test helper
  `unmortgageCost` in `bots.mjs` uses the same exact maths.
- Observation, not a bug: an auction with no bid yet stays open 15 s (`AUCTION_FIRST_MS`); the contract only fixes 12 s
  after the latest bid, which the engine does.
- Observation: player ids and tokens come from the engine's own crypto randomness even when an `rng` is passed to
  `applyAction` (`createState`/`joinPlayer` take no rng), so a replayed game matches move for move but with different ids.
