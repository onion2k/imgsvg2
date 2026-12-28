# Fish and birds in the spiral

State: built 2026-12-28. Facts hold on `53230e7`.

## Context

Spiral winds squares into a centre. It was built so that other tiles could take their place, and the Escher mockups showed fish and birds to be
the best of the creatures. This puts them in, so that a picture can be made of fish that shrink as they swim into its middle.

## What the user gets

Spiral gains a choice, **Tile: Square, Fish or Birds**, above its sliders. Square is what it is now, and stays the first answer.

- **Fish** all swim one way, with an eye, a gill and fins.
- **Birds** are seen from above, wings spread. Half fly one way and half the other, as they only fit together so.
- **Winding** turns which way they go: at 0 they go round the centre, at 90 in and out of it, and between the two they spiral.

Everything else on the page works as it does for the squares.

## Where it stands now

Measured with a throwaway sketch, drawn on your photo:

- **They fit exactly:** of 4,000 spots, none is bare or covered twice, for either.
- **Seen:** fish one way are plainer than fish half each way, and need one tile, not two. Birds one way look like leaves.
- **Tiles against Square's:** at most 4.9% over from 48 across up, in all 32 tries (four sizes, four windings); up to 11% over at 24 by 16.
- **Gaps:** cut evenly, a tail pinches off at some 2 px on a 12 px tile for fish, and 1.4 px for birds, and the gap may be set to 6. Cutting in only
  so far, and past that shrinking the creature whole, looks right at 3 and at 6.
- **File:** an outline of 36 curves writes in some 1.7 KB with its marks, against 0.2 for a square. With one to each size, about 30 KB more in all
  for fish and 60 for birds, whatever the detail. An estimate.
- **Drawing time:** not measured. There are as many tiles as with squares, but finer pictures of them.

## Acceptance criteria

1. With no gap, the creatures and the dot cover the picture once, for every winding and centre the squares are held to, eyes and other marks aside.
2. Every fish is one shape, turned and scaled, and every bird one of two. Sides that meet stay within a twentieth of a pixel of each other.
3. They come to within 5% of Square's count from 48 across up, for pictures up to 2 to 1, and nowhere to over 15% from 24 up.
4. At every gap there is, at every tile size, each creature is one piece whose outline never crosses itself, with its head, tail and wings.
5. Marks are holes that show the background, lie wholly inside the creature, and are the same in the file and both renderers.
6. At winding 0 the length of a creature lies along the ring it is on, and at 90 square to it, to within 10°.
7. In a flow, fish swim along it. Birds do too, half of them backwards.
8. The preview matches the file in both renderers, at the centre as well, and is as bright.
9. Every file there is today, the spiral's included, stays the same to the byte. A link to a spiral with no tile named has squares.
10. The choice shows for Spiral alone and is kept while another shape is chosen, at a desk's width and a phone's.

## Decisions, with what I recommend

- **Inside Spiral, not shapes of their own.** Flat fish and birds would be good too, and could come next from the same outlines. It is not
  asked for here.
- **Fish one way, birds half each way,** from the sheets.
- **Past what a tail can take, a wider gap shrinks the whole creature.** The gap is then a little uneven. The other way is to lose tails.
- **Marks are cut out, not drawn on.** A tile has one colour in the file and in both renderers, so an eye shows the background: black on black,
  white on white, and clear where the background is. Eyes in a second colour would cost a second lot of tiles.
- **Birds are not shaded by which way they fly,** as an early sheet did. Colours stay true to the picture, and Variance does it by chance.

## Design

- **`src/core/creatures.ts`, new:** the two outlines as short lists of points, their marks, and the steps that repeat each. The points come from the
  solver I used for the mockups, thinned to 36, and are plain numbers in the file with a note of how they were found. They are my own drawings.
  - A smooth curve is drawn through the points, the same from either side, so that neighbours still meet.
  - `cut(inward)` moves the outline in, or out for the overlap, drops what comes nearer than that, and past the creature's limit shrinks it. The
    ideas are `soft.ts`'s; its code is for polygons, and is reused only where it fits as it is.
