# 약속의 땅 — design system v3 ("Sunlit Galilee")

Spencer's feedback (2026-12-06): the v2 look (night-blue + parchment + gold) is too close to his other app, the
church-retreat hidden-role game. He wants it to feel like a modern, polished **mobile property-trading board game**
(he named Monopoly GO as the reference for feel: big physical dice roll, a 3D board you look into, tokens hopping
square to square, juicy money and card moments, bright playful UI) and **more refined**.

**Original design only.** Use the genre's conventions (square ring board, colored property bands, deed-style cards,
big roll button, 3D dice) but copy nothing from Monopoly / Monopoly GO: no logo, mascot, "GO" lettering, wordmarks,
card layouts, tile art, board artwork, fonts, sounds or trade dress. All names stay ours (약속의 땅, 달란트, 기도처,
성전, 은혜/말씀 카드, 광야, 고래 뱃속, 안식일, 새벽 기도 …). Nothing may be reused from the v2 look: retire night-blue,
parchment and gold as the base. Gold survives only as the coin/money material.

## Mood
Bright daylight over the Sea of Galilee: clear sky, turquoise water, warm sand, olive green. Toy-like glossy materials
on the board (like a premium physical board game photographed in sunlight), with a **clean, modern, iOS-grade UI**
around it: white and frosted-glass surfaces, soft layered shadows, generous spacing, one strong accent per screen.
Playful in motion, calm in layout.

## Color tokens (CSS custom properties, prefix `--c-`)
| token | value | use |
|---|---|---|
| `--c-sky-1` / `--c-sky-2` / `--c-sky-3` | `#9be2ff` / `#4bb8f5` / `#1f86e6` | page background gradient (top → bottom), clouds in white |
| `--c-sea` | `#16c2b4` | secondary accent, focus rings, links |
| `--c-sand` | `#fff7e8` | board surface, warm panels |
| `--c-sand-edge` | `#e9d3ae` / `#c9a877` | board slab sides (light / dark) |
| `--c-olive` | `#7cb342` | grass rim around board, nature details |
| `--c-surface` | `#ffffff` | cards, sheets, HUD (glass variant: `rgba(255,255,255,.72)` + `backdrop-filter: blur(18px) saturate(1.4)`) |
| `--c-ink` / `--c-ink-2` / `--c-ink-3` | `#14213d` / `#4f5d78` / `#8a96ad` | text primary / secondary / tertiary (all ≥ 4.5:1 on white except ink-3, only for ≥ 14px bold or decoration) |
| `--c-line` | `rgba(20,33,61,.10)` | hairlines |
| `--c-cta` / `--c-cta-edge` / `--c-cta-ink` | `#ffc93c` / `#f29100` / `#3d2200` | THE main action (roll button, primary CTA) — sunflower yellow, chunky 3D edge |
| `--c-go` / `--c-go-edge` | `#2bc66f` / `#1c9551` | buy / confirm / positive money |
| `--c-blue` / `--c-blue-edge` | `#2f7cf6` / `#1d5bc4` | secondary actions |
| `--c-red` / `--c-red-edge` | `#ff5a5f` / `#c9363b` | pay, debt, destructive |
| `--c-coin` / `--c-coin-edge` | `#ffd34d` / `#d99a00` | coins, 달란트 amounts icon |
| `--c-grace` | `#ff8a65` → `#ff5f7e` | 은혜 카드 deck (warm coral) |
| `--c-word` | `#5b7cfa` → `#7b5bf5` | 말씀 카드 deck (indigo-violet) |

Group colors (already updated in `server/board.js`; always read `window.BOARD.GROUPS[g].color`):
patriarchs `#b8743a`, exodus `#4cc3f5`, conquest `#f0629a`, kingdom `#ff9a3c`, exile `#ef4f4f`, gospel `#ffcf3f`,
church `#2ec27e`, zion `#3a63e0`.

Player colors: keep `BOARD.PLAYER_COLORS` but render them as bright rings/badges on white.

## Typography
- One family: **Pretendard Variable** (modern Korean sans, OFL) from
  `https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css`,
  fallback `-apple-system, "Apple SD Gothic Neo", "Noto Sans KR", system-ui, sans-serif`.
- Scale (px): 12 caption · 14 footnote · 16 body · 18 callout · 22 title-3 · 28 title-2 · 36 title-1 · 56 display.
  Weights: 500 body, 650 labels, 800 titles/numbers. Letter-spacing −0.01em to −0.03em on large sizes.
- Money and all counters use `font-variant-numeric: tabular-nums` and weight 800.
- Big numbers on the board/dice/cash bursts: white with a 2–3 px dark outline (`-webkit-text-stroke` or layered
  text-shadow) so they read over any background — the "game number" style.
- Gowun Batang and Noto Sans KR as primary fonts are retired.

