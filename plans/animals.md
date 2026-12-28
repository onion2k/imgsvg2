# Five more animals in the spiral

State: built 2026-12-28. Facts hold on `4cf408f`.

## Context

Spiral winds squares, fish or birds. Twelve more animals were mocked up on your photo, and you picked the five that came out best: turtle, manta ray,
lizard, beetle and cat. The code was written for more to be added, so this is mostly drawings, with three small changes to make room for them.

## What the user gets

**Tile**, in Spiral, becomes a menu of eight: Square, Fish, Birds, Turtles, Manta rays, Lizards, Beetles, Cats. Square stays the first answer.

- **Beetles** all go one way, as fish do. **The other four** go half one way and half the other, as birds do, so half the cats are upside down.
- Their marks are holes: eyes for all, and a shell, gills, a line down the back, wing cases, or a face and legs.
- Winding, gap, flow, scaling and the rest work as they do for fish and birds.

## Where it stands now

Measured by putting all five through the app's own code in a scratch copy, for 36 points to an outline and for 72:

- **They fit exactly:** laid flat, no side is more than 0.00014 of a tile from its neighbour's, and wound they cover the picture once in every test there is.
- **Gaps:** all five keep every leg, flipper and tail to a cut of 0.065 of a tile, a gap of 1.7 px on a 13 px one, where the fish has lost part of its tail
  by a quarter of a pixel. From the pictures, eyes near the edge are reached first, at about 0.04, so they move inwards.
- **72 points look better than 36:** the beetle's legs, the lizard's feet and the cat's tail are plainly crisper. It adds 1 KB to the download, zipped.
- **File over Square's,** at 24 across: beetle 48 KB, cat 73, manta 98, lizard 105, turtle 126. Birds are 83.
- **Tiles over Square's,** at 48 across and up: turtle and cat 6.8% at the most, the rest 5.9%. Birds are 5.6%.
- **Drawing** at 200 across with a graphics card: 11 to 13 ms at the lower quartile, against 10 for squares and 12 for birds. The machine was busy.
- **One thing is slow:** with no gap, the first draw at a new tile size cuts some 30 outlines. That is 50 to 60 ms for fish and birds today, and 160 to 195 for these.

## Acceptance criteria

1. With no gap, each animal and the dot cover the picture once, for every winding and centre fish and birds are held to, marks aside.
2. Sides that meet stay within a twentieth of a pixel of each other, away from the dot.
3. At every gap there is, at every tile size, each is one piece that does not cross itself, with its head, tail and every leg, flipper or wing.
4. Marks lie wholly inside at every gap, clear of the edge and of each other.
5. They come to within 7% of Square's count from 48 across up, and nowhere to over 15% from 24.
6. At winding 0 a creature lies along its ring, and at 90 heads into the centre, to within 10°. In a flow they go along it.
7. The preview matches the file in both renderers, at the centre too, and is as bright.
8. The first draw at a new tile size with no gap lays out in under 60 ms for all seven creatures.
9. Every file there is today stays the same to the byte, those of fish and birds included, and links to them still work.
10. The menu shows for Spiral alone, keeps its answer while another shape is chosen, and fits at 1280, 375 and 320 wide.

## Decisions, with what I recommend

- **A menu, not buttons.** Eight buttons will not fit in one row, least of all on a phone. It costs one more click to change.
- **72 points for the new five; fish and birds keep their 36.** Redrawing those two would change files already made.
- **Half the cats upside down.** The only fit in which all cats sat one way lost the cat's shape: its feet and tail ran together.
- **A wide gap shrinks the whole animal** past its limit, as now. Limits of 0.055 or so, set for each from the test.
- **Names in the plural,** as Birds is, with ids `turtles`, `mantas`, `lizards`, `beetles` and `cats`.

## Design

- **`src/core/creatures.ts`:**
  - Five more `Creature` records, beside `FISH` and `BIRD`: points, corners, steps, `turned` for four of them, limit, eyes and strokes. `creature()` builds
    each as it is. They come from the solver used for the mockups, are plain numbers, and are my own drawings.
  - `MOTIFS` and `ALL` gain them. Settings, links and the layout read those, so none of them changes.
  - `clear` is made quicker, as it looks at every side for every point. A coarse grid of the sides, built once for a cut, gives it only those near enough
    to matter. The answer is the same, so no file changes.
  - If the drawings make the file hard to read, they move to `src/core/drawings.ts` as data, and the code stays.
