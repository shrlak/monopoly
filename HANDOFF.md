# HANDOFF — 약속의 땅

## Goal
Spencer asked for an online, Christian version of the classic property-trading board game genre: every place name and term made Christian/biblical, playable in the browser from GitHub Pages (repo `shrlak/monopoly`), where several people can create a room and join it from their own phones. He asked for it to be built with many agents working in parallel on separate roles, with realistic, immersive animations.

In round 2 he asked for: every rule and feature of the complete classic ruleset, an endless (no-bankruptcy) mode that real people can play over several days with save and resume, and automated play-testing at the scale of tens of thousands of games for both modes.

The result is an **original** game, 약속의 땅 (Promised Land): a pilgrimage from 하란 to 새 예루살렘 through 8 biblical groups, with 달란트 money, 기도처/성전 buildings, 은혜 카드/말씀 카드 decks, 광야 and 고래 뱃속 corners, and an optional 안식일 구제함 pot. No commercial game's names, art or wording are used.

Live: https://shrlak.github.io/monopoly/

## Architecture summary
- **Front end**: static GitHub Pages site (`main` / root), no build step. Classic scripts loaded in order: supabase-js UMD → `web/board-data.js` → `web/config.js` → `guide/guide.js` → `web/net.js` → `ui/fx.js` → `ui/ui.js` → `web/app.js`. Mobile-first Korean UI.
- **Back end**: one Supabase Edge Function `promised-land` (project ref `datihyxdmpshreyifvzn`), the only authority. Deployed as a tiny `index.ts` that imports `server/handler.js` from jsDelivr pinned to a commit SHA (see README "배포"). `server/handler.js` does HTTP + PostgREST + retention; `server/engine.js` is the pure rules engine (classic + endless); `server/bot.js` is the bot brain; `server/board.js` is the data.
- **State**: Postgres `public.pl_rooms(code pk, state jsonb, v int, updated_at)`, RLS on with no policies; optimistic writes on `v`. Endless or paused rooms are kept 60 days; others are deleted after 3 days idle.
- **Sync**: after each change the function broadcasts `update {v}` on Realtime channel `pl:<CODE>`; clients re-fetch `state`, and also poll every 3 s (faster during a bot's turn). Polls mark players online and drive bot steps (one step per ≥ 900 ms).
- **Animation**: the view carries an `events` feed (last 40, increasing ids); `ui/ui.js` plays new events through `window.FX` (3D dice, token hops, card flips, coin flyers, building pops, confetti, synth sound).
- **Sessions**: each device keeps `{code, playerId, token}` plus a `pl.history` list (10 newest games) in localStorage; another device can take over a seat with name + 4-digit PIN.
- Full spec: `CONTRACT.md` ("v2 additions" overrides the earlier parts).

## Done
- v1: playable rooms (create/join/ready/tokens/settings/start), full turn loop, buying, auctions, rent, cards, 광야, doubles, building, mortgages, debt and bankruptcy, trades, round limits, host tools (kick, skip, end, restart, claim host), emotes, animations and sound, original SVG art, Korean guide, tests and bot harness.
- v2 board and rules: 40-square 11×11 board; 16-card 은혜/말씀 decks incl. nearest road (rent × 2) and nearest well (fresh dice × 10); two tax squares (감사 헌금 150, 건축 헌금 100); building stock (기도처 32, 성전 12, hotel ↔ 4 houses, short-stock hotel sell-down); mortgaged-square transfer fee (10% or lift now at 110%); bank bankruptcy → auction queue; auctions open to everyone incl. the decliner; house rules 구제함, 새벽 기도 400, 광야에서도 통행료 받기 (default on).
- Endless mode: no bankruptcy, 은혜의 탕감 (`forgive`) when the debtor truly can't raise the amount, `players[].forgiven`, ends by host or round limit, endless-specific kick/skip rules.
- Save/resume: host pause/resume, 60-day retention for endless or paused rooms, PIN rejoin from another phone (lockout after 5 wrong PINs in 10 minutes), home-screen 이어하기 list.
- Bots and auto-play: host `addBot` ("AI 순례자 N"), `setAuto` for self/host/absent players in endless, server-side `server/bot.js` with safe fallbacks.
- Guide (`guide/guide.js`) covering every rule above, both full card lists, endless mode, save/resume, bots, host tips (time-based classic settings, week-long endless game); README with board tables, mode comparison, deploy steps.
- Mass simulation: `tests/mass-sim.mjs` runs tens of thousands of classic and endless games — numbers: see `tests/RESULTS.md`.

## Next
- Play-test a full game with 4–8 real phones at a church event, and a week-long endless game with a youth group; tune pacing (round limits, start money, bot speed) from what happens.
- Verify reconnect and PIN rejoin on iOS Safari and Android Chrome (screen lock, app switch, flaky Wi-Fi, switching phones).
- Async endless play: bots only move while someone has the room open; consider a scheduled tick (cron) so auto-play advances when nobody is watching, and some kind of "your turn" nudge (share link, optional web push).
- Accessibility pass: contrast on parchment, screen-reader labels for board squares and buttons, larger tap targets on the 11×11 board.
- Optional English UI (net.js already stores a language choice; guide text is Korean only).
- Spectator mode (watch a room by code without a seat) and a host "kiosk" view for a TV/projector.
- Seasonal decks (Christmas, Easter) without changing rule numbers.

## Open decisions
- Endless-mode pacing: is 1600 start money and 200 만나 right for multi-day play, or should endless offer a gentler economy (e.g. bigger 만나, cheaper building)?
- Should 은혜의 탕감 carry any lasting cost beyond being recorded (e.g. shown on the final ranking), or stay purely gracious?
- Whether to add a per-turn time limit (auto-play after N minutes) for large in-person groups, beyond the 60 s offline skip and 5-minute endless auto-play.
- Default for the 구제함 pot (off) — confirm with play-testing.
- Whether the scripture references on cards should link out to a Bible reader, and which translation (개역개정 licensing vs. paraphrase).
