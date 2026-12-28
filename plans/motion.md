# Motion: six controls for how the tiles move, and Flip

State: agreed 2026-12-28, built the same day. Facts hold on `8c20d5b`.

## Context

Rebuild moves the tiles of one picture into another. All that can be chosen is Sweep, Swirl or Scatter; how long it takes, which way it goes and how the tiles
fly are fixed in the code. You want more control of that. This opens up six of those fixed things. It also adds a subtler movement, which you asked for: tiles stay
in place and turn over, like cards, to show the second picture on their backs.

## What the user gets

In Rebuild, under Play and Save video, a part headed **Motion**. Movement moves into it, first, and Recolour stays where it is.

| Control       | Kind   | Range                                                                                                                                                                                                                                               | Starts at                                                             |
| ------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| **Movement**  | menu   | Sweep, Swirl, Scatter, and new: **Flip**                                                                                                                                                                                                            | Sweep                                                                 |
| **Direction** | menu   | Sweep: from the left, right, top, bottom, or any of the four corners. Swirl: outwards or inwards, each clockwise or anticlockwise. Flip: Sweep's eight, outwards, inwards, or all over by chance. Scatter has none, so it is greyed out with a hint | From the left; outwards, the way it turns now; Flip from the left     |
| **Duration**  | slider | 1 to 10 s, by tenths                                                                                                                                                                                                                                | 3.6 s                                                                 |
| **Pause**     | slider | 0 to 5 s, by tenths                                                                                                                                                                                                                                 | 1.2 s                                                                 |
| **Spread**    | slider | 10 to 100%: how much of the crossing each tile is in the air. Low is a quick wave, 100% is all at once                                                                                                                                              | Sweep 32, Swirl 43, Scatter 50, Flip 25                               |
| **Curve**     | slider | 0 to 100%: how far a path bows, as part of its length. In Swirl all bow one way; in the others each to its own side                                                                                                                                 | Sweep 8, Swirl 45, Scatter 13. Greyed out for Flip, which has no path |
| **Spin**      | slider | 0 to 3 whole turns. In Flip, how many more times a tile turns over before it settles                                                                                                                                                                | 0                                                                     |

- **Flip:** a tile narrows to its edge in the first picture's colour and opens again in the second's. It tips the way the wave goes: from the left it turns like
  a page, from the top like a shutter. It neither moves nor grows, so the picture holds together throughout. The background shows through the narrowed tiles.
- **Choosing a movement sets Direction, Spread and Curve to its own,** so Swirl still looks like a swirl. Duration, Pause and Spin stay as they are.
- **While playing,** every control acts at once and the tiles go on from where they are. While still, nothing starts by itself; the next Play uses them.
- **The way back** is the way there run backwards, as it is now. So a sweep from the left comes back from the right.
- **The video** follows all of them. Its length is twice Duration and Pause together, and a line under the button says it, such as "9.6 seconds".

## Where it stands now

Direction, Spread, Curve and Spin were tried in scratch, on the app's own code, with the parrot and the snowflake. Duration and Pause only change the timing:

- **They look right at their ends.** One flaw was found: Curve did next to nothing in a Sweep, as each tile bowed by half of it at most. It is to be doubled there and
  in Scatter, which is why Sweep starts at 8 for what the code calls 15.
- **A frame costs about the same.** At 48 across in 2D: fish 8.9 ms now, 9.6 with all in the air and spinning three times; Paint 16.9 and 15.2. At 200 across in WebGL: fish
  10.9 and 14.2; Paint 29 and 28, with the machine busy.
- **Flip has not been tried.** A tile can now only be drawn larger or smaller, not narrower, in either renderer. Both can be taught to with a small change:
  two more numbers to each tile in WebGL, and another transform in 2D.
- **A change while playing** makes the paths again, in 1 to 3 ms at 48 across and 12 to 31 at 200.
- **The video** is 14.3 MB for 9.6 s. The longest these allow is 30 s: 900 frames, some 45 MB, and by the present speed about 3 s to make with WebGL and 16 in 2D.

## Acceptance criteria

