# HANDOFF — 약속의 땅

## Goal
Spencer asked for an online, Christian version of the classic property-trading board game genre: every place name and term made Christian/biblical, playable in the browser from GitHub Pages (repo `shrlak/monopoly`), where several people can create a room and join it from their own phones. He asked for it to be built with many agents working in parallel on separate roles, with realistic, immersive animations.

The result is an **original** game, 약속의 땅 (Promised Land): a pilgrimage from 하란 to 새 예루살렘 through 8 biblical groups, with 달란트 money, 기도처/성전 buildings, 은혜 카드/말씀 카드 decks, 광야 and 고래 뱃속 corners, and an optional 안식일 구제함 pot. No commercial game's names, art or wording are used.

Live: https://shrlak.github.io/monopoly/

## Architecture summary
- **Front end**: static GitHub Pages site, no build step. Classic scripts loaded in order: supabase-js UMD → `web/board-data.js` → `web/config.js` → `guide/guide.js` → `web/net.js` → `ui/fx.js` → `ui/ui.js` → `web/app.js`. Mobile-first Korean UI.
- **Back end**: one Supabase Edge Function `promised-land` (project ref `datihyxdmpshreyifvzn`), the only authority. `server/handler.js` does HTTP + PostgREST; `server/engine.js` is the pure rules engine; `server/board.js` is the data.
- **State**: Postgres `public.pl_rooms(code pk, state jsonb, v int, updated_at)`, RLS on with no policies; optimistic writes on `v`; rooms idle for 3 days are deleted.
- **Sync**: after each change the function broadcasts `update {v}` on Realtime channel `pl:<CODE>`; clients re-fetch `state`, and also poll every 3 s (which marks them online).
- **Animation**: the view carries an `events` feed (last 40, increasing ids); `ui/ui.js` plays new events through `window.FX` (3D dice, token hops, card flips, coin flyers, building pops, confetti, synth sound).
- **Sessions**: each device keeps `{code, playerId, token}` in localStorage; in-game rejoin works only from the same device/browser.
- Full spec: `CONTRACT.md`.

## Done
- (integrator fills in)

## Next
- Play-test a full game with 4–8 real phones at a church event; tune pacing (round limits, start money) from what happens.
- Verify reconnect paths on iOS Safari and Android Chrome (screen lock, app switch, flaky Wi-Fi).
- Accessibility pass: contrast on parchment, screen-reader labels for board squares and buttons, larger tap targets.
- Optional English UI (net.js already stores a language choice; guide text is Korean only).
- Spectator mode (watch a room by code without a seat) for projector screens at events.
- Host "kiosk" view: a large shared board for a TV while players use phones as controllers.
- More card variety and seasonal decks (Christmas, Easter) without changing rule numbers.

## Open decisions
- Should a player be able to rejoin a running game from a different device (e.g. host re-seat by code), or stay same-device only?
- Defaults for the 구제함 pot rule and for auctions (contract: auction on by default; pot default set in `server/engine.js`) — confirm with play-testing. The guide assumes pot is an opt-in rule the host turns on.
- Whether to add a time limit per turn (auto-skip) for large groups, beyond the 60 s offline skip.
- Room retention: 3 days of inactivity today; is that enough for multi-session retreats?
- Whether the scripture references on cards should link out to a Bible reader, and which translation (개역개정 licensing vs. paraphrase).
