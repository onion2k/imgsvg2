# Calmer transitions: tiles that stay in place and change

State: agreed 2026-12-29, built the same day. Facts hold on `69f7912`.

## Context

Every movement there is now puts a lot on screen at once: tiles travel or turn over, with gaps opening between them. You asked for calmer ways to go from one picture to the next. From a sample video you chose all five shown, as shown. In each, tiles stay in their places and only change colour or size.

You then chose that framings change in the calm way too, when a picture's movement is a calm one, and that a new video starts with **Fade**.

## What the user gets

The Movement menu has two parts: **Tiles stay** (new) and **Tiles move** (Sweep, Swirl, Scatter, Flip).

| Movement     | What it does                                                                                     | Direction                          | Spread at first          |
| ------------ | ------------------------------------------------------------------------------------------------ | ---------------------------------- | ------------------------ |
| **Fade**     | All tiles change colour together                                                                 | none                               | none: always all at once |
| **Wash**     | The new colours pass across with a wide, soft edge                                               | the eight sides, outwards, inwards | 45%                      |
| **Speckle**  | A few tiles change at a time, anywhere                                                           | none                               | 22%                      |
| **Shrink**   | Tiles shrink away and grow back in the new colours, passing across; the background shows between | as Wash, and all over              | 30%                      |
| **By light** | Tiles change in order of brightness                                                              | dark first, bright first           | 40%                      |

- **Duration** works for all five. **Curve** and **Spin** are greyed out, as tiles go nowhere, and **Spread** is too for Fade. One hint says why, in place of the one Flip has.
- **Build In and out:** the picture comes up from the background in the same way, and goes back to it. Fade fades it up, Shrink grows it.
- **Framings** change by the picture's own movement when that is a calm one. With the four older movements they turn over, exactly as now.
- **A new video starts with Fade.** This changes what Play does for someone who sets nothing, with one picture or several.

## Decisions

- **Tiles are paired by place.** Both pictures are laid on one layout, so nearly every tile has one from the next picture in the same spot. It changes colour, size and, where it differs, turn, the short way round.
- **Tiles with no partner crossfade.** The new one comes in over the old, which then goes, so the background never flashes through. This covers Blocks, a Truchet steered by Contours, and tiles that one picture leaves out for being clear.
- **By light goes by the colours on show,** stretched from the darkest to the brightest of the picture being left, so a pale or dark picture still changes in order. A flat one changes all at once.
- **By light on a picture that moves** follows its colours as they pass. It is worked out afresh from the moment alone, so the preview and the video cannot differ.
- **A slant.** Wash and Shrink use the slightly slanted front that Sweep and Flip have, where the sample's was upright. I'll show you this.
- **Framings take 1.3 s to turn over, and 2 s for a calm change.** That is a guess, to be judged on a video.
- **One picture with Build at None and Framings** has no Movement control today, as nothing used it. Now the framings do, so the control is there, and Way to lists the first picture.
- **Recolour, While still, links and SVG files** are not touched. None of this is in a link.

## Acceptance criteria

1. Sweep, Swirl, Scatter and Flip, chosen by hand, draw what they do now, in crossings, builds and framings.
2. In the five, no tile leaves its place at any moment. Only Shrink takes any to nothing on the way, and only Shrink bares the background between two solid pictures.
3. Each begins on exactly the first picture and ends on exactly the second, and nothing jumps at either end or between frames.
4. Every tile changes within the time there is, for each direction, at 10% and 100% Spread. By light goes in the order it says.
5. A build and its going are the same transition from and to the background, and a loop closes.
6. Every shape works, whether its tiles pair up or not, with scaling, stray tiles, no gap, clear parts, and the spiral's dot.
7. Framings change by the picture's own movement where it is calm, and no tile shows the new one before its turn.
8. The video has what the preview shows, in both renderers.
9. A new video starts with Fade. Anything already chosen is kept as movements are switched, as now.
10. The panel works by keyboard, and fits at 1280, 375 and 320.
11. A frame takes under 16 ms at 200 across with WebGL, with two moving pictures and Ripple. Hilbert and Contours are allowed what they take today.

## Design

