# Jitter and flow

State: built 2026-12-28.
Facts hold on `e3e519a`.

## Context

Every tile now sits exactly on its pattern, so a mosaic can look mechanical. This adds two ways to loosen it: **jitter**,
where tiles stray by chance, and **flow**, where they turn to follow the picture or a pattern. They are one feature
because both change where a tile goes and how it turns, in one step of `layMosaic`.

## What the user gets

| Control  | Panel      | Values                          | What it does                                    |
| -------- | ---------- | ------------------------------- | ----------------------------------------------- |
| Flow     | Layout     | None, Contours, Swirl, Waves    | Turns each tile to lie along the flow           |
| Position | Randomness | 0 to 100% of a tile (`scatter`) | Moves each tile up to that far, across and down |
| Turn     | Randomness | 0 to 180° (`twist`)             | Turns each tile up to that far, either way      |
| Shrink   | Randomness | 0 to 70% (`shrink`)             | Makes each tile smaller by up to that much      |

- **Contours** runs along edges in the picture. **Swirl** runs round the middle. **Waves** is smooth noise from the seed.
- All start at none or 0. They add together: Contours with a Turn of 10° looks hand-laid.
- Shuffle changes the jitter and the waves along with the shades.

## Where it stands now

Measured in Node on this machine, 200 across (about 27,000 tiles), a 1500 × 1000 test picture:

| Step                               | Median              |
| ---------------------------------- | ------------------- |
| `layMosaic` today: hexagon         | 2.1 ms              |
| `layMosaic` today: puzzle, Hilbert | 8.1 ms, 10.0 ms     |
| Contours, rough prototype          | 4.3 ms (0.2 at 48)  |
| Jitter pass, rough prototype       | about 2 ms, one run |
| Hexagon file, with jitter          | 1.96 MB to 2.66 MB  |

The prototype's contours were a median of 0.05° from the truth on concentric rings, and 1.5° at the 99th percentile.
**The dearest case, puzzle with contours, adds up to an estimated 14 ms** of layout, against the 16 ms redraw budget.
Drawing is on top of that, so it is measured before this is called done.

## Chosen from the look sheet

- Contours close to the picture: the narrow blur reaches one tile. Smoother ones smear small things, such as an eye.
- Waves of five swells. Position up to 100%, Turn up to 180°, Shrink up to 70%.
- Found there: the wide blur of 8 tiles stops short in a flat sky, and the tiles turn abruptly where it ends. Direction must
  reach the whole picture and fade out smoothly. Paint has a few dark specks today, and Contours may not add to them.

## Acceptance criteria

1. With all four at their defaults, every shape's SVG is byte for byte what it is today, and an old link loads the same.
2. No tile moves, turns or shrinks past its setting. Each of the three uses its own chance, so moving one slider leaves
   the other two, and every tile's shade, as they were.
3. The same link gives the same file. Another seed gives another.
4. Contours lie within 3° of a straight edge at any angle, and of rings. A flat picture leaves tiles upright.
5. A tile takes the picture's colour where it **lands**, so the picture stays readable as tiles scatter.
6. No bare strip at the edges for the repeated patterns: enough tiles are laid outside to stray in.
7. The preview matches the file in both renderers, with turned letters included.
8. The four settings are kept in the link, held to their limits, and left out of it at their defaults.
9. The controls work by mouse and keyboard, at a desk's width and at 375 and 320.

## Decisions, with what I recommend

- **Hilbert** takes Shrink only, through its existing `resized`. Position, Turn and Flow are disabled for it, with a hint,
  because the line would come apart.
- **Puzzle takes everything.** I said before that it should opt out, but scaling already separates its pieces, and loose
  pieces look like a jigsaw on a table.
- **Paint:** while Flow is on it replaces Paint's Direction, which is disabled. Strokes keep a little of their own scatter.
- **Gaps and overlaps are the look.** Interlocking tiles that turn no longer fit. They are not shrunk to hide it: Gap and
  Shrink are there for that.
- **Shrink only shrinks.** Growing as well would double up with Scaling's Random and pile up overlaps.

## Design

- **`src/core/flow.ts`, new.** `FLOWS`, and `flowField(kind, { sample, across, down, perTile, seed })`, giving
  `(x, y) => degrees`.
  - Contours: brightness times alpha on a grid of one cell a tile, Sobel, then a structure tensor blurred narrowly plus a
    little of a wide blur, so flat areas take their neighbours' direction. Angles fold to −90° to 90°, so letters and
    hearts are never upside down. No measurable gradient gives 0.
  - Swirl: the tangent about the middle. Waves: smooth seeded noise about five swells across the longer side.
- **`src/core/jitter.ts`, new.** Four draws a tile (x, y, turn, size), always all four, from a stream of its own made from
  the seed. The existing shade and luck stream is untouched, which is what holds criterion 1.
- **`src/core/mosaic.ts`.** For each placed tile: jitter its place, drop it if its reach is wholly outside, sample there,
  turn = own turn + flow + jitter, scale × shrink. `turn` stays `undefined` where nothing turns. `resized` and the sort by
  size run for Shrink as well as Scaling, the sort only where scales differ.
