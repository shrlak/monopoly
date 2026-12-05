# 약속의 땅 (Promised Land) — build contract

Original Christian-themed property-trading board game for phones. Same genre as classic "roll, move, buy, collect rent" games, but **original** title, board, square names, card names, rules wording and art. Never use another game's name, logo, mascot, square names (e.g. its start/jail/parking names), card deck names or look.

Integrator: the main thread. Everyone builds against this file. If you need a change, say so in your final report instead of editing this file.

## Stack
- **Frontend**: static, no build step needed to run. Plain HTML + CSS + vanilla JS (ES2020, classic `<script>` tags, no modules, no frameworks, no npm deps at runtime). Mobile-first (360–430 px wide, portrait), also fine on desktop. Korean UI. GitHub Pages serves the repo root.
- **Backend**: one Supabase Edge Function `promised-land` (Deno). Only authority. State in Postgres table `public.pl_rooms(code text pk, state jsonb, v int, updated_at timestamptz)`; RLS on, no policies, only the function touches it.
- **Realtime**: after every change the function broadcasts on Supabase Realtime channel `pl:<CODE>` event `update` payload `{v}`. Clients then call `state`. Clients also poll `state` every 3 s (this also marks them online).
- **Rules engine**: `server/engine.js`, pure ESM JS, no deps, runs in Deno and Node 20+. Imports data from `server/board.js`.
- **Board data**: `server/board.js` (ESM). `node tools/build-board.mjs` writes `web/board-data.js` (`window.BOARD = {CURRENCY, GROUPS, SQUARES, WILDERNESS, ROAD_RENT, UTILITY_MULT, RULES, BUILDING, DECKS, TOKENS, PLAYER_COLORS}`) for the page.

## Folder layout and owners
```
CONTRACT.md            this file (integrator)
index.html             page shell (integrator)
server/board.js        board, cards, tokens, rules numbers (integrator; data only)
server/engine.js       rules engine (ENGINE agent)
server/handler.js      HTTP handler (integrator)  server/index.ts  edge entry (integrator)
web/config.js          THEME: UI words, colors (integrator)
web/board-data.js      generated from server/board.js
web/net.js, web/app.js network + glue (integrator)
ui/ui.css, ui/ui.js    screens, board, panels (UI agent)
ui/fx.js, ui/fx.css    animations: 3D dice, token hop, card flip, money flyers, confetti, sound (FX agent)
ui/dev.html            offline playground: fake views to try every screen (UI agent)
assets/                SVG art (ART agent): see Assets
guide/guide.js         window.GUIDE: Korean rules, tips (GUIDE agent); README.md (GUIDE agent)
tests/                 node tests + bot harness (TEST agent)
tools/                 small node scripts
```
Script load order in index.html: supabase-js UMD → `web/board-data.js` → `web/config.js` → `guide/guide.js` → `web/net.js` → `ui/fx.js` → `ui/ui.js` → `web/app.js`. CSS: `ui/ui.css`, `ui/fx.css`. All paths relative (`./assets/...`).

## Board geometry
36 squares on a 10×10 ring. Index 0 = bottom-right corner, then counter-clockwise: 1..8 bottom row right→left, 9 bottom-left corner (광야), 10..17 left column bottom→top, 18 top-left (안식일), 19..26 top row left→right, 27 top-right (고래 뱃속), 28..35 right column top→bottom. Movement goes 0→1→2…→35→0. Square types: `start`, `property`, `road`, `utility`, `card` (deck `grace` 은혜 카드 / `word` 말씀 카드), `tax`, `wilderness`, `sabbath`, `whale`.

Words: money = 달란트 (T). House = 기도처 (levels 1–4), hotel = 성전 (level 5). Jail = 광야. Get-out card = 구원의 손길. Free-parking pot = 구제함. Salary = 만나.

