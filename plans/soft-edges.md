# Soft edges

State: built 2026-12-28.
Facts hold on `d7516de`.

## Context

Every pattern but Fans is made of straight lines and sharp corners. In "soft" tilings (Domokos and others, 2024) the sides bend so
that they run into one another at the corners, and tiles become scales, pebbles and waves that still fit exactly. You chose this
as a setting for the few shapes it suits, and not a shape of its own.

## What the user gets

One new setting, **Softness**, from 0 to 100%, 0 being as now. It shows for six shapes and is hidden for the rest:

| Shape     | At 100% it looks like                     |
| --------- | ----------------------------------------- |
| Triangle  | Domes and cups in rows; arches at 50%     |
| Square    | Wavy scales                               |
| Pentagon  | Pebbles                                   |
| Bricks    | Rippling courses                          |
| Penrose   | River stones                              |
| Eightfold | Flowing ribbons, and the best of them all |

It works with every other setting. Tiles stay where they are and keep their area, so the picture is as bright and as detailed.

## Where it stands now

Measured with a throwaway prototype on the real patterns, all ten that have straight sides.

- **They still fit.** Of 4,000 places tried in each, at 0, 50 and 100%, every one was in exactly one tile.
- **The gap is what limits it.** Tiles pulled in by half the gap can pinch until they cross themselves. The most softness at which
  every tile stays sound, for a tile of 12 px:

| Gap, px           | 1   | 2   | 3   | 4   | 6 (widest) |
| ----------------- | --- | --- | --- | --- | ---------- |
| Triangle, Square  | 100 | 100 | 100 | 100 | 100        |
| Bricks            | 100 | 100 | 100 | 100 | 100        |
| Eightfold         | 100 | 100 | 100 | 100 | 70         |
| Pentagon          | 100 | 100 | 80  | 70  | 70         |
| Penrose           | 100 | 100 | 100 | 80  | 30         |
| Hexagon, left out | 100 | 100 | 100 | 90  | 70         |
| Cross, left out   | 100 | 100 | 60  | 50  | 30         |
| Flower, left out  | 95  | 55  | 40  | 35  | 25         |
| Hat, left out     | 90  | 60  | 45  | 35  | 0          |

- **Cost:** 0.05 to 0.6 ms a redraw to work the tiles out, and nothing more to draw, as there are as many tiles and stamps. The file
  grows by 1 to 11 KB in all, however many tiles.

## Acceptance criteria

1. At any softness, with no gap, the tiles of each of the six cover the plane exactly once.
2. Each tile keeps its area and its place, to a thousandth.
3. At 100% the sides of a tile meet at a corner either in one smooth line or in a point, with nothing between. At 50% they are half way.
4. The gap is as wide along a bent side as along a straight one, to a twentieth of a pixel, except close to a point.
5. No tile ever crosses itself or vanishes, at any size, gap and softness. Where the gap is too wide for the softness asked for,
   the whole pattern is drawn a little less soft, all tiles alike.
6. The edge of the picture has no notches: tiles that bulge in from outside are laid too.
7. At 0 every file there is today is the same to the byte (`test/plain.test.ts`, hashes untouched), and a link does not mention it.
8. The preview matches the file in both renderers.
9. Softness shows for these six only, and what is set is kept while another shape is chosen, at a desk's width and a phone's.

## Decisions, with what I recommend

- **Six shapes.** Hexagon is left out because it only turns into slanted bricks; Cross, Flower and Hat because they change little and
  give out soonest. Adding one later is a single line.
- **Bent sides, not rounded corners.** Rounding would suit every shape, but leaves holes of background where tiles meet.
- **Held back quietly at wide gaps,** with no message: it is only Penrose, Pentagon and Eightfold, at gaps of a quarter of the tile
  or more. The slider keeps what was asked for.
- **One direction for a whole pattern,** which is why Square leans. It is what lets neighbours agree without knowing of each other,
  and keeps the number of stamps as it is.
- **Called Softness,** `soft` in a link, in a group of its own named Edges.

## Design

