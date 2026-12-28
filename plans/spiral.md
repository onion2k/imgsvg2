# Spiral

State: built 2026-12-28.
Facts hold on `d7516de` with Softness on top, which is not committed. It touches many of the same files, so it is best committed first.

## Context

Every pattern so far has tiles of about one size, set in straight rows. In Escher's whirlpool prints the tiles wind into a centre and
shrink as they go. From the mockups on your photo you chose to spec this first, beginning with squares. Fish and birds can take the
squares' place later, as the same sum turns any repeating pattern into a spiral.

## What the user gets

A new shape, **Spiral**: squares with slightly curved sides that wind into a centre, small there and large at the edges. Three sliders,
in a group of their own:

- **Centre across** and **Centre down**, 0 to 100%, both 50 at first: where it winds into. An eye is a good place.
- **Winding**, 0 to 90°, 30 at first: from rings, at 0, through a spiral that leans one way, to an even weave at 45. Past that it
  mirrors.

Across, tile size, gap, scaling, flow, colour and randomness all work. Across means what it does elsewhere: about as many tiles in all as
Square would have. The detail is only shared out differently.

## Where it stands now

Measured with a throwaway sketch, for a smallest tile a tenth of the average one's side:

| Picture, in tiles    | Tiles, next to Square's | Largest tile | Dot at the centre       |
| -------------------- | ----------------------- | ------------ | ----------------------- |
| 24 by 16             | 397 to 384              | 4.1          | 5% of the short side    |
| 48 by 32             | 1,590 to 1,536          | 3.4          | 5%                      |
| 48 by 32, at the eye | 1,561 to 1,536          | 4.3          | 6%                      |
| 48 by 32, a corner   | 1,693 to 1,536          | 3.4          | 11%, a quarter in sight |
| 200 by 134           | 26,872 to 26,800        | 3.3          | 5%                      |
| 200 by 300           | 60,320 to 60,000        | 3.3          | 5%                      |
| 12 by 300            | 3,779 to 3,600          | 8.8          | 29%                     |

- **Laying it out** took 3 to 10 ms, unhurried code and all. Drawing has not been timed.
- **What is over Square's count** is the tiles that lie across the edge.
- **Seen:** at a fifth the dot is 13% of the short side and spoils the picture; at a tenth it hardly shows. A gap as wide everywhere
  turns the centre into dark mesh; one that grows with the tile keeps it clear.

## Acceptance criteria

1. With no gap, the tiles and the dot cover the picture once: no spot bare, and none under two tiles beyond the curve's rounding.
2. Every tile is the same shape, turned and scaled. Its sides follow the true curve to a twentieth of a pixel.
3. The tiles that show come to within 5% of Square's from 48 across up, for pictures up to 2 to 1 with the centre in the middle.
4. No tile is smaller than a tenth of the average. Inside that is one round dot, in the colour of what it covers.
5. The gap is as many pixels as is set on an average tile, and grows and shrinks with the others.
6. The centre goes where it is set, edges and corners included, and nothing is bare there.
7. Moving Winding or the centre leaves the number of tiles about the same.
8. The preview matches the file in both renderers, near the centre as well, and is as bright.
9. Every file there is today stays the same to the byte, and links given out are read as before.
10. The sliders show for Spiral alone, and are kept while another shape is chosen, at a desk's width and a phone's.

## Decisions, with what I recommend

- **A shape, not a layout for every shape.** One entry in the picker, `spiral` in a link. Laying any shape this way would need each tried
  and looked at. The sums go in a file of their own that takes a pattern's steps, so that fish can come later without a new sort of shape.
- **The gap grows with the tile.** It breaks the rule that the gap is the same on every edge, which the README and AGENTS.md will say.
- **The centre is set with sliders.** Picking it on the canvas would be nicer, but a drag there already moves the picture. It can be
  a feature of its own.
- **A plain dot at the centre,** as tiles that shrink for ever have to stop somewhere.
- **Winding begins at 30°,** so that it reads as a spiral. I have looked at 20 and 45, and not at 30: it is looked at again in part 4.

## Design

- **`src/core/spiral.ts`, new.** The squares of a plain grid are put through one sum (the complex exponential), which turns every step along
  the grid into a turn and a scaling. So one tile does for all.
  - The grid is wound round so that a whole step (a, b) of it comes back to where it began. Its length is how many go once round, and is
    found by halving so that the average tile has an area of 1. Past a point more tiles round means fewer in all, as the dot
    grows: only the near side of that is looked at. The sketch got this wrong at first.
  - Tiles come in a settled order, from the outside in. Those only wanted for straying come after, as elsewhere.
