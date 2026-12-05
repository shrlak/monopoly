# CLAUDE.md

## What this is
약속의 땅 (Promised Land): an original, Christian-themed online property-trading board game for phones. Players create a room on the GitHub Pages site, share a 5-letter code, and play together (2–8 players) on their own devices. Every place, card and term comes from the Bible (하란 → 새 예루살렘).

**Read `CONTRACT.md` first.** It is the source of truth for architecture, rules, the client→server API, the view shape, the event feed and the FX API. Board, cards, tokens and rule numbers live in `server/board.js`.

## Layout
- `index.html`, `site.webmanifest` — page shell (static, no build step; classic `<script>` tags, no modules/frameworks)
- `server/board.js` — data only; `server/engine.js` — pure ESM rules engine (Deno + Node 20+); `server/handler.js` + `server/index.ts` — Supabase Edge Function `promised-land`
- `web/` — `config.js` (UI words, colors, backend URL), `board-data.js` (GENERATED from board.js), `net.js`, `app.js`
- `ui/` — `ui.js`/`ui.css` (screens), `fx.js`/`fx.css` (animations, WebAudio sound), `dev.html` (offline playground)
- `assets/` — original SVG art; `guide/guide.js` — `window.GUIDE` (Korean rules + tips); `tests/`; `tools/`
- Backend: table `public.pl_rooms(code, state jsonb, v, updated_at)` (RLS on, no policies); Realtime channel `pl:<CODE>`, event `update` `{v}`; clients also poll `state` every 3 s.

## Commands
```bash
python3 -m http.server 8000          # run locally → http://localhost:8000 (ui/dev.html for offline screens)
node --test tests/                   # tests
node tools/build-board.mjs           # regenerate web/board-data.js after editing server/board.js
# redeploy the edge function after changing server/*:
mkdir -p supabase/functions/promised-land
cp server/index.ts server/handler.js server/engine.js server/board.js supabase/functions/promised-land/
supabase functions deploy promised-land --no-verify-jwt --project-ref datihyxdmpshreyifvzn
```
Pages deploys from `main`, repo root. Push to `main` to ship the front end.

## Rules for changes
- **Originality**: never use any commercial board game's name, logo, mascot, square names, card-deck names, money look or rule-book wording. Names come from `server/board.js` / `web/config.js`.
- **Korean UI**, warm and respectful toward scripture; audience is church youth and families.
- **Mobile-first** (360–430 px portrait), still fine on desktop. Respect `prefers-reduced-motion`; sound off by default.
- **The server is the only authority.** The client never decides dice, money or rules; it renders `view` and animates `events`.
- If `server/board.js` changes, regenerate `web/board-data.js` and redeploy the function together.
- Keep `README.md`, `HANDOFF.md`, `CONTRACT.md` and `guide/guide.js` in step with features and numbers.
