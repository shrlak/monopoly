# CLAUDE.md

## What this is
약속의 땅 (Promised Land): an original, Christian-themed online property-trading board game for phones. Players create a room on the GitHub Pages site, share a 5-letter code, and play together (2–8 seats, humans and AI bots) on their own devices. Every place, card and term comes from the Bible (하란 → 새 예루살렘).

v2 = the complete classic ruleset on a 40-square board (11×11 ring, 16-card decks, building stock 32 기도처 / 12 성전, mortgaged-square transfer fee, bank bankruptcy → auction queue, two tax squares, optional house rules), plus an **endless mode** (no bankruptcy; 은혜의 탕감 when a debtor truly can't pay; ends by host or round limit), **save/resume** (host pause, rooms kept 60 days, 4-digit PIN to rejoin from another phone, local 이어하기 list) and **bots / auto-play** (`server/bot.js`, driven by `state` polls, one step per ≥ 900 ms).

**Read `CONTRACT.md` first** — especially the "v2 additions" section at the end, which overrides anything above it. It is the source of truth for architecture, rules, the client→server API, the view shape, the event feed and the FX API. Board, cards, tokens, building stock and rule numbers live in `server/board.js`.

## Layout
- `index.html`, `site.webmanifest`, `.nojekyll` — page shell (static, no build step; classic `<script>` tags, no modules/frameworks)
- `server/board.js` — data only; `server/engine.js` — pure ESM rules engine (classic + endless; Deno + Node 20+); `server/bot.js` — bot brain `chooseBotAction(state, playerId, now)`; `server/handler.js` — HTTP + PostgREST + Realtime ping + room retention; `server/index.ts` — local-path edge entry
- `web/` — `config.js` (UI words, colors, backend URL), `board-data.js` (GENERATED from board.js), `net.js` (incl. `pl.history` saved-games list), `app.js`
- `ui/` — `ui.js`/`ui.css` (screens, 11×11 board), `fx.js`/`fx.css` (animations, WebAudio sound), `dev.html` (offline playground)
- `assets/` — original SVG art; `guide/guide.js` — `window.GUIDE` (Korean rules, endless mode, save/resume, bots, host tips, tips, squareTips); `tests/` (incl. `mass-sim.mjs`, `RESULTS.md`); `tools/`
- Backend: table `public.pl_rooms(code, state jsonb, v, updated_at)` (RLS on, no policies); Realtime channel `pl:<CODE>`, event `update` `{v}`; clients poll `state` every 3 s (faster during a bot's turn). Endless or paused rooms are kept 60 days (`keep` flag); others are deleted after 3 days idle.

## Commands
```bash
python3 -m http.server 8000          # run locally → http://localhost:8000 (ui/dev.html for offline screens)
node --test tests/                   # unit + handler tests + default-size bot sim
node tests/mass-sim.mjs              # tens of thousands of games, classic + endless (results → tests/RESULTS.md)
node tools/build-board.mjs           # regenerate web/board-data.js after editing server/board.js
```

## Deploy
- **Pages**: enabled once in repo Settings → Pages → Deploy from a branch → `main` / `(root)`. After that, push to `main` ships the front end.
- **Edge function `promised-land`** (project ref `datihyxdmpshreyifvzn`): deployed as one tiny `index.ts` that imports the handler from jsDelivr pinned to a commit; `handler.js` pulls `engine.js`, `bot.js`, `board.js` relatively from the same commit.
  ```ts
  import { makeHandler } from "https://cdn.jsdelivr.net/gh/shrlak/monopoly@<SHA>/server/handler.js";
  Deno.serve(makeHandler({ url: Deno.env.get("SUPABASE_URL")!, key: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")! }));
  ```
  To redeploy: push the `server/` change, put the new commit SHA in that file, deploy with JWT verification **off** — Supabase MCP `deploy_edge_function` (`verify_jwt: false`) or `supabase functions deploy promised-land --no-verify-jwt --project-ref datihyxdmpshreyifvzn`. Always pin a SHA, never a branch (jsDelivr caches branches).

## Rules for changes
- **Originality**: never use any commercial board game's name, logo, mascot, square names, card-deck names, money look or rule-book wording. Names come from `server/board.js` / `web/config.js`.
- **Korean UI**, warm and respectful toward scripture; audience is church youth and families.
- **Mobile-first** (360–430 px portrait), still fine on desktop. Respect `prefers-reduced-motion`; sound off by default.
- **The server is the only authority.** The client never decides dice, money or rules; it renders `view` and animates `events`. Bots run inside the engine, never in the browser.
- **Bots must never stall a game**: if a chosen bot action errors, fall back to the simplest legal action.
- Never hard-code square indices or counts in UI code; use `BOARD.SQUARES.length`, `BOARD.WILDERNESS`, square `type`.
- If `server/board.js` changes, regenerate `web/board-data.js` and redeploy the function at the same commit.
- Keep `README.md`, `HANDOFF.md`, `CONTRACT.md` and `guide/guide.js` in step with features and numbers; run `node tests/mass-sim.mjs` after rules changes and update `tests/RESULTS.md`.
