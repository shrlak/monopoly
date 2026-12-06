# 약속의 땅 — art style v3 ("Sunlit Galilee")

All art is original, hand-written SVG in one look: **glossy toy pieces on a sunlit board**. Bright daylight, clean
shapes, soft plastic shading, one navy outline. Nothing from the v2 night-blue / parchment / gold look, and nothing
copied from any commercial property-trading game (no logo, mascot, token, tile or card art; only genre conventions).
The design system it serves is `DESIGN.md` (colors, type, motion).

## Palette

| role | hex | use |
|---|---|---|
| outline | `#1d2b53` | every outline in tokens, buildings, tiles, icons |
| ink | `#14213d` | shadows (as low-opacity fill), logo drop shadow |
| sky 1 / 2 / 3 | `#9be2ff` / `#4bb8f5` / `#1f86e6` | sky gradients, app icon, OG |
| sea | `#16c2b4` (light `#5fe6d8`, deep `#0b8584`) | water, temple dome, fish |
| sand | `#fff7e8` / `#e9d3ae` / `#c9a877` | board surface, slab edges, map ground |
| grass | `#a5dc62` → `#7cb342` → `#4f8a24` | hills, olive trees, leaves |
| white plastic | `#ffffff` → `#dfe7f6` → `#aebbd8` | token bases, dove, walls, columns, dice |
| coral | `#ff8a6b` → `#f2554f` → `#b8333a` | roofs, fins, seals, 은혜 accents |
| clay | `#ffb27a` → `#ee7f40` → `#a94e22` | oil lamp |
| wood | `#f2b46b` → `#d4843d` → `#8f4f1f` | ark hull, posts, gavel, offering box |
| violet | `#b49cff` → `#7f5cf2` → `#4b31a8` | lyre token |
| sunflower (CTA) | `#ffe27a` → `#ffc93c` → `#f29100` | sun, flames, sparkles, trophy |
| coin | `#fff6c9` / `#ffd34d` / `#d99a00` | 달란트 coins only (gold survives only as money) |
| 은혜 deck | `#ff9a6e` → `#ff5f7e` | grace card back / tile |
| 말씀 deck | `#6d8bff` → `#7b5bf5` | word card back / tile |

Group colors and player colors always come from `window.BOARD` (`GROUPS[g].color`, `PLAYER_COLORS`); the art never
bakes them in. Tokens are neutral so the UI's player-color ring around the base reads.

## Light and materials
- **One light, top-left.** Every shape is shaded light top-left → dark bottom-right.
- **Toy plastic** = radial gradient centred at ~(35 %, 28 %) of the shape: highlight → light → mid → dark, plus one
  small white specular ellipse (rotated −30°) near the top-left, and where it helps a short white "rim light" stroke
  along the top-left edge (opacity .8–.95).
- Flat parts (walls, cards, signs) use a 2-stop linear gradient, light at top-left.
- Ground contact: soft radial ellipse of ink at 25–30 % → 0 under each standing object. No blur filters (performance).

## Outlines
- Outline `#1d2b53`, round joins and caps. **2.2 units in a 64 box** for main silhouettes (≈ 3.4 %), 1.4–1.8 for inner
  parts (eyes, windows, fins). Supply icons use 2.8 (they show at ~20 px).
- Grouped round shapes (wool, tree crowns): draw the outline layer first (same circles, r + 1.1, outline color), then
  the fills on top, so there are no inner seams.
- Stroke-based parts (lyre arms, lamp handle, stems): outline stroke (inner width + 4) under a gradient stroke.
- Map art (`board-center.svg`) uses soft same-hue outlines instead of navy so the centre stays calm.

## Tokens (`tokens/*.svg`)
- viewBox `0 0 64 64`, transparent. Upright figurine on a **white round base**: base top ellipse centre (32, 51),
  rx 20, ry 6; side band 4.6 tall; base bottom at y ≈ 61.6; ground shadow centred (32, 60.2). The figure stands on
  the base top and fills y ≈ 7–52.
