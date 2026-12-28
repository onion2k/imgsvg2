# Blocks

State: built 2026-12-28.
Facts hold on `5b459fb`.

## Context

Apart from Penrose and Eightfold, which mix two sizes, every pattern uses tiles of about one size wherever they land. Blocks
lets the picture choose: small squares where there is detail, large ones where there is none. On the look sheets it showed
clearly more of the picture than Square does with the same number of tiles. You chose it, with Soft edges as the feature after.

## What the user gets

One more shape, **Blocks** (`shape=blocks`), with one option of its own:

| Setting               | What it does to Blocks                                                                   |
| --------------------- | ---------------------------------------------------------------------------------------- |
| Block (new)           | Square or Round. `block=square` is the default, and left out of links                    |
| Across                | As many tiles as Square would have at that setting, at most. A plain picture needs fewer |
| Tile size, Gap        | The side of the middle size of square; the gap is as wide between all sizes              |
| Scaling, Shrink, Turn | As for Square, each about its own block                                                  |
| Position              | A share of the block's own size, so large ones move further                              |
| Flow                  | Turns the blocks, as for Square                                                          |
| Shuffle               | New shades and strays. The blocks stay where they are, since the picture decides them    |

Four sizes: sides of 4, 2, 1 and ½ tiles.

## Where it stands now

Measured with a throwaway prototype inside a copy of the real code.

**How far the mosaic is from the picture** (root mean square, out of 255; no gap, no variance):

| Across | Photo: Square | Photo: Blocks | Drawing: Square | Drawing: Blocks |
| ------ | ------------- | ------------- | --------------- | --------------- |
| 24     | 23.0          | 19.6          | 26.3            | 18.7            |
| 48     | 16.7          | 13.6          | 17.7            | 12.2            |
| 100    | 11.6          | 8.3           | 11.7            | 8.1             |

**Other sizes:** down to ¼ makes no real difference to the photo (13.5 at 48) and helps only drawings (10.0), but laying out
takes 33 ms and not 10. Starting from 8 is no better than from 4.

**Time to redraw at 200 across,** on the graphics card, median of each of two runs, with another job on the machine:

|                                         | Square     | Hilbert    | Blocks     | Round      |
| --------------------------------------- | ---------- | ---------- | ---------- | ---------- |
| Plain                                   | 6.8, 10.7  | 17.5, 16.9 | 15.1, 16.8 | 14.4, 16.7 |
| Scaled by brightness                    | 13.5, 11.5 | 26.3, 24.0 | 22.4, 21.2 | 19.7, 21.8 |
| And in a flow along contours, shrinking | 15.8, 14.3 | 25.8, 25.1 | 24.3, 22.5 | 24.6, 22.0 |

## Acceptance criteria

1. Unscaled and unmoved, the blocks cover the picture exactly once: no gap, no overlap, whatever its proportions.
2. Never more tiles than Square has at the same Across. A picture of one flat colour gets only the largest.
3. The detail decides: no block is left whole while one that differed less from its own average was split.
4. On a detailed test picture, the mosaic is nearer to it than Square's with the same number of tiles, by at least a tenth.
5. Each block has the average colour of all of the picture under it, not of its middle.
6. The gap is as wide between blocks of every size. With no gap there is no hairline.
7. Where blocks overlap, small lie over large, so scaling, straying and flow never bury the detail.
8. Shuffle and every setting but Across leave the blocks where the picture put them.
9. Every shape there is today gives the same file to the byte (`test/plain.test.ts`, hashes untouched).
10. The preview matches the file in both renderers, and Block shows only for this shape, at a desk's width and a phone's.

## Decisions, with what I recommend

- **Across keeps meaning "this much detail",** as a number of tiles in all, so that changing shape stays comparable and
  `MOST_TILES` holds. The other reading, a count of the largest, would make the number of tiles depend on the picture.
- **Four sizes, fixed.** A slider for the largest is easy to add later, and the figures say it would change little.
- **Round is an option,** not a shape of its own. It gets its own key and not Hilbert's `corners`, whose default is round.
- **Small over large when they overlap,** where every other shape puts the largest on top.
- **Differences of about one shade do not split a block,** or the noise in a photo would scatter small squares over a plain sky.

## Design

