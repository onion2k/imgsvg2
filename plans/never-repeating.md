# Tilings that never repeat

State: built 2026-12-28.
Facts hold on `e9b92cc`.

## Context

Every pattern so far is a patch repeated along two steps, so the eye soon finds the grid. This adds three tilings that fill
the plane and never repeat. They were left out of the first version because of the maths, which is now worked out.

## What the user gets

Three more shapes in the picker, which work with every setting there is:

| Name      | `shape`   | What it looks like                                                                    |
| --------- | --------- | ------------------------------------------------------------------------------------- |
| Penrose   | `penrose` | Fat and thin diamonds, falling into fivefold stars and suns                           |
| Eightfold | `octagon` | Squares and diamonds, falling into eight-pointed stars (the Ammann–Beenker tiling)    |
| Hat       | `hat`     | One 13-sided tile, found in 2023, that can only fill the plane without ever repeating |

**Shuffle** shows another part of the same endless tiling, as well as other shades.

## Where it stands now

All three were tried in Node, in memory, with a throwaway prototype:

|                                       | Penrose | Eightfold | Hat     | Hexagon, today |
| ------------------------------------- | ------- | --------- | ------- | -------------- |
| Random spots not covered exactly once | 0       | 0         | 0       |                |
| Different tiles, counting each turn   | 10      | 6         | 12      | 1              |
| Tiles in 100 × 100                    | 10,261  | 10,305    | 10,333  | under 10,500   |
| Time to lay out 200 across            | 5.2 ms¹ | 2.1 ms¹   | 2.5 ms² | 2.4 ms²        |

4,000 spots were tried for each. ¹ One cold run, at 200 × 150. ² Median, warm, at 200 × 133; the hexagon's is all of
`layMosaic`.

- The hat's proportion of mirrored tiles came out at 0.146 to 1. Theory says 1 to φ⁴, which is 0.146.
- At the widest gap, a sixth of a tile a side, the hat keeps 28% of its area and no corner crosses out of it.
- The tallest picture, 7 × 7,168 tiles, gives 61,660 to 63,595 tiles, against `MOST_TILES` of 60,000. Hexagons go over as
  well, for the tiles cut by the edge.

## Acceptance criteria

1. Each covers every spot exactly once, for several seeds, in the middle and in all four corners, up to the largest and the
   tallest mosaic there can be.
2. Each is the tiling it says it is: fat to thin diamonds as φ to 1, diamonds to squares as √2 to 1, hats to mirrored hats as
   φ⁴ to 1, each within 3%. No shift of up to 20 tiles lays the tiling on itself.
3. The gap is the same along every edge, and no tile is lost at the widest.
4. The same seed gives the same file, and another seed another part.
5. Every shape there is today gives the same file to the byte (`test/plain.test.ts`, its hashes untouched).
6. Scaling, jitter and flow all work. In a flow every tile lies with its long side along it.
7. The preview matches the file in both renderers, with no background between tiles at no gap.
8. The picker shows each one recognisably, at a desk's width and a phone's.

## Decisions, with what I recommend

- **All three,** since Penrose and Eightfold are the same code with a different number.
- **The average tile has an area of 1, not each one.** Fat and thin diamonds cannot be the same size. Detail still matches
  the other shapes, as the number of tiles does. The hat's tiles are all exactly 1.
- **Shuffle moves to another part.** The other choice is a fixed part, where Shuffle only changes shades.
- **"Hat", not "Einstein",** which is the paper's other word for it and would puzzle people.
- **No options of their own** for now, such as colouring fat and thin tiles apart.

## Design

- **`src/core/multigrid.ts`, new: Penrose and Eightfold.** De Bruijn's method. Take 5 (or 4) sets of evenly spaced parallel
  lines at even angles; each crossing of two lines is one diamond. It needs no growing or trimming: the crossings that
  matter for a rectangle are worked out directly, as `cover` does.
  - Each set is shifted by an amount from the seed. For Penrose the five shifts must add to a whole number, or it is a
    different tiling with the same diamonds.