- **New `src/core/staying.ts`:** `staying(from, scene, numbers, path, seed)` gives the tiles at any moment, as `flipping` does. It pairs by place once, then reads each tile live and rewrites one it keeps. It uses `orderOf`, `luckAt`, `eased` and `tint` from `movement.ts`. The same file does the build, as a crossing with one side empty.
- **`src/core/movement.ts`:** five more in `MovementId`, `MOVEMENTS`, `WAYS` and `SUITS`; two new ways, `dark` and `bright`; `stays(movement)` to tell the calm ones. `moving` hands them to `staying`, as it hands Flip to `flipping`.
- **`src/core/building.ts`:** hands the calm ones on too.
- **`src/draw/staging.ts`:** a framings `Shot` says the `path` it changes by, and `Sight.next` carries it. `staged` takes the time of a change from it. The page gives it, so `chain.ts` no longer has to guess which picture's path to use.
- **`src/draw/chain.ts`:** the turn between framings goes by that path: `staying` for a calm one, `flipping` as now for the rest.
- **`src/page/rebuild.ts`, `index.html`:** a menu in two parts, the greyed controls and their hint, the first picture in Way to when its framings need it, and Fade to start with.
- Neither renderer changes: they already draw tiles that are partly clear.

## Edge cases

- **Pairs:** two tiles in one place; tiles outside the picture that stray in; places that differ by a rounding; one picture clear all through.
- **Order of drawing:** with Scaling on, tiles are stacked by size, and the two pictures stack differently.
- **By light:** all one colour; black to white; a picture going by under it; the way home, which goes by the last picture's light.
- **Shrink:** the dot, which must leave nothing bare; joined lines, which get shorter in place for a moment.
- **Changes while it plays or films:** from a calm movement to a moving one halfway across; a shape changed to Blocks; the context lost.
- **With the rest:** Ripple and Breathe, which also change sizes; Pause at nothing; Once; Background at None, which is black in a video.

## Risks

- **Overlaps.** Where tiles overlap and change size, a fixed drawing order could make one pop over another. They are sorted at each moment if that shows, with `sortedBy`, and timed.
- **Fade can look grey** halfway between two opposite colours. That is how the sample looked, and it is kept.
- **Tests that count on Sweep** being first are changed to choose it, not loosened.

## Out of scope

A tile that only dips in size; a choice for how framings change apart from Movement; new idle motions; skipping the work of matching tiles, which a calm transition at 100% Recolour does not need.

## Parts, in order

- [x] **1. The five between two pictures,** in `staying.ts` and `movement.ts`. _Check: criteria 1 to 4 and 6 in a new `test/staying.test.ts`, over every shape, seen failing first._
- [x] **2. Builds and framings,** in `building.ts`, `staging.ts` and `chain.ts`. _Check: criteria 5 and 7, in `test/building.test.ts`, `test/staging.test.ts` and `test/looking-chain.test.ts`; `smoke/draw.spec.ts` for both renderers; frame times; a video sent to you, for the slant and the 2 seconds._
- [x] **3. The panel, and Fade to start with.** _Check: criteria 8 to 10 in `smoke/rebuild.spec.ts`, by keyboard and on a phone; a saved video against the preview._
- [x] **4. The pass.** `npm run check` green; drawing tests on the real card; times against `69f7912`; files byte-identical to it; deliberate bugs; screenshots at 1280, 375 and 320; a saved video of each of the five watched; README and AGENTS.md brought up to date.

The tests that go over every movement take the five up by themselves: `test/movement.test.ts`, `test/idle.test.ts`, `test/building.test.ts` and `test/looking-chain.test.ts`. Those that expect tiles to travel are told which do not.

There is no fuzzer or look test in this project, so those points are marked as not held. No real phone will have been tried.

## What came out otherwise

- **Lines that thicken** go through the thicknesses between the two, which the plan did not say. As two outlines crossing over, Hilbert took half as long again to draw. For this a chain now has every thickness among its stamps from the start.
- **Speed at 200 across,** with two moving pictures and Ripple, run by turns with Scatter: a calm crossing takes some 1 ms a frame more where tiles are stacked by size, and 95 frames in 100 are under 16 to 18 ms, as Scatter's are. With Hilbert they are under 19 to 20, against 16 to 18, so criterion 11 is not quite met there. Nothing held the page's own thread for 50 ms.
- **The first picture's framings** go by its own movement. They went by the way home, that of the last picture.
- **In Blocks, by light,** the gaps between small new squares show the large old one under them until it goes, as fine pale lines for a moment.
- **Found by the tests on the way:** holding a moment on the page left out how framings change, so it would have shown another picture than the video.
- **Deliberate bugs:** 40 were tried. Nine were missed at first. Eight have tests now, and the ninth changes nothing that is seen.

## Who builds it

Part 1 is specified well enough for Sonnet, if you want to switch in the model menu. Parts 2 and 3 need an eye. They share files, so they are built one after another.
Nothing is committed or pushed without being asked for.