## Rules (server enforces)
- 2–8 players. Start money `settings.startMoney` (default 1600). Salary 200 when passing or landing on 0.
- **Turn** (current player only): `roll` → two dice (server random) → move → landing resolves:
  - unowned property/road/utility → stage `buy`: `buy` (pay price) or `decline` (stays unowned; if `settings.auction` is on, an auction starts — see Auction).
  - owned by another live player and not mortgaged → rent auto-paid to owner. Property rent = `rent[level]`; with the whole group owned and level 0 → `rent[0]*2`. Road rent = `ROAD_RENT[count of roads owner has]`. Utility = dice total × `UTILITY_MULT[count of utilities owner has]` (for a card move to "nearest utility", use the dice just rolled).
  - own square or mortgaged → nothing.
  - `card` → draw top card of that deck, apply effect (see board.js), card goes to bottom (freeCard leaves the deck while held, returns when used). Moves caused by cards resolve the new square normally (one level deep).
  - `tax` → pay amount (to bank, or to pot if `settings.pot`).
  - `whale` → go to 광야 (index 9) as prisoner, no salary; turn's extra rolls end.
  - `sabbath` → if `settings.pot`, collect the pot.
  - `start`/`wilderness` (just visiting) → nothing.
- **Doubles**: roll again after resolving (stage back to `roll`). Third double in one turn → straight to 광야, turn ends.
- **광야 (prisoner)**: on your turn, stage `wilderness`: `payFine` (50, then roll normally), `useCard` (구원의 손길, then roll normally), or `roll` trying for doubles (doubles → leave and move by that roll, no extra roll; else stay; after the 3rd failed try pay 50 and move by that roll). While in 광야 you still collect rent.
- After resolution with no extra roll, stage `done`: current player calls `endTurn`.
- **Building** (owner, on own turn any stage except `debt` of someone else; or anytime while you're in debt only selling): `build {square}` needs the whole group, no mortgaged square in the group, even building (a square's level ≤ min level in group + 1 after building), cash ≥ group build cost. Level 5 = 성전. `sell {square}`: removes one level, refunds half build cost, even-selling rule (level ≥ max in group − 1 after selling).
- **Mortgage**: `mortgage {square}` (no buildings anywhere in its group) → get `mortgage` value; `unmortgage {square}` pays `ceil(mortgage*1.1)`. Allowed on your own turn, or while you're the debtor.
- **Debt**: when a payment exceeds cash, the payer enters `debt` = `{playerId, amount, toId|null, reason}` and the turn waits. Debtor may sell/mortgage/trade, then `payDebt` (when cash ≥ amount), or `bankrupt`. Bankrupt to a player: all cash, squares (mortgage kept, buildings sold to bank at half value first) and freeCards go to the creditor. Bankrupt to bank: squares become unowned (unmortgaged, no buildings); cards return to decks. Bankrupt players are out (`bankrupt:true`), skipped in turn order. `collectEach`/`payEach` with several debtors: resolve one debt at a time in seat order.
- **Trade**: any live player, any time in `playing` when no auction is running: `proposeTrade {toId, give:{squares:[],money,cards}, get:{squares:[],money,cards}}` (cards = number of 구원의 손길). Squares in a group that has any building can't be traded. Target `respondTrade {tradeId, accept}`; proposer `cancelTrade {tradeId}`. On accept, re-validate everything, then swap. Mortgaged squares move as mortgaged. Max 3 open trades per proposer.
- **Auction** (`settings.auction`, default true): on `decline`, stage `auction` with `auction = {square, highBid, highBidderId, endsAt, passed:[]}`; any live player `bid {amount}` (> highBid, ≤ cash, min step 10) or `passBid`. Ends when every other live player passed after the latest bid, or 12 s after the last bid (`endsAt`, server time; the engine checks `now` on every action/state call). No bids → stays unowned. Then stage back to where the turn was (`roll` if doubles else `done`).
- **End**: game ends when one live player remains (winner), or when `settings.roundLimit` (0 = none; else e.g. 15/25) full rounds are done, or the host calls `endGame`. Ranking by net worth = cash + square prices (mortgaged count as mortgage value) + building costs. `phase = "ended"`, `result = {winnerId, ranking:[{id, worth, cash}], reason: "lastStanding"|"roundLimit"|"host"}`.
- **Offline/AFK**: host may `kick {targetId}` in lobby (remove) or in game (player goes bankrupt to bank). If the current player has been offline > 60 s, any player may `skipTurn` (auto: decline/auction off, pay debt if possible else bankrupt to creditor, end turn). Host offline ≥ 60 s → anyone may `claimHost`.

## Client → server API
`POST {FN_URL}` JSON `{action, code?, playerId?, token?, ...params}`; headers `apikey: <anon>`, `content-type: application/json`.
Response `{ok:true, view, playerId?, token?, code?}` or `{ok:false, error:"한국어 메시지", view?}`.