- **`src/core/blocks.ts`, new.** The picture is read once at the smallest size through the `Sampler`, then added up four squares
  at a time, which gives how far every square of every size is from its own average. A square's total error is never less than
  that of a quarter inside it, so the squares to split are simply those with the most: one sort and no search. How opaque it is
  counts as a fourth colour, so that the edge of a cut-out is split.
- **`src/core/shapes.ts`:** `blocks`, with four stamps, one to a size, so the gap stays even. `Space` gains `look`, the picture's
  colour at a place given in tiles; only this shape uses it. `ShapeOptions` gains `block`. With `strays`, a ring of the largest
  blocks is laid outside the edges, to stray in.
- **`src/core/tilings.ts`:** `Placed` gains an optional `size`, in tiles, 1 where it is left out.
- **`src/core/mosaic.ts`:** hands over `look`, samples and moves each tile by its `size`, and draws in order of size, largest first,
  for a shape whose tiles have sizes.
- **`src/core/settings.ts`, `index.html`, `controls.ts`:** the `block` choice, as `corners` is done, in a fieldset
  `data-options="blocks"`.
- **The button** has no picture, so it is given a small made-up one: a curved edge with small blocks along it.

## Edge cases

- **Pictures:** one pixel; 2 across, narrower than one large block; very tall; part clear; all clear; flat; noise all over.
- **Settings:** each limit; widest gap, where a gap of half the tile's size is as wide as the smallest block, so those must keep
  some ink; no gap; every scaling; 100% Position at the edges, which must be no barer than the middle.
- **Links:** an unknown `block` falls back to square; old links are as they were.
- **No picture yet:** it is laid on the soft grey one, which has little detail, so there are few blocks. To be looked at.
- **Zoom:** the largest stamps are four tiles wide, so the atlas is checked at a tile size of 60, zoomed in.
- **Drawn in the worker already,** so nothing new blocks the page. **WebGL lost or refused:** nothing new.

## Performance risk

- Plain is on the edge of the 16 ms budget at 200 across; with scaling and a flow it is over, as Hilbert is. The aim is to stay
  below Hilbert in each row above, measured on the same run, and to bring plain under 16 ms. Reading the picture at the smallest
  size is most of the cost, and depends only on the picture and Across, so it can be kept between redraws if it is needed.
- Moving any other setting then costs no more than for Square. The download grows by an estimated 1 KB.

**As built,** in ms, two runs: plain 7.8 and 8.7, scaled 13.5 and 14.0, with a flow and shrinking 14.1 and 16.3, all well below
Hilbert and level with Square, since the blocks are kept between redraws. While Across moves they are found again: plain 17.4 and
17.3 against Hilbert's 18.7 and 17.7, but with everything on 27.9 and 27.4 against 25.7 and 25.4, which misses the aim by 2 ms.

## Tests that must change

`test/mosaic.test.ts` and `test/jitter.test.ts` ask every shape for hundreds of tiles on nearly flat pictures, and measure how near
a colour's edge a tile may lie in whole tiles. Blocks rightly gives few tiles there and larger ones, so it is asked for its own
numbers. The checks on every other shape stay as they are.

## Out of scope

Triangles, hexagons or Truchet lines in several sizes; blocks that are not square; a slider for the sizes.

**Next feature: Soft edges,** specced on its own once this has landed. On the sheet it hardly showed at normal sizes, and only Square
and Penrose looked better for it, so that spec begins by choosing between a setting for a few shapes and one new shape.

## Parts, in order

- [x] **1. The blocks.** _Check: criteria 1 to 3 and 8 as unit tests in `test/blocks.test.ts`, seen failing first, on pictures whose
      answer is known: flat, one dot, a half and half, noise._
- [x] **2. The shape.** _Check: criteria 4 to 7 on the scene and on paths read back by `test/path.ts`; old hashes unchanged._
- [x] **3. Drawn and picked.** _Check: `smoke/draw.spec.ts` with Blocks in the brightness test, round and square, near and loose;
      `smoke/page.spec.ts` for the option, a reload, a new picture giving new blocks, and the count shown._
- [x] **4. The pass.** `npm run check` green, drawing tests on the real card, timings against Hilbert, mutation check, screenshots at
      1280, 375 and 320 looked at, README and AGENTS.md brought up to date.

There is no fuzzer or look test in this project, so those points are marked as not held.

## Who builds it

The look is settled, so every part is specified well enough for Sonnet, if you want to switch in the model menu. Nothing is
committed or pushed without being asked for.