## Shape, depth, spacing
- 4 px grid; spacing 4/8/12/16/20/24/32.
- Radius: 10 small · 16 controls · 22 cards/sheets · 28 big panels · 999 pills.
- Elevation: `--e1: 0 1px 2px rgba(20,33,61,.08)`, `--e2: 0 6px 18px rgba(20,33,61,.12), 0 1px 2px rgba(20,33,61,.06)`,
  `--e3: 0 18px 40px rgba(20,33,61,.18), 0 4px 10px rgba(20,33,61,.08)`.
- "Chunky" game buttons (CTA, buy, pay, bid): solid face color, 4–6 px darker bottom edge (box-shadow 0 5px 0 edge),
  a subtle top highlight; on press drop 4 px and lose the edge. Secondary buttons: white, ink text, e1, no edge.
- Touch targets ≥ 44 px. Respect safe areas.

## Board (the hero)
- The board is a thick sand-colored **slab** on an olive/grass mat, viewed in **3D perspective** by default
  (`rotateX` ≈ 34–40°, gentle `perspective` ≈ 1200 px), with a toggle to a flat top-down view. Camera follows the
  active token (smooth translate/scale), as in mobile board games; a "전체 보기" button shows the whole board.
- Tiles: white cards on the slab with a **thick colored band** (group color) on the inner edge, name in ink 650,
  price in a small pill. Corners are larger, illustrated tiles. Owned tiles show a player-color flag/marker on the
  outer edge; buildings stand up on the band (little 3D 기도처 houses, 성전 temple).
- Tokens are glossy toy figurines on round bases, standing upright (counter-rotated against the tilt), with a soft
  contact shadow on the board, and a player-color ring around the base.
- Board center: bright illustrated map (sea, Jordan river, hills, olive trees, little towns) + the two deck piles.

## Motion
- UI: springy, short. `--ease-spring: cubic-bezier(.34,1.56,.64,1)`, `--ease-out: cubic-bezier(.22,1,.36,1)`;
  180–320 ms for UI, sheets slide up with spring.
- Dice: two large white rounded dice with colored pips thrown from the roll button up over the board, tumbling in
  3D, bounce 2–3 times with squash, settle on the rolled faces, then a total badge pops. ~1.3 s total.
- Token hop: ~200–240 ms per square, arc with squash & stretch, tiny dust on landing, camera follows each hop;
  passing 새벽 기도 triggers a coin burst.
- Money: coin bursts fly to/from the player's cash pill, the counter rolls up/down.
- Respect `prefers-reduced-motion` (short fades instead).

## Implementation contract (UI ↔ FX), v3
Board DOM (built by `ui/ui.js`):
```
.pl-boardview            viewport (overflow hidden, perspective)
  .pl-camera             camera transform (translate/scale), animated by UI
    .pl-board            the plane: fixed size in board units (BOARD_PX, e.g. 1100 px), transform: rotateX(var(--tilt)),
                         transform-style: preserve-3d; var(--tilt) is 0deg in flat view
      .pl-sq[data-i]     tiles, absolutely positioned in board units
      .pl-tokens         token layer (preserve-3d)
        .pl-token[data-pid]   positioned by transform: translate3d(var(--tx), var(--ty), 0) in board units
          .pl-token-stand     upright: transform: rotateX(calc(-1 * var(--tilt))); transform-origin: 50% 100%
            img + base ring
```
`FX.init(cfg)` receives, in addition to the v2 fields (`root, boardEl, squareRect, tokenEl, cashEl, potEl`):
- `plane()` → the `.pl-board` element; `boardPx()` → its size in board units;
- `squareCenter(i)` → `{x, y}` in board units (centre of the tile's standing area);
- `standEl(pid)` → the `.pl-token-stand` of that token; `tilt()` → current tilt in degrees;
- `onHop(pid, i)` → UI callback at each landing (camera follow + tile bounce);
- `rollButton()` → the roll button element (dice are thrown from it), may be null.
`FX.hopToken(pid, path, {kind})` animates the `.pl-token` along `squareCenter` points in board units (inline
transform), lifting via the stand (`translateY` in its upright frame), and at the end sets `--tx/--ty` on the token
to the last square's centre and removes its inline transform. UI then re-lays out tokens that share a square.
Kinds: `walk` (hops), `jump` (card teleport: one big arc), `whale` (dive/sink then rise at 광야).
`FX.rollDice(d1, d2, {byMe, fromEl})` runs in a screen-space overlay above the board.
All other FX functions keep their v2 signatures and return Promises; screen-space effects use `squareRect(i)`
(`getBoundingClientRect` of the tile, which is correct in 3D).

## Rules for every agent
- Edit only the files you own (listed in your brief). Do not commit or push; the integrator does.
- Keep every API in `CONTRACT.md` working; all `node --test tests/*.test.mjs` must still pass.
- No browser is available to agents: check DOM/logic with jsdom (`/tmp/plshots/node_modules/jsdom`). The integrator
  checks the real look in a browser after you finish.
- Load and follow the design skills available to you (e.g. `anthropic-skills:apple-design` for review,
  `anthropic-skills:theme-factory`, `anthropic-skills:canvas-design` for art, `ui-ux-behaves:ui-ux` for states,
  `design:design-critique` before you finish).