| action | params | who / when |
|---|---|---|
| `create` | `name`, `tokenKey?` | → new room, caller is host |
| `join` | `code, name, token?, tokenKey?` | lobby: new seat (name unique); in game: only by device `token` |
| `state` | — | anyone in room |
| `ready` | `ready` | lobby |
| `pickToken` | `tokenKey` | lobby, unique per room |
| `settings` | `settings` partial: `startMoney` (1000–3000 step 100), `roundLimit` (0/10/15/20/25/30), `auction` bool, `pot` bool, `evenBuild` bool (default true) | host, lobby |
| `kick` | `targetId` | host |
| `start` | — | host, lobby, ≥2 players, all non-host ready |
| `leave` | — | lobby (in game: front end just forgets the session) |
| `roll` | — | current player, stage `roll` or `wilderness` |
| `buy` / `decline` | — | current player, stage `buy` |
| `bid` | `amount` | any live player, stage `auction` |
| `passBid` | — | any live player, stage `auction` |
| `payFine` / `useCard` | — | current player, stage `wilderness` |
| `build` / `sell` / `mortgage` / `unmortgage` | `square` | owner (see rules) |
| `payDebt` / `bankrupt` | — | debtor |
| `proposeTrade` | `toId, give, get` | live player |
| `respondTrade` | `tradeId, accept` | trade target |
| `cancelTrade` | `tradeId` | proposer |
| `endTurn` | — | current player, stage `done` |
| `skipTurn` | — | anyone, current player offline > 60 s |
| `endGame` | — | host, playing |
| `restart` | — | host, ended → lobby (same players, kept tokens) |
| `claimHost` | — | host offline ≥ 60 s |
| `emote` | `emoji` (one of 🙏 🙌 😂 😱 👏 🔥 ❤️ 😭) | anyone; shows a bubble (keep last per player with `at`) |

## Engine module API (`server/engine.js`, ESM)
```js
export function randCode()                       // 5 chars A-Z without I,O + 2-9
export function createState(code, name, {now, tokenKey}) // → {state, player} | {error}
export function joinPlayer(state, name, token, {now, tokenKey}) // → {player, changed} | {error}
export function applyAction(state, body, {now, rng}) // mutates state; bumps state.v when changed; → {} | {error}
export function viewFor(state, playerId, now)    // → view (below)
export function netWorth(state, playerId)
```
`rng` optional `() => [0,1)` for tests (default crypto/Math.random). Errors are Korean strings. Never throw for bad input; return `{error}`. `state.v` increments on every change. The `state` action only updates `lastSeen` (no `v` bump unless an auction expired or similar time effect happened).

## View shape (`viewFor`)
```js
{
  code, v, phase: "lobby"|"playing"|"ended", serverNow, hostId, meId,
  settings: {startMoney, roundLimit, auction, pot, evenBuild},
  players: [{ id, name, tokenKey, color, seat, cash, pos, inWilderness, wildernessTries, freeCards,
              bankrupt, ready, online, isHost, emote: {emoji, at}|null }],   // seat order
  squares: { [index]: { ownerId, level, mortgaged } },   // only owned squares
  turn: { playerId, stage: "roll"|"buy"|"auction"|"wilderness"|"debt"|"done", doubles, round } | null,
  pendingBuy: { square, price } | null,
  auction: { square, highBid, highBidderId, endsAt, passed:[ids] } | null,
  debt: { playerId, amount, toId, reason } | null,
  trades: [{ id, fromId, toId, give, get, at }],         // open trades
  pot,                                                    // 구제함 amount
  decks: { grace: count, word: count },
  // animation feed: every change the client should animate, oldest → newest, last 40, ids increasing
  events: [{ id, at, type, ... }],
  result: { winnerId, ranking, reason } | null,
}
```
**Events** (`type` and fields) — the UI animates any event with `id` > last seen id, in order:
- `roll` {playerId, d1, d2, doubles}
- `move` {playerId, from, to, path:[squares stepped through incl. to], kind: "walk"|"jump"|"back"} (jump = card teleport forward / to 광야)
- `salary` {playerId, amount}
- `buy` {playerId, square, price}
- `rent` {fromId, toId, square, amount}
- `pay` {fromId|null, toId|null, amount, reason: "tax"|"card"|"fine"|"build"|"unmortgage"|"debt"|"trade"|"auction"|"pot"} (null = bank)
- `card` {playerId, deck, cardId}
- `wilderness` {playerId, reason: "whale"|"card"|"doubles"}  `leaveWilderness` {playerId, how: "doubles"|"fine"|"card"|"forced"}
- `build` {playerId, square, level}  `sell` {playerId, square, level}
- `mortgage` / `unmortgage` {playerId, square}
- `auctionStart` {square} `bid` {playerId, amount} `auctionEnd` {square, winnerId|null, amount}
- `trade` {fromId, toId, give, get}  `tradeOffer` {tradeId, fromId, toId}  `tradeDeclined` {tradeId}
- `debt` {playerId, amount, toId}  `bankrupt` {playerId, toId}
- `turn` {playerId, round}
- `emote` {playerId, emoji}
- `join`/`leave`/`kick` {playerId, name}  `start` {}  `end` {winnerId, reason}