- **`src/core/tilings.ts`.** `cover` takes a margin. Today's tiles come first in today's order and the extra ones after, or
  leaving 0 would reshuffle every shade. The margin is fixed while anything is loose, so a moving slider does not flicker.
- **`src/core/shapes.ts`.** `Space` gains `loose` and `flowing`; `Shape` gains `joined`, true for Hilbert. Words, puzzle and
  paint keep their own grids, so they may show background at the edge.
- **`src/core/settings.ts`, `controls.ts`, `index.html`.** As `variance` and `scaling` do it. `toLink` leaves the four out at
  their defaults.
- **`src/draw/webgl.ts`: a fault waiting to happen.** The vertex shader moves every letter to a whole-pixel baseline, which
  is right only for upright ones. It must be skipped where a letter is turned. No letter has ever turned until now.

## Edge cases

- **Pictures:** one pixel and flat ones lie upright. Very tall: the margin must not go far past `MOST_TILES`; test it at 1 and
  7 across. Part transparent: contours follow the cut-out's outline, and a tile landing on clear is left out.
- **Settings:** each limit; no gap; every scaling with Shrink; a link with nonsense in any of the four.
- **Words:** turned accents, wide scripts and emoji. **Puzzle:** one piece tall. **Hilbert:** Shrink stays joined.
- **No picture yet:** all four show on the grey picture. **WebGL lost or refused:** nothing new, the scene is the same kind.
- **Circle:** turning cannot be seen, and nothing is said about it.

## Performance risk

- Contours are worked out again on each redraw. If puzzle with contours is over 16 ms at 200 across, the field is kept in
  `engine.ts` by picture and across, so only a change of either pays for it.
- Measured on the graphics card against `e3e519a`: hexagon, puzzle, words and paint, each plain and with everything on.
- The file grows by about a third with everything on. That is accepted, and the footer already shows it.

- **Found in part 2:** the jitter pass is dearer than the prototype said. Layout of hexagons at 200 across goes from 2.6 to
  13.6 ms with all three on, and puzzle from 10.6 to 19.4 ms, in Node. Most of it is the sort by size, which Scaling pays
  for today as well (hexagons 9.1 ms, puzzle 16.1 ms). Part 6 makes the sort cheaper, with the order kept exactly.

- **As built:** the sort by size costs about half what it did (`sort.ts`), which Scaling gains by too, and contours are kept
  until the picture or the tiles across change. A whole redraw at 200 across on an M4 Pro's card, busy with other work,
  median ms:

  |         | Plain, before and now | Scaling random, before and now | Everything on |
  | ------- | --------------------- | ------------------------------ | ------------- |
  | Hexagon | 6.8, 6.1              | 16.0, 11.4                     | 15.9          |
  | Words   | 10.6, 10.5            | 19.4, 14.2                     | 18.1          |
  | Puzzle  | 12.9, 12.6            | 22.9, 17.1                     | 21.2          |
  | Paint   | 13.5, 13.2            | 32.3, 25.6                     | 20.8          |
  | Hilbert | 15.0, 14.2            | 24.3, 20.5                     | 21.5          |

  So with everything on, only hexagons are inside 16 ms. The rest are no slower than Scaling alone was before,
  and that was accepted on 2026-12-28.

- **Strokes in a flow** are placed more evenly than the rest (0.4 of a cell, not 0.8), or slits show where they fan out.

## Out of scope

A strength for Flow, drawing your own flow, moving the swirl's middle, animation, and new shapes.

## Parts, in order

- [x] **1. Look sheet.** Core only, no controls: a headless sheet of six shapes by flow and jitter on a photo and a drawing.
      _Check: you choose from it. Ranges, blur and swell size are set here, before the rest is built._
- [x] **2. Jitter in the core,** with the margin in `cover`. _Check: criteria 1, 2, 3, 5 and 6 as unit tests, seen failing
      first. The SVGs of today are hashed before anything changes, for criterion 1._
- [x] **3. Flow in the core,** with Paint and Hilbert. _Check: criterion 4, and the angle of every kind, as unit tests._
- [x] **4. Turned letters in WebGL.** _Check: new cases in `smoke/draw.spec.ts` for turned letters, emoji, hearts and
      paint, in both renderers, failing before the fix._
- [x] **5. Settings, link and controls.** _Check: criteria 8 and 9, as unit tests and steps in `smoke/page.spec.ts` that
      work each control._
- [x] **6. The pass.** `npm run check` green, the draw tests on the real card, timings, mutation check of the new tests,
      screenshots at 1280, 375 and 320 looked at, README and AGENTS.md brought up to date.

There is no fuzzer or look test in this project, so those points are marked as not held.

## Who builds it

Part 1 stays on Opus, since it is a judgement of looks. Parts 2 to 5 are specified well enough for Sonnet: I will say when to
switch. Nothing is committed or pushed without being asked for.