- **Stamps:** the same tile at about 16 sizes, each a quarter larger than the last, and each placed tile a little scaled from the nearest
  below. The atlas is made as fine as the most-scaled tile needs, so one stamp drawn 33 times its size would make it far too large.
  Each has its own overlap for a gap of 0, so that this stays half a pixel, or less for tiles too small for it.
- **`src/core/tilings.ts`:** `Placed` gains `scale`, how much its stamp is scaled. `size` stays what it is, the side of the picture
  it stands for, which already sets the colour it takes and how far it strays.
- **`src/core/mosaic.ts`:** multiplies the two scales, and sorts by the setting's alone, or every large tile would lie over the
  small ones. "Too small to be worth a line" goes by that alone too.
- **`src/core/shapes.ts`, `settings.ts`:** the shape, and `centrex`, `centrey` and `winding`, left out of other shapes' links.
- **Page:** a fieldset "Spiral" with `data-options="spiral"`. The button shows a small spiral.
- **Reused:** `jitter`, `flowField`, `pathStamp`, `resized`-free drawing in both renderers, and the measuring in `test/path.ts`.

## Edge cases

- **Pictures:** one pixel; 2 across, where some 2 go round and curves are strong; very long, where the largest tile is 9 times the average
  and the detail at the ends is poor, which is the nature of it; part clear, where the dot is clear too.
- **Settings:** each limit; the centre in each corner; winding 0 and 90, which must look alike; `MOST_TILES`, which is a limit on Across
  and which the edge may go a little over, as it does for others.
- **Gap:** the widest; none, at the centre, where half a pixel is much of a tile.
- **Loose tiles:** each strays by its own size. A flow turns them all, and leaves background between. The dot stays put.
- **Scaling and shrink:** neighbours overlap by brightness, not by size. The dot is not scaled, or the centre would open.
- **Small tiles:** at the centre they are a few pixels or less, where part covers add up wrongly.
- **Links:** anything in the three new keys. **Phone:** three more sliders, at 375 and 320 wide.
- **WebGL refused or lost, no picture yet, the page's zoom:** nothing new.

## Performance risk

Middling. As many tiles as Square, and the target is within 3 ms of it at 200 across on the graphics card, Across and the centre moving
included. If finding the number to go round costs too much it is kept until the picture's proportions, Across or the centre change.
The file grows by the 16 stamps, some 5 KB, and by a scale on every tile, some 12 bytes each, or 300 KB at 200 across. Both are
estimates, to be measured.

The other risk is how the preview handles tiles far smaller than the average: it decides how large to draw small ones by the average
tile. If the centre comes out too dark or light, it must go by the smallest that matter, and cost something.

## What was found in building it

- **Speed, on the graphics card:** 3 to 4 ms slower than Square at 200 across (10.7 ms next to 7.0), a little past the 3 aimed for and
  within the 16 of a frame. Coarse mosaics on a sharp screen are 5 to 6 ms slower.
- **The centre did come out dark** in WebGL, by some 17 levels of 255 in the ring about the dot. A scene now says how small its smallest
  tile is, and the preview goes by that. It is now within half a level of the truth.
- **The file** is some 830 KB larger than Square's at 200 across, 2.7 MB to 1.8, not the 300 KB guessed: each tile says its turn as
  well as its scale.
- **A flow turns the dot too,** which cannot be seen.

## Out of scope

Fish, birds and other tiles in the spiral; picking the centre on the canvas; more than one centre; Circle Limit.

## Parts, in order

- [x] **1. The sums.** _Check: criteria 1 to 4, 6 and 7 as unit tests in `test/spiral.test.ts`, seen failing first, on paths read back,
      for windings by tens and centres at the middle, an edge, a corner and off centre._
- [x] **2. The shape in a mosaic.** _Check: criteria 5 and 9; colours, straying, scaling and order on whole mosaics; the tests that ask
      something of every shape, with Spiral's own numbers where its large tiles rightly differ, and no other shape's checks loosened._
- [x] **3. Drawn and picked.** _Check: `smoke/draw.spec.ts` near, at the centre, small, loose and with no gap, with seams and brightness;
      `smoke/page.spec.ts` for the sliders, the link and a reload._
- [x] **4. The pass.** `npm run check` green, drawing tests on the real card, timings against Square, mutation check, screenshots at 1280,
      375 and 320 looked at, winding chosen by eye, README and AGENTS.md brought up to date.

There is no fuzzer or look test in this project, so those points are marked as not held.

## Who builds it

Part 1 and the brightness at the centre, in part 3, are the delicate pieces, and worth keeping on Opus. The rest is specified well enough for
Sonnet, if you want to switch in the model menu. Nothing is committed or pushed without being asked for.