- **`src/core/soft.ts`, new.** Every side leaves its corners turned towards one direction shared by the whole pattern, and arrives the
  same way, as one cubic curve. The curve is the same turned half round, so the neighbour's side is the very same line, and what is
  taken from one half is given to the other. The direction is the one furthest from square to any side of the pattern.
  - The gap: each curve is moved in by half of it, trimmed where it first crosses the next, and written as a few cubic pieces, not as
    many short lines. The prototype did it with lines, which would show when zoomed in.
  - Holding back: the most softness at which every tile is sound, found by halving. Done once for a pattern, gap and size, and kept.
- **`src/core/tilings.ts`:** `polygonTile` keeps its corners, so that they can be bent. Bricks need the corners of the rows above and
  below put into their long sides, or the curves would not agree. `cover` takes the softened tile's `box`.
- **`src/core/endless.ts`:** `coverEndless` likewise finds tiles by their softened reach.
- **`src/core/shapes.ts`:** `repeated` and `endless` draw with softened outlines where the shape lists `soft` in its `options`.
- **`src/core/settings.ts`:** `soft`, 0 to 100, default 0. Unlike the other options of a shape it is left out of a link at its default
  even for a shape that has it, or every new Square link would grow for nothing.
- **Page:** a fieldset "Edges" with `data-options="triangle square pentagon bricks penrose octagon"` and a slider, as Thickness is.

## Edge cases

- **Settings:** each limit; widest gap at sizes 2, 12 and 60; no gap, where tiles reach half a pixel over each other; every scaling.
- **Loose tiles:** Position, Turn and Shrink act on the softened tile. In a flow, Penrose and Eightfold lie level before they are bent,
  so their sides no longer match, as they already do not.
- **Points:** at 100% some corners are as sharp as a needle. They must not overshoot where the gap is cut, or spike when drawn.
- **Links:** `soft` in a link for another shape does nothing; nonsense gives 0.
- **Pictures:** one pixel, very tall, part clear: nothing new. **WebGL lost or refused:** nothing new.
- **Zoom:** curves stay smooth at a tile size of 60, zoomed in ten times.
- **Phone:** one more slider for six shapes, at 375 and 320 wide.

## Performance risk

Low. The aim is under 1 ms more than the same shape at 0, at 200 across, and no more than 12 KB on any file. The download grows by an
estimated 1 to 2 KB.

**As built,** in ms at 200 across on the graphics card, straight then soft: Square 8.1 and 8.7, Penrose 11.6 and 12.1, Eightfold 11.5
and 10.8; with everything on and Across moving, 19.6 and 19.9, 23.9 and 24.0, 23.2 and 23.2. The tiles add 1 to 9 KB to a file, and
Square, Pentagon and Bricks a few more tiles along the edge. A side is six curves, as four put the gap out by up to 0.3 px. With no
gap, softness is also held back a little for tiles a few pixels across. Every size and gap was swept once, 15,462 cases, for tiles that
cross themselves: none.

## Out of scope

Rounded corners; softening Blocks, Puzzle or the shapes that are left out; choosing the direction of the lean; buttons that change with
the setting.

## Parts, in order

- [x] **1. The curves.** _Check: criteria 1 to 5 as unit tests in `test/soft.test.ts`, seen failing first, on paths read back by
      `test/path.ts`, for all six at every softness by tens and every gap by pixels._
- [x] **2. The shapes.** _Check: criteria 6 and 7 on whole mosaics, the edges of the picture searched for bare spots; old hashes
      unchanged._
- [x] **3. Drawn and picked.** _Check: `smoke/draw.spec.ts` with softened shapes near, small, loose and with no gap, and the seams test;
      `smoke/page.spec.ts` for the slider, which shapes show it, the link and a reload._
- [x] **4. The pass.** `npm run check` green, drawing tests on the real card, timings against the same shapes at 0, mutation check,
      screenshots at 1280, 375 and 320 looked at, README and AGENTS.md brought up to date.

There is no fuzzer or look test in this project, so those points are marked as not held.

## Who builds it

The curves with a gap, in part 1, are the delicate piece, and worth keeping on Opus. Parts 2 to 4 are specified well enough for Sonnet,
if you want to switch in the model menu. Nothing is committed or pushed without being asked for.
