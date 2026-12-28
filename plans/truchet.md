# Truchet tiles

State: built 2026-12-28. From the look sheet: the lines never touch, so round stays darker.
Facts hold on `6aab9b2`.

## Context

Idea 2 of the ten: each square holds two arcs, and which way it is turned changes how the lines join, so a picture comes out
of a maze of loops. It is the first shape where the lines, and not the tiles, are what is seen, and where the picture can
decide the pattern. Nearly all of it is already here: Hilbert has the arcs, the thickness and the scaling.

## What the user gets

One more shape, **Truchet** (`shape=truchet`), with no new setting:

| Setting               | What it does to Truchet                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------ |
| Corners               | Round: arcs, making loops and winding lines. Square: straight lines, making a slanted maze |
| Thickness             | How thick the lines are, as a share of the most before the two in a square touch           |
| Scaling by brightness | Lines are thick where the picture is light and thin where it is dark                       |
| Flow                  | Picks each square's turn, so the lines run along the picture's edges, a swirl or waves     |
| Shuffle               | Another maze                                                                               |
| Shrink                | Thins lines by chance                                                                      |
| Position, Turn        | Off, as for Hilbert: the lines would come apart                                            |

## Where it stands now

Tried in memory with a throwaway prototype, inside the real code:

- **A flow can steer them.** A square only turns two ways, but by taking turns with its neighbours the lines can run level,
  upright or along either slant. Followed over 120 squares, a line keeps within 20° of what was asked, 11° on average. Left
  to chance it would be 45°.
- **How much of the picture is covered:** at the usual thickness of 60%, round covers 39% and square 60%. At 90% they cover 59%
  and 90%. On black, round will look darker than any shape there is.
- **Time to redraw at 200 across,** on the graphics card, median, with another job on the machine:

|                                         | Hexagon | Hilbert | Truchet |
| --------------------------------------- | ------- | ------- | ------- |
| Plain                                   | 6.7 ms  | 15.9 ms | 9.3 ms  |
| Scaled by brightness                    | 9.1 ms  | 20.8 ms | 15.0 ms |
| And in a flow along contours, shrinking | 13.6 ms | 22.8 ms | 20.2 ms |

## Acceptance criteria

1. Every line goes on into the next square, for both corners, at every thickness and size: no end is loose but at the edge of
   the picture, and no background shows across a line where two squares meet.
2. The two lines in a square never touch, at any thickness, scaling or gap.
3. Without a flow each square's turn is chance, about half each way. The same seed gives the same maze.
4. In a flow, lines keep within 22.5° of it on average over a long run, whichever way it goes. Where a picture is flat, and has
   no contours, the turn is left to chance.
5. Scaling, Shrink and Gap only change thickness; no line comes apart. Position and Turn are off, and the page says why.
6. Every shape there is today, Hilbert above all, gives the same file to the byte (`test/plain.test.ts`, hashes untouched).
7. The preview matches the file in both renderers.
8. The picker shows it recognisably, and Corners and Thickness show for it, at a desk's width and a phone's.

## Decisions, with what I recommend

- **Thickness from the brightness, by the Scaling there is,** rather than on by default. It then works as for every shape.
- **The turn from the picture's edges, by Flow,** rather than from its brightness. Both turns cover the same area, so turning by
  brightness would not make any part lighter or darker, only change the texture.
- **Share Hilbert's Corners and Thickness.** No new keys in a link and one set of controls. The cost: what is set for one carries
  over to the other, as it does for every shared setting.
- **Square cells, cut off at the picture's edge,** as every pattern but the puzzle, words and Hilbert is. Arcs stay true circles.
- **One colour to a square,** so both its lines have it. A colour for each line would double the tiles.
- **From the look sheet:** whether round needs to start thicker than 60% to be bright enough. That would be Truchet's own way of
  reading the same number, not a change to the default, which Hilbert's links rely on.

## Design

