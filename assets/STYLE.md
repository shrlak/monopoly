# 약속의 땅 — art style notes

All art is original, hand-written SVG. Keep every new piece in this look so the board reads as one set.

## Palette

| role | hex | use |
|---|---|---|
| night | `#141a33` | page background, logo ground, dark panels |
| night-2 | `#1f2850` | raised dark panels, sky gradient middle |
| night-3 | `#2f3b73` | sky horizon, dark highlights |
| parchment | `#f4ead5` | board, cards, light text on night |
| parchment-2 | `#e8d9b5` | parchment shade, paper edges |
| parchment-3 | `#cdb98c` | deep paper shade, worn edges |
| gold | `#e3b448` | main accent, rims, money, titles |
| gold-light | `#f8e3a0` | gold highlight / shine |
| gold-deep | `#b07d22` | gold shade |
| gold-dark | `#6e4c12` | darkest gold, engraved lines |
| ink | `#2b2340` | outlines, text on parchment |
| pewter-light | `#eef0f5` | silver highlight (token bases) |
| pewter | `#a9afbf` | silver mid |
| pewter-dark | `#5c6274` | silver shade |
| flame | `#ffb347` → `#ff7a1a` | lamp flame, warm glows |
| glow | `#fff2c2` | holy light, halo (use with low opacity) |

Group colors (from `server/board.js` GROUPS — always take them from `window.BOARD.GROUPS`):

| group | name | color |
|---|---|---|
| patriarchs | 족장의 길 | `#9a6b4f` |
| exodus | 출애굽 | `#6fb7d6` |
| conquest | 약속의 땅 | `#d66fa5` |
| kingdom | 왕과 선지자 | `#e8913a` |
| exile | 포로와 귀환 | `#d94b4b` |
| gospel | 예수님의 발자취 | `#f2c94c` |
| church | 열방의 교회 | `#4caf7a` |
| zion | 거룩한 성 | `#5468c9` |

Player colors (`PLAYER_COLORS`): `#e94b5a #3d8bfd #2fb67c #f2b33d #9b5de5 #ff7f3f #21b3c6 #e66bb5` — the UI puts these as a ring around the neutral tokens.

## Light and shading
- One light source, **upper left**. Highlights top-left, shade bottom-right.
- Soft linear gradients (3–5 stops), no hard cel shading. A thin white/gold-light shine stroke on the lit edge.
- Objects stand on a soft elliptical ground shadow (radial black, ~30 % → 0).
- Metal gold gradient (top-left → bottom-right): `#fff3c4 0%`, `#f4d27a 25%`, `#e3b448 55%`, `#b8862a 80%`, `#80591a 100%`.
- Pewter base gradient: `#f4f5f8` → `#c5cad6` → `#8f96a8`; base side band `#5a6072` ↔ `#b9bfcc`.

## Outlines
- Ink outlines `#2b2340`, round joins. Stroke ≈ 1.4–1.8 in a 64-unit box (≈ 2.2–2.8 % of the size) so silhouettes stay clear at 24 px.
- For grouped round shapes (wool, clouds) draw the outline layer first (thicker stroke), then the fills on top, so there are no inner seams.

## Shapes
- Clean, friendly, slightly rounded silhouettes; avoid thin details under 1.5 units in a 64 box.
- Tokens: viewBox `0 0 64 64`, transparent, figure in gold on a pewter round base (base top ellipse at y≈50), seen slightly from above. Neutral: no player color inside.
- Buildings: viewBox `0 0 64 64`, 3/4 view from front-left above. 기도처 = white chapel with green roof and gold cross; 성전 = marble columns, gold roof, warm halo.
- Tiles/cards (other art agent): keep 64-unit or 100-unit boxes, same gold/ink/parchment, same light direction.

## Type
- Titles: **Gowun Batang** 700 (serif, Korean). Body/UI: **Noto Sans KR**.
- Gold title on night: fill `#e3b448` → `#f8e3a0` gradient, optional 1 px `#6e4c12` shadow below.

## Gradient id rule
Every SVG may be inlined into the page, so prefix all `id`s with the file name (e.g. `dove-gold`, `temple-glow`) to avoid clashes.