1. With nothing touched, the movement is as it was: each tile within half a hundredth of its path's length, and the video still 288 frames of 9.6 s.
2. For every movement, direction, Spread, Curve and Spin at both limits: the start is exactly the first picture, the end exactly the rebuilt one, and no tile jumps.
3. Direction: the side or corner named is where tiles leave first; inwards leaves from the edges first; anticlockwise mirrors clockwise.
4. Spread: each tile is in the air for that part of the crossing, and at 100% all leave and land together.
5. Curve: at 0 every path is straight, and at 100% the widest bows by its whole length. Spin: a tile turns that many whole times and lands as it should lie.
6. Duration and Pause hold in Play and in the video, whose frames are those of the preview, at 2 s and at 30 s.
7. A control changed while playing does not stop it or make the picture jump to another moment. One changed while filming calls the video off, as now.
8. Choosing a movement sets Direction, Spread and Curve to its own and shows them.
9. Flip: every tile stays within its own place and outline, showing the first picture's colour, then the second's, and changes only when it is edge on. With
   nothing else set, no tile leaves its place at any moment, for every shape. A moment of it is drawn alike by both renderers.
10. Still pictures, files and links are unchanged to the byte.
11. All of it is worked by keyboard, is named to a screen reader, and fits at 1280, 375 and 320 wide.
12. With nothing touched, a frame costs no more than a tenth over what it does now. With every control at its most it stays under 16 ms at 48 across in either
    renderer and at 200 in WebGL, but for Paint, which is past that already. Dragging a control while playing holds the page for no more than 50 ms.

## Decisions, with what I recommend

- **Spread and Curve start at each movement's own values,** and are reset by choosing one. The other way, one value for all, would make Sweep and Swirl much alike. The cost
  is that switching movement loses what you had set for those two.
- **Sweep still comes first,** and Flip is chosen. Once you have seen it you may prefer Flip to start with, which is one word to change.
- **Tiles are only narrowed,** with no shadow or perspective. That keeps it flat like the rest, and quick. Shading could be added if it looks too plain.
- **Not in the link,** like the rest of Rebuild: a link cannot hold the second picture, so its motion would mean nothing.
- **Six rows more on a phone.** The panel scrolls already. They could be folded away behind a button, but then they would be hard to find.

## Design

- **`src/core/movement.ts`** holds the lot, headless:
  - `Motion`: `{ movement, way, lasts, stands, spread, curve, spin }`. `MOTION_LIMITS` for the sliders, `WAYS` for each movement's directions, and `usual(movement)`.
  - `HOW` becomes, for each movement, only the order in which tiles leave, from 0 to 1. A tile leaves at `(1 - spread) * order`, so it is always there by the end. The
    numbers in `HOW` now are already of that form.
  - `moving(...)` takes a `Motion` in place of a kind. Spin is added to `turns` in `put`, and gives a turn to shapes that have none only while they fly.
  - `momentAt(elapsed, motion)`, `lengthOf(motion)` and `startsOf(motion)` take the place of `LASTS` and `STARTS`.
- **Flip** needs no pairs of tiles: in `moving`, each of the first's tiles closes where it is, and each of the rebuilt one's opens where that is, both timed by their place.
  So Blocks and Spiral, whose tiles differ from one picture to the other, work as well. The end is the same rebuilt picture as for the others, so Recolour,
  Show and the file mean what they do now.
- **`DrawnTile` gains `tip`,** left out where a tile is flat: which way it is narrowed, and how far. `webgl.ts` takes it as two more numbers to each tile and
  `canvas.ts` in its transform. `writeSvg` writes it as a matrix for the drawing tests alone, as no file is ever of a moment.
- **`src/draw/`:** `Look.movement` becomes `Look.motion`. `pair.ts` makes the paths again only when what shapes them changes, not for Duration or Pause.
  `film.ts` is told how many frames there are and which moment each is, in place of its `FRAMES`.
- **`src/page/`:** `rebuild.ts` holds a `Motion` and draws the rows with `numberControl` from `controls.ts`, which gains a step for tenths. When Duration or Pause changes
  in play, the time that has passed is scaled within the pause or crossing it is in. `messages.ts`, `handle.ts` and `preview.ts` pass the `Motion` on.
- **`index.html`, `style.css`:** the rows, with the tokens and sizes there are.