## UI module API
`window.UI = { init(root, api, THEME, GUIDE), render(view|null, opts), toast(msg) }`.
`api` (all return Promise of the server reply): `create(name, tokenKey)`, `join(code, name, tokenKey)`, `ready(b)`, `pickToken(k)`, `settings(s)`, `kick(id)`, `start()`, `leave()`, `home()`, `roll()`, `buy()`, `decline()`, `bid(n)`, `passBid()`, `payFine()`, `useCard()`, `build(i)`, `sell(i)`, `mortgage(i)`, `unmortgage(i)`, `payDebt()`, `bankrupt()`, `proposeTrade(toId, give, get)`, `respondTrade(id, accept)`, `cancelTrade(id)`, `endTurn()`, `skipTurn()`, `endGame()`, `restart()`, `claimHost()`, `emote(e)`, `serverTime()`, `lang()`.
`render(null, {code})` = home screen (prefill code from `?code=`). The UI reads static data from `window.BOARD` and words from `THEME`.

`window.FX` (ui/fx.js) is called by ui.js. Every function returns a Promise that resolves when the animation ends and must work with `prefers-reduced-motion` (shorter) and sound off by default:
```js
FX.init({ root, boardEl, squareRect(i) -> DOMRect, tokenEl(playerId) -> HTMLElement, cashEl(playerId) -> HTMLElement|null, potEl() })
FX.rollDice(d1, d2, {byMe})          // 3D tumbling dice in the board centre, land on faces
FX.hopToken(playerId, path, {kind})  // hop square by square with squash/stretch and a landing thud
FX.cardFlip(deck, card)              // draw from the deck pile, 3D flip, show text, wait for tap or 3.5 s
FX.money(fromEl|null, toEl|null, amount) // coins fly between cash badges (null = bank/centre), counters tick
FX.build(squareIndex, level)          // building pops up with dust
FX.stamp(squareIndex, color)          // ownership stamp when bought
FX.banner(text, {tone})               // big centre banner (turn start, wilderness, bankrupt)
FX.confetti()                         // winner
FX.shake()                            // rent hit
FX.sound(name) / FX.setSound(on)      // WebAudio synth only (no files): dice, step, coin, card, build, win
```

## Assets (ART agent, all SVG, original art, consistent style)
- `assets/logo.svg` (title lockup "약속의 땅"), `assets/logo-mark.svg` (square icon), `assets/icons/favicon.svg`, `favicon-32.png`, `apple-touch-icon.png` (180), `icon-512.png`
- `assets/tokens/{dove,fish,ark,lamb,lamp,scroll,harp,olive}.svg` — game pieces, readable at 24 px, neutral (UI tints with player color via a ring)
- `assets/tiles/{start,wilderness,sabbath,whale,grace,word,tax,road,utility-well,utility-pool}.svg` — square icons
- `assets/cards/{grace,word}-back.svg` — deck backs; `assets/cards/frame.svg` optional
- `assets/buildings/{house,temple}.svg` — 기도처, 성전
- `assets/board-center.svg` — centre artwork (map of the Holy Land feel, subtle)
- `assets/bg.svg` — page background pattern
- `assets/STYLE.md` — palette and style notes

## Look and feel
Warm parchment + deep night-blue, gold accents. Fonts: "Gowun Batang" (titles), "Noto Sans KR" (UI) from Google Fonts. Every action gives instant feedback (button press state; optimistic spinner), then animates from the server events. Sound off by default, toggle in the menu.
