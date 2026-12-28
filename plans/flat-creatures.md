# Creatures laid flat

State: built 2026-12-28. Facts hold on `dc3f152`.

## Context

The seven creatures can only be had wound into a spiral. You asked whether they come flat as well. They do not, though each is already an exact flat
tessellation that the spiral then bends, so a flat shape is mostly a matter of laying them out and giving them a button.

## What the user gets

A new shape, **Creatures**, last in the list after Spiral. It has one setting of its own, **Creature**: Fish, Birds, Turtles, Manta rays, Lizards,
Beetles, Cats. Fish come first.

- Every tile is the same size, as in any other flat shape, so the picture is as clear at its edges as in its middle.
- Fish swim to the right. The rest stand upright. Half of all but the fish and beetles are upside down, as that is how they fit.
- Eyes and other marks are holes, as in the spiral. Gap, scaling, flow, loose tiles, colour and background work as they do for any shape.

## Where it stands now

Measured with a prototype in a scratch copy, which drew the sheet you were sent:

- **They fit** flat, by the test that is there already.
- **Tiles over Square's,** at 24, 48 and 200 across: 9 to 16%, 6 to 8%, and 1 to 1.5%. That is only tiles cut by the edge. Hat is 16% and 6% at the first two.
- **File over Square's 26 KB,** at 24 across: 8 to 13 KB more. In the spiral it is 48 to 137 more. Flat needs one outline or two, not some thirty.
- **Drawing at 200 across,** on the graphics card, lower quartile: 9.5 to 12 ms, against 7.5 for Square and 12 for Hat. With no gap 12 to 15, against 10
  and 15. Fish were not timed. With every kind of looseness on, 17 to 19, against 17 for Square, so that is over 16 ms already.

## Acceptance criteria

1. With no gap, each creature covers the picture once, marks aside, out to every edge and corner.
2. With a gap, neighbours never touch, and each is the same outline the spiral's tests hold.
3. Fish head right and the rest head up, to within 1°. Of those that go two ways, the other half head exactly the opposite way.
4. They come to within 9% of Square's count at 48 across, and 17% at 24.
5. In a flow, each creature's length lies along it.
6. The preview matches the file in both renderers, and is as bright at 200 across.
7. The menu shows for Creatures alone, is kept through a reload and in the link, and keeps its answer while another shape is chosen.
8. Every file and link there is today stays the same to the byte. An unknown creature in a link gives fish.
9. The button can be told from its neighbours, and the page fits at 1280, 375 and 320 wide.

## Decisions, with what I recommend

- **A shape of its own, not a "flat" switch in Spiral.** It is found where people look for shapes, and three of Spiral's four settings would do nothing flat.
- **A setting of its own, `creature`, not Spiral's `motif`.** Spiral's first answer is Square, which here would only be the Square shape again. The cost is
  that choosing cats in one does not choose them in the other.
- **No setting for which way they all face.** Tilting the whole pattern works, and costs up to 19% more tiles at 24 across, but no other shape has it. It can
  come later without changing a link.
- **Fish on the button,** at one and a half times the usual number: fewer are cut off, and at twice the number the eyes are lost.

## Design

- **`src/core/shapes.ts`:** a `creatures` shape, `tessellates: true`, `options: ['creature']`. For the chosen one it takes `motifOf(name)`, turns its steps,
  places and outlines to stand upright, and hands them to `cover` in `tilings.ts`, which finds the tiles that show. Boxes come from the outline with no gap.
  In a flow the stamps are left level, as the spiral's are, for the flow to turn. `ShapeOptions` gains `creature`; the turned motif is kept with `once`.
- **`src/core/creatures.ts`:** `turned(outline, degrees)`, holes and all, beside `changed`. `CREATURES`, which is `MOTIFS` without the square, and its type.
- **`src/core/drawings.ts`:** no change. The ways they face are 0° for fish and a quarter turn back for the rest, one line in `shapes.ts`.
- **`src/core/settings.ts`:** `creature`, `fish` by default. Being a shape's option it is left out of other shapes' links by itself.
- **`index.html`, `src/page/controls.ts`:** a fieldset with `data-options="creatures"` and `data-menu="creature"`, and its list in `LISTS`.
- **`smoke/draw.spec.ts`:** the seam test looks for background between tiles, and the marks are background, so for this shape it must look past them.
- **Nothing else:** `mosaic.ts` and both renderers take stamps with holes already.

## Edge cases

- **Gap:** none, where only shades and marks tell neighbours apart; the widest, where the whole creature shrinks past its limit.
- **The edges:** creatures reach well past their centres, the lizard most. Tiles that only show by a foot must be there; loose ones need more outside.
- **Pictures:** one pixel, very long either way up, part clear. Two across, where each is mostly cut off.
- **Flow:** they no longer fit, and leave dark lanes or overlap, as Hat does. The sheet shows it for fish.
- **Scaling:** small ones lose their eyes to less than a pixel. At 200 across all do, and the picture is a little darker for the holes.
- **Background the colour of the picture, or none:** marks vanish, or are clear. As in the spiral.
- **WebGL refused or lost, no picture yet, zoom, words, puzzle, Hilbert:** nothing new.

## Performance risk

Low. It is about as dear as Hat, with a stamp or two. The outline is cut once for a gap and kept. Measured again at the end, fish included.

## Out of scope

Facing; other animals; mixing creatures in one picture; mirrored ones; redrawing any; pictures in the menu.

## Parts, in order

- [x] **1. The shape.** _Check: criteria 1 to 5 and 8 in a new `test/flat.test.ts`, seen failing first; the tests that run over every shape, which take it up
      by themselves; its first hashes added to `test/plain.test.ts`, with no other hash changed._
- [x] **2. The setting, the menu and the button.** _Check: criteria 7 and 9; a step in `smoke/page.spec.ts`, whose count of shapes becomes 23._
- [x] **3. Both renderers.** _Check: criterion 6 in `smoke/draw.spec.ts` for all seven: near, small, with no gap, wide, part clear and loose._
- [x] **4. The pass.** `npm run check` green, drawing tests on the real card, timings against Square and Hat, deliberate bugs, screenshots at 1280, 375 and
      320 looked at, README and AGENTS.md brought up to date.

There is no fuzzer or look test in this project, so those points are marked as not held.

## Who builds it

All of it is specified well enough for Sonnet, if you want to switch in the model menu. Nothing is committed or pushed without being asked for.

## What came of it

- **Drawing at 200 across,** lower quartile, with the machine busy: 10 to 12.5 ms, fish 11.6, against 7.5 for Square and 12.4 for Hat. With no gap 12.6 to 15,
  against 9 and 16. With every kind of looseness on, 18 to 21, against 17 and 21.5.
- **The test of colours was put right.** It judged squares of 4 by 4 pixels of one colour, out to their edges, where a mark beside one tells. It now judges the
  four pixels in the middle. The faults it is there to catch still read 5, and nearly every other case reads 0, where some read up to 0.94.
- **Beetles and mantas** have marks half a pixel wide at the usual size. The browser draws those too faint and WebGL a little too strong. Against the file drawn
  eight times as large, WebGL is the nearer over the whole picture. They are named among the cases it is known to draw further from the file.
- **Small cases** are 50 across and not 100, which took the browser up to a minute each with no card.
- **Two tests were sharpened,** as one deliberate bug got past them and one was caught by a hash alone: the gap in a flow, and tiles that reach in once scaled up.