- Seen slightly from the front/above, so they read correctly when the UI stands them upright on the tilted board
  (`.pl-token-stand`, `transform-origin: 50% 100%` = the base bottom).
- Each token has one dominant material color so the 8 tokens are easy to tell apart: dove white, fish sea + coral fins
  on a wave, ark wood + coral roof, lamb cream wool, lamp clay + flame, scroll cream + wood knobs, lyre violet, olive
  green.
- Readable at 28 px; best at 40–56 px. Player ring: draw it around the base ellipse (≈ 62 % of the width, centred at
  80 % of the height).

## Buildings (`buildings/*.svg`, `icons/supply-*.svg`)
- viewBox `0 0 64 64`, oblique 3/4 view: front face flat to the viewer, side face receding up-right, top visible.
- 기도처 (house): white walls, coral gable roof, small white cross, wood door, round sky window.
- 성전 (temple): white podium + four white columns on a shaded cella, entablature with a sea-colored stripe,
  turquoise dome with a sunflower finial. Both stand at y ≈ 54–56, so they sit on the tile band.
- Readable at 18 px (roof/dome color carries them).

## Tiles (`tiles/*.svg`)
- viewBox `0 0 64 64`, transparent.
- **Corners** (start, wilderness, sabbath, whale) are round scene badges: white rim circle r 29.6 with outline,
  inner scene clipped to r 26.4 with its own sky.
- **Other tiles** are single objects with a soft ground shadow: card pairs (grace coral, word indigo), offering box,
  building fund (chapel + coin stack), signpost, Jacob's well, Siloam pool with colonnade.

## Cards (`cards/*.svg`)
- viewBox `0 0 200 280`, corner radius 20. Back = deck gradient + faint white sunburst rays (8 %), white rings
  (22 %), a few white sparkles, white inner border (3 px) + dotted inner line, centred white emblem disc with a soft
  drop. No text on the backs (the UI labels the decks). `frame.svg` = plain white card front with a sand header band.

## Logo
- `logo.svg` (610 × 270): the four syllables are real `<text>` (font-family `'Pretendard Variable', Pretendard, …,
  'Apple SD Gothic Neo', 'Malgun Gothic', 'Noto Sans KR', sans-serif`, weight 900), each syllable placed by its own
  centre so any Hangul fallback font keeps the layout. "의" is set at 64 % size. Layers via `<use>`: soft ink drop,
  white sticker rim (stroke 34), deep-blue extrusion (`#11307a`, 10 units down), blue outline (`#2563d9`, stroke 16),
  white → ice-blue face. Sun top-right, olive branch bottom-left, two sparkles.
- `logo-mark.svg` / `icons/favicon.svg` (512): sky rounded square (r 112), sun, cloud, green hills, sea, one big white
  die. App PNGs are rendered full-bleed (no rounded corners) from the same art.

## Backgrounds
- `bg.svg`: 300 × 300 tile, transparent, white puffs and sparkles at 14–50 % opacity, nothing touches the edges.
- `clouds.svg`: 1200 × 420, four separate puffy clouds (white with an ice-blue underside) for parallax layers.
- `board-center.svg`: 600 × 600 top-down map — Mediterranean on the left, green hill country, Mount Hermon, the
  Sea of Galilee, the Jordan, the Dead Sea, olive trees, small white towns with coral roofs, dotted roads, clouds.
  The centre is kept quiet for the deck piles and title.

## Do / don't
- Do keep every new piece in a 64 box with the outline, light and gloss rules above; test it at 18–28 px.
- Do prefix every `id` with the file name (`dove-b`, `tstart-sun`, `gback-bg` …): SVGs may be inlined together.
- Do keep files small (icons < 6 KB, map < 80 KB) and use no filters, masks or embedded bitmaps.
- Don't use gold for anything but coins/money; don't bring back night-blue, parchment or serif titles.
- Don't put player or group colors inside tokens/buildings; the UI applies them.
- Don't add drop-shadow filters inside the SVGs; the UI adds elevation with CSS when needed.