- **`src/core/hat.ts`, new.** The paper's four clusters, each made of smaller ones. Nine levels are built once (2 ms) and kept:
  a fixed size, some 17,900 tiles wide. For a rectangle, walk down from the top and drop any cluster whose circle misses it.
  - The level is chosen from the size of the rectangle, and the seed says where in it the rectangle lies, always wholly
    inside the cluster.
- **`src/core/shapes.ts`.** One helper, `endless`, makes a `Shape` of either, with `tessellates: true`.
  - One stamp for each way a tile is turned, so the file needs no `rotate`.
  - When `flowing`, a stamp for each kind lying level instead. Otherwise a tile's own turn would hide the flow.
  - When `strays`, tiles that show come first, in the order they come without, and those outside after, as `cover` has it.
- **Reused as they are:** `polygon`, `inset`, `centroid` and `boundsOf` in `outline.ts`; `seeded`, with a stream of its own;
  both renderers, the settings, the link and the picker, which take up a new shape by its id.

## Where the hat comes from

By Smith, Myers, Kaplan and Goodman-Strauss, 2023. My prototype's table of clusters is written from memory of the authors'
published code. In part 3 I check it against the source, read its licence, and credit it in the file and the README as that
asks. If the licence does not allow it, I stop and say so.

## Edge cases

- **Pictures:** one pixel; 2 across; the tallest and the widest, where the hat goes deepest.
- **Settings:** each limit; widest gap; no gap; every scaling; everything loose at once.
- **Seed:** 1, 999,999 and many between. Shifts where three lines all but meet at a point must not lose or double a tile.
- **Swatch:** three tiles by two may be too few to know a Penrose by. It may need more, smaller tiles, by `swatch`.
- **Words, puzzle, Hilbert, paint:** not reached. **WebGL lost or refused:** nothing new, it is the same kind of scene.

## Performance risk

- Low. Layout adds at most a few milliseconds over hexagons. Measured in the pass on the graphics card at 200 across, against
  hexagons on the same run: within 4 ms of them, plain.
- The nine levels are built when the hat is first drawn, not when the page loads. The swatch needs only the smallest.
- The download grows by an estimated 2 to 3 KB.

## Out of scope

Truchet tiles, the spectre (the hat's cousin that needs no mirror image), sevenfold and other multigrids, colouring by kind.

## Parts, in order

- [x] **1. Look sheet.** All three on the photo and the drawing, at 24, 48 and 100 across, plain, with a gap, in a flow and
      loose, with the swatches. _Check: you choose from it, before the rest is built._
- [x] **2. Penrose and Eightfold.** _Check: criteria 1 to 6 for them as unit tests in `test/endless.test.ts`, seen failing
      first. Coverage is judged by `test/path.ts`, which shares nothing with the code._
- [x] **3. The hat,** with its source and licence checked. _Check: the same tests, for the hat._
- [x] **4. Drawn and picked.** _Check: `smoke/draw.spec.ts` and `smoke/page.spec.ts` green for the new shapes, with all three in
      the test for seams, and Shuffle seen to move them._
- [x] **5. The pass.** `npm run check` green, drawing tests on the real card, timings against hexagons, mutation check,
      screenshots at 1280, 375 and 320 looked at, README and AGENTS.md brought up to date.

There is no fuzzer or look test in this project, so those points are marked as not held.

## What came out otherwise

- **The hat has ten levels, not nine,** and they are built once when the page loads, for its button: 1.2 ms. A cluster is solid
  only out to 0.30 of its reach, so nine could have left holes at the ends of the longest picture.
- **The place shown is the middle of the picture,** the same at every size, so the detail can be changed without it jumping.
- **Penrose and Eightfold are slid by the seed as well.** Without it two seeds in a row could show exactly the same part.
- **On the card at 200 across, plain:** Penrose 10.3 ms, Eightfold 9.9, Hat 9.5, hexagons 6.7. With everything loose they are 16
  to 18 ms and hexagons 14.
- **Buttons:** Penrose and Eightfold have 4.5 by 3 tiles, about a star.

## Who builds it

Part 1 stays on Opus, as a judgement of looks. Parts 2 to 4 are specified well enough for Sonnet, if you want to switch. Nothing
is committed or pushed without being asked for.