- **`index.html`:** `data-choice="motif"` becomes `data-menu="motif"`. `controls.ts` fills either from `LISTS`, and needs no change.
- **Nothing else:** `spiral.ts`, `shapes.ts`, `settings.ts` and both renderers take any motif already.

## Edge cases

- **Gap:** none, each step to the widest, and the smallest tile size. The lizard's legs come apart past 0.075, so its limit stays well under.
- **The centre:** tiles touching the dot have no neighbour inwards, as it takes their place. The test of shared sides must leave those out.
- **Few go round:** 2 and 4 across, where long animals bend round the centre: the manta's wings and the lizard's length.
- **Close up on a sharp screen:** two lots of stamps can need the largest texture there is. Alone they took 5 to 11 ms at the lower quartile.
- **Links:** a test uses `motif=cats` for a name that means nothing, and needs another. Anything unknown still gives squares.
- **Background the colour of the picture, or none; loose tiles; scaling; pictures one pixel, very long or part clear:** as for fish and birds.
- **WebGL refused or lost, no picture yet, the page's zoom:** nothing new.

## Performance risk

Low for drawing: the five are within about 1 ms of birds. Middling for cutting, which is why `clear` is part of this. If the grid does not bring it under 60 ms,
the new five alone share cuts between sizes that are near alike, which changes no file there is.

## Out of scope

The other seven animals; animals laid flat; eyes in a second colour; redrawing fish or birds; mirrored tiles; pictures in the menu.

## Parts, in order

- [x] **1. Quicker cutting.** _Check: a test that the grid and the plain search give the same answers, seen failing against a grid that looks too near; the time
      before and after; every file unchanged, `test/plain.test.ts` and the fish and bird paths at every gap._
- [x] **2. The five, flat.** _Check: criteria 3 and 4 in `test/creatures.test.ts`, run for each and seen failing first; each looked at large at seven gaps, with marks
      moved until they are right._
- [x] **3. Wound.** _Check: criteria 1, 2, 5, 6 and 8 in `test/spiral.test.ts`, which takes up every motif by itself._
- [x] **4. The menu, and both renderers.** _Check: criteria 7, 9 and 10; the cases in `smoke/draw.spec.ts` for each, near, small, with no gap, wide, part clear and
      loose; `smoke/page.spec.ts` for the menu, the link and a reload._
- [x] **5. The pass.** `npm run check` green, drawing tests on the real card, timings against squares and birds, deliberate bugs, screenshots at 1280, 375 and 320
      looked at, README and AGENTS.md brought up to date.

There is no fuzzer or look test in this project, so those points are marked as not held.

## Who builds it

Part 2 is the one that needs an eye, and is worth keeping on Opus. The rest is specified well enough for Sonnet, if you want to switch in the model menu.
Nothing is committed or pushed without being asked for.

## What came of it

- **The first draw at a new tile size with no gap** lays out in 24 to 30 ms for the new five, against 160 to 195, and in 12 to 14 for fish and birds, against 50
  to 60. The search for places where an outline crosses itself was slow as well, and is now quicker.
- **Limits** are 0.06 to 0.075, not 0.055. Shrinking about its middle, a cat's tail came up against its neighbour at the widest gaps, so a cat shrinks towards its
  tail, by `about`. It then keeps 0.3 of the gap at least. Lizards keep 0.18, as they lie so far into each other, and the rest 0.4.
- **File over Square's,** at 24 across: beetles 48 KB, cats 73, mantas 109, lizards 128, turtles 137. The marks redrawn for the gap cost more than was measured.
- **Download:** the page's own script is 3.4 KB larger, zipped, and the worker's by about as much.
- **Drawing** at 200 across: 12 to 15 ms at the lower quartile, against 11 for squares and 14 for birds, with the machine busy. Lizards at 48 across on a
  sharp screen took 20 where the kind of tile changed at every draw, and 10 to 11 where it did not, as they need the largest texture there is.
- **The drawings** have a file of their own, `src/core/drawings.ts`.