## Edge cases

- **No pause,** where it turns round at once. **1 s** with a Spread of 10%, where each tile crosses in a tenth of a second.
- **All at once,** when every tile is in the air and the background shows most.
- **Spinning:** letters, which WebGL draws upright on whole pixels; Hilbert and Truchet, which come apart in flight anyway; the spiral's dot, which must not spin; loose tiles,
  which land at an angle; a tile whose place is its own, which spins where it is.
- **Flipping:** a tile edge on, a hair wide, which must fade away and not flicker; letters, never shown in a mirror; the spiral's dot; tiles at an angle; Paint, whose
  strokes lie over each other; Blocks, where one large tile closes over several small; a part that is clear in one picture alone.
- **Tiles that start outside the picture** must still land in time, whatever the direction.
- **Playing:** a change in the pause, in the crossing and on the way back; a control moved before the match is done; a lost context.
- **Typing** a number partway, such as the 1 of 1.5.
- **Reduced motion:** nothing moves unless Play is pressed, so nothing more is needed.

## Performance risk

- **Frame time** when all tiles are in the air, at most some 30% in what was measured at 200 across, with a busy machine. Measured again in the pass, before and after.
- **Two more numbers to each tile** are a third more to send in every WebGL frame, Flip or not. It is measured by itself, and left out of a still picture if it tells.
- **A 30 s video** holds its 45 MB in memory until it is saved. The check is that the page stays quick and that it can still be called off.

## Out of scope

Other new movements, such as falling or bursting; shadow and perspective in Flip; easing; playing once instead of looping; a separate way back; tiles growing more or less in flight; saving a set of controls.

## Parts, in order

- [x] **1. The motion in the core.** _Check: criteria 1 to 5 in `test/movement.test.ts`, seen failing first, over every movement and limit; criterion 10 by the hashes there are._
- [x] **2. The preview and the video.** _Check: `test/fallback.test.ts` for what is made again and what is not; criterion 6 in `smoke/rebuild.spec.ts`; a spinning case for each
      renderer against the file in `smoke/draw.spec.ts`, letters among them._
- [x] **3. Flip.** _Check: criterion 9 in `test/movement.test.ts` for every shape; flipping cases for each renderer against the file in `smoke/draw.spec.ts`, large, small, lettered and
      edge on; then looked at in motion for every shape. If it looks wrong for one, that is brought back to you before going on._
- [x] **4. The controls.** _Check: criteria 7, 8 and 11 in `smoke/rebuild.spec.ts`, by keyboard and on a phone._
- [x] **5. The pass.** `npm run check` green, drawing tests on the real card, criterion 12 timed against `8c20d5b`, deliberate bugs, screenshots at 1280, 375 and 320 and a
      video of each control looked at, Firefox and Safari's engine tried by hand, README and AGENTS.md brought up to date.

There is no fuzzer or look test in this project, so those points are marked as not held.

## Who builds it

Parts 1, 2 and 4 are specified well enough for Sonnet, if you want to switch in the model menu. Part 3 needs an eye, and is worth keeping on Opus. Nothing is committed or pushed without being asked for.

## What came of it

- **Flip suits every shape,** all 23 looked at halfway. Blocks and Spiral, whose tiles do not pair up, are as good as the rest.
- **A frame costs no more than it did,** lower quartile, before against now: at 48 across in 2D fish 7.0 and 7.1 ms, Paint 12.9 and 12.9; at 200 in WebGL fish 5.6 and 5.9, Paint 13.9
  and 12.4. With every control at its most it is 5 to 9 in 2D and 6 to 13 in WebGL, and a flip is no dearer. So the two numbers more to each tile do not tell.
- **Dragging a control while playing** at 200 across holds the page for 18 ms at most.
- **WebGL blurred a tile nearly edge on** along its length, so it now asks the card for sharper sampling, only while tiles are tipped. Some difference is left for
  tiles a pixel or two wide, which cannot be told by eye.
- **Letters tipped at a slant** were nudged on to whole pixels as if upright. They no longer are.
- **Deliberate bugs:** 19 put in. 16 were caught at once and two more after tests were sharpened. The last showed a rounding that was not needed, now gone.