- **`src/core/truchet.ts`, new.** The two ways a square can be turned, the outline of its lines, and which way to turn it for a
  direction. Round uses `strandOutline` from `hilbert.ts` twice. Square needs a bar of its own, cut along the square's edge so
  that it meets the next one exactly, since Hilbert's square corner goes through the middle and the two would cross there.
- **Which turn, in a flow:** near a slant, the turn that lies along it. Near level, turn by turn along the row; near upright, turn
  by turn down the column.
- **`src/core/shapes.ts`:** `truchet`, `joined` as Hilbert is, with `resized` for thickness in the same 24 steps. One addition to
  `Layout`: `steered?(which, angle)`, beside `resized`, which answers a flow with another stamp and not with a rotation.
  `cover(TILINGS.square, …)` places the squares.
- **`src/core/outline.ts`:** a stamp holds two outlines, so `toPath` and `boundsOf` are used on each and joined.
- **`src/core/mosaic.ts`:** a joined shape that can be steered takes a flow; each tile asks `steered`, and keeps no `turn`.
- **`src/core/flow.ts`:** a flat part gives 0° today, the same as level. The field has to be able to say it has no direction, while
  every other shape still takes that as 0.
- **Page:** `data-options` may name two shapes, so that one Corners and one Thickness serve both, under the legend "Line".
  `IDLE` in `controls.ts` is split: Position and Turn are idle for both shapes, Flow only for Hilbert. Hints reworded to suit.

## Edge cases

- **Pictures:** one pixel; 2 across; very tall; part clear, where a line stops at the clear part; flat, with no contours.
- **Settings:** thickness 10% and 90%; widest gap; no gap, where pieces overlap by half a pixel; every scaling; to nothing, where
  black parts are left empty as they are for Hilbert, and lines end there.
- **Links:** `scatter` and `twist` in a Truchet link do nothing; Hilbert links with `corners` and `thickness` are as they were.
- **Flow:** exactly level, upright and at 45°; the middle of a swirl.
- **Zoom and small tiles:** thin lines at 200 across must come out as bright as the file. `smoke/draw.spec.ts` measures it.
- **Phone:** a 20th button fills the last row of four. **WebGL lost or refused:** nothing new.

## Performance risk

- Plain is well inside 16 ms. With scaling and a flow at 200 across it was 20 ms, over the budget but under Hilbert. The aim is
  to stay below Hilbert in each row above, measured on the same run. It is the thickness steps and the sorting by size that cost.
- At most 48 stamps, against Hilbert's 105. The download grows by an estimated 1 KB.

## Out of scope

Triangles, as Truchet first drew them; corner-to-corner slashes; hexagons with three arcs; tiles of several sizes; lines that
taper from square to square; a colour along the whole of one loop.

## Parts, in order

- [x] **1. Look sheet.** Round and square on the photo and the drawing, at 24, 48 and 100 across, plain, by brightness, in each
      flow, at thickness 30, 60 and 90, with the button. _Check: you choose from it, before the rest is built._
- [x] **2. The shape.** _Check: criteria 1 to 3 as unit tests in `test/truchet.test.ts`, seen failing first, on paths read back by
      `test/path.ts`. Joins are checked by following every line across the picture._
- [x] **3. Steered by a flow.** _Check: criterion 4, by following lines in a field of each direction; old hashes unchanged._
- [x] **4. Drawn and picked.** _Check: `smoke/draw.spec.ts` with Truchet in the brightness test, and `smoke/page.spec.ts` for the
      shared controls, the settings that are off, and a reload._
- [x] **5. The pass.** `npm run check` green, drawing tests on the real card, timings against Hilbert, mutation check, screenshots
      at 1280, 375 and 320 looked at, README and AGENTS.md brought up to date.

There is no fuzzer or look test in this project, so those points are marked as not held.

## Who builds it

Part 1 stays on Opus, as a judgement of looks. Parts 2 to 4 are specified well enough for Sonnet, if you want to switch. Nothing
is committed or pushed without being asked for.