- **`src/core/spiral.ts`:** a `Motif` of steps, kinds of tile and an outline for each, of which the square is one.
  - `wind` finds the nearest whole step of the motif's own pattern, in place of rounding to whole squares. The squares must come out as they do now.
  - `woundSquare` becomes one case of putting any curved outline through the sum. `coverWound` goes over the motif's cells, with one or two tiles in each.
  - The dot grows to what the tile reaches inwards: 7% of the short side at 24 across and 5 to 6% above, against 5.
- **`src/core/shapes.ts`:** stamps by size, as now, times the kinds of tile. `src/core/outline.ts`: an outline may have holes, written the other way round.
- **`src/core/settings.ts`:** `motif`, of `square`, `fish` and `birds`, left out of a link at `square`. **Page:** a `data-choice` in the fieldset Spiral.
- **Reused:** `finest`, `fixed` and `scale`, scattering and flow, and both renderers, which draw whatever path a stamp holds.

## Edge cases

- **Few go round:** a picture 2 tiles across, where a creature is bent round the centre and could cross itself. Fewest to a round goes up for them
  if need be, and the count with it.
- **The centre:** in each corner and on each edge; the ring about the dot, where eyes are under a pixel.
- **Gap:** none, where outlines reach over and notches could cross; each step to the widest; the smallest tile size.
- **Size bands:** neighbours from two bands must still meet, so no band gets a coarser outline.
- **Loose tiles, scaling, shrink:** a neighbour may show through an eye. That is right, and stays.
- **Pictures:** one pixel, very long, part clear. **Background:** none, and one the colour of the picture, where marks do not show.
- **Links:** anything as `motif`. **Phone:** a choice of three at 375 and 320 wide.
- **WebGL refused or lost, no picture yet, the page's zoom:** nothing new.

## Performance risk

Middling. The target is a redraw under 16 ms at 200 across on the graphics card, where squares take about 11, and under 16 for 24 and 48 across on a sharp
screen, where they take 6 to 8 and the stamps are large. Two lots of stamps for birds is where it could go over. If it does, small stamps
share a texture less finely, before anything is taken from the drawing. Cut outlines are kept while the gap and winding stay the same.

## Out of scope

Flat fish and birds; lizards; patterns that change from squares to fish; eyes in a colour of their own; your own drawings as tiles.

## Parts, in order

- [x] **1. The creatures, flat.** _Check: criteria 1, 4 and 5 for the flat pattern as unit tests in `test/creatures.test.ts`, seen failing first; every whole gap
      at tile sizes from the least to the most; looked at large._
- [x] **2. Wound.** _Check: criteria 1, 2, 3 and 6 with the tests in `test/spiral.test.ts` run for each motif; the squares' files unchanged._
- [x] **3. In a mosaic, drawn and picked.** _Check: criteria 5, 7, 8, 9 and 10; `smoke/draw.spec.ts` near, very near, small, with no gap, part clear and loose, with
      seams and brightness; `smoke/page.spec.ts` for the choice, the link and a reload._
- [x] **4. The pass.** `npm run check` green, drawing tests on the real card, timings against squares, mutation check, screenshots at 1280, 375 and
      320 looked at, README and AGENTS.md brought up to date.

There is no fuzzer or look test in this project, so those points are marked as not held.

## Who builds it

Parts 1 and 2 are the delicate ones, and worth keeping on Opus. Part 3 is specified well enough for Sonnet, if you want to switch in the model menu.
Nothing is committed or pushed without being asked for.

## What came of it

- **Tiles against Square's:** birds are up to 5.6% over at 48 across in a picture 2 to 1, against the 5% of criterion 3, and are held to 6. Fish keep to 5.
- **File:** some 35 KB more than squares for fish and 80 for birds, against the 30 and 60 reckoned on, at any detail.
- **Drawing time:** at 200 across about 1 ms over squares for fish and 2 for birds, measured with the machine busy. Close up, birds need the largest
  texture there is sooner, and take up to 14 ms.
- **Without a graphics card** they take about half as long again as squares: 85 to 90 ms at 200 across against 58.
- **Gaps:** the fish's lower tail lobe goes at a gap of about a quarter of a pixel on a 12 px tile and up, as it is too thin to be cut, and the tail's tips are shorter.
