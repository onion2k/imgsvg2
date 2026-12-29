# Videos from one picture: build in and out, idle motion, and a camera

State: agreed 2026-12-28, built 2026-12-29.

Agreed 2026-12-28. Facts hold on `1e9bfd9`.

## Context

Play and Save video only appear once a second picture is added, so anyone who opens one picture never finds the best part of the app. This makes one picture enough: it
builds itself from nothing, moves gently while it stands, and is seen by a camera that pulls back from a few tiles to the whole. All three work with several pictures too.

## What the user gets

The Rebuild panel is renamed **Video**, on a desk and as the phone's tab. Its controls show as soon as a picture is open. Recolour, and the list, still wait for a second picture.

| Control         | Kind                                         | Starts at                                                                  |
| --------------- | -------------------------------------------- | -------------------------------------------------------------------------- |
| **Build**       | None, or In and out                          | In and out with one picture; None once there are more, until it is touched |
| **While still** | menu: Nothing, Ripple, Breathe, Shimmer      | Nothing                                                                    |
| **Strength**    | slider, 1 to 100%, greyed out for Nothing    | 40                                                                         |
| **Camera**      | menu: Still, Pull back, Push in, Drift       | Still                                                                      |
| **Close-up**    | slider, 1.5 to 8 times, greyed out for Still | 4                                                                          |

- **Build, by the movement chosen:** Sweep flies in from its side, Swirl winds out from the middle, Scatter drops in from all over, Flip turns up in place.
- **Leaving goes onward, not back.** From the left, the left leaves first and goes off to the right. Played backwards, it would run against its direction, the very thing just put right in `1e9bfd9`.
- **Ripple** sends rings of slightly larger and smaller tiles out from the close-up spot. **Breathe** swells and shrinks them all softly, out of step. **Shimmer** changes how light they are, not their size.
- **Pull back** goes from the close-up to the whole picture; **Push in** the other way; **Drift** moves slowly across at the close-up's size.
- **The close-up spot** is a marker on the preview, shown while a camera is chosen and nothing plays. It is dragged, or moved with the arrow keys. It starts in the middle.
- **With several pictures,** Build adds a stop with nothing in it: 1 → 2 → 3 → nothing → 1. "Way to" gains the first picture, for how it comes and how the last one goes.

## Decisions

- **Loop starts on the finished picture,** which then leaves and comes back, so a video's still on a social site is not a blank frame. **Once** starts from nothing and ends on the last picture. With Pull back, a loop starts on the close-up.
- **The empty stop lasts a quarter of a second,** not the Pause.
- **In a loop the camera goes and comes back** once a round, easing at both ends. In Once it makes one trip.
- **Idle motion runs through the crossings too,** a whole number of times a round, so the loop closes without a jump. Play fades it in over half a second, and Once fades it out at the end.
- **Pause starts at 3 s with one picture,** 1.2 with more, until it is touched. Its limits do not change.
- **Not in the link,** like the rest of the panel. **Downloaded SVGs** stay still.

## Acceptance criteria

1. Two or more pictures with Build, While still and Camera off: the same moments, tiles, frames and view as now. Files and links are unchanged to the byte.
2. One picture, once open, can be played and saved. Before that both are greyed out.
3. For every shape and movement, at both limits of Spread, Curve and Spin: the build starts with nothing in sight, ends on exactly the picture, and no tile jumps. Leaving is held the same way.
4. In and out, the side or place the direction names goes first.
5. A loop closes for each idle motion and camera: the frame after the last is the first. Once ends on exactly the finished picture, unless Push in or Drift ends it elsewhere.
6. Idle motion moves no tile from its place. At any Strength the spiral's dot stays put.
7. The camera never shows past the picture's edge in Fill or As the picture. In Whole the bars stay bars.
8. What the preview shows inside the outline is what the video has, at every zoom, for each camera and frame.
9. Close-ups are sharp in both renderers at 8 times. Under a moving camera nothing steps or flickers, letters among them.
10. The marker is worked by mouse, touch and arrow keys, is named to a screen reader, and does not stop the preview being dragged elsewhere. The panel fits at 1280, 375 and 320, with 44px targets on a phone.
11. WebGL draws a frame in under 16 ms at 200 across with all of it on, but for Paint, which is measured and reported. The page is held for no more than 50 ms.

## Design

- **`src/core/movement.ts`:** `Route` gains `builds` and `first: Path`. `timesOf` gives a stand for each stop, as the empty one is shorter. `lengthOf`, `startsOf`, `momentAt`, `retimed`, `onwards` and `stepAt` follow it.
  A moment equal to the number of pictures is the empty stop, where there is one. The movement functions are reused: `orderOf`, `tipOf`, `eased`, `luckAt`.
- **New `src/core/building.ts`:** `building(scene, path, seed)` gives the tiles at any part of coming or going. Each starts, or ends, far enough outside the edge for its whole reach to be hidden, or edge on for Flip. `movement.ts` is already long, so this does not go in it.
- **New `src/core/idle.ts`:** `idling(tiles, how, phase)` changes `scale`, or the colour through `channel` in `mosaic.ts`, on tiles it keeps and rewrites, as `moving` does. A `fixed` tile is passed by.
- **New `src/draw/camera.ts`:** `through(view, scene, camera, part)` gives a `View` closer in on the spot, clamped to what the frame keeps (`kept` and `framing` in `framing.ts`). The preview and the video both use it.
- **`src/draw/renderer.ts`:** `View` gains an optional rectangle to stay within, applied in `edgesOf`, which both renderers already draw by. `View` also says when the camera is moving, so that `webgl.ts` stops standing letters on whole pixels.
- **`src/draw/chain.ts`, `engine.ts`, `film.ts`:** a chain of no other pictures is allowed; `drawOn` no longer ignores the moment when there are none; `Filming` and `Look` carry the new choices. `messages.ts`, `handle.ts` and `preview.ts` pass them on.
- **`src/page/`:** `rebuild.ts` is over 500 lines, so the new rows go in `staging.ts` and the marker in `spot.ts`. `index.html` and `style.css` take the rows and the name. Ids the tests use are kept.
- **Test API:** `rebuild(moment)` reaches the empty stop. A new `hold(seconds)` puts everything, idle and camera included, at a time in the video.

## Edge cases

- **Pictures:** part or all clear; one pixel; a sliver in each frame, with each camera; tiles that stray over the edge.
- **Build:** no pause; Spread at 100%; letters; Hilbert and Truchet; Blocks and Spiral; a large tile whose reach is wide; Background at None, where the empty stop is all black in a video.
- **Idle:** no gap, where a smaller tile opens a seam; Hilbert and Truchet, whose lines must not come apart, so they get Shimmer alone; Paint, whose strokes overlap; the shortest video, still a whole number of times.
- **Camera:** the spot in a corner; a spot outside what a tall frame keeps; the window resized or zoomed while it plays; 8 times on a shape with many different tiles, where only those in sight fit the atlas; the size at which small tiles stop being drawn large, which must not show as a step.
- **Changes while it works:** any of the controls while playing, in the empty stop and while filming; a second picture added while playing; the context lost in a close-up.
- **Reduced motion:** nothing moves unless Play is pressed.

## Performance risk

- **Every tile is rewritten in every frame** once there is idle motion. With all tiles in flight, WebGL took 6 to 13 ms at 200 across when Motion was built, but idle motion comes on top of a crossing and has not been measured.
- **A new atlas** is drawn as the camera passes each doubling in size, and perhaps at every frame where not all tiles fit one. Part 3 measures this first. If it stalls, the atlas for the closest view is kept throughout.
- **The 2D canvas** draws every outline each frame. It is timed, and any size at which it cannot keep up is reported.

## Out of scope

Sound; clips as input; 60 frames a second; new movements; a Duration for each picture; a separate movement for building; choosing where a frame cuts; the camera visiting several spots.

## Parts, in order

- [x] **1. Samples to look at.** In scratch, on the app's own code: a build for each movement, each idle motion at three strengths, and each camera, as short videos. You choose what stays and how strong it is before any of it is built. _Check: your word._ Chosen 2026-12-29: all that was shown, with Shimmer's 100% as strong as the sample's 50%.
- [x] **2. Build in and out,** in the core, the chain and the engine. _Check: criteria 1, 3 and 4 in `test/movement.test.ts` and a new `test/building.test.ts`, seen failing first; a moment in each renderer against the file in `smoke/draw.spec.ts`._
- [x] **3. The camera and the marker's sums.** _Check: criteria 7 and 9 in a new `test/camera.test.ts` and `smoke/draw.spec.ts`; frame times through a whole pull back at 200 across._
- [x] **4. Idle motion.** _Check: criteria 5 and 6 in a new `test/idle.test.ts`, over every shape._
- [x] **5. The panel, the marker and one picture.** _Check: criteria 2, 8 and 10 in `smoke/rebuild.spec.ts`, by keyboard and on a phone; frames of a saved video against the preview._
- [x] **6. The pass.** `npm run check` green, drawing tests on the real card, criterion 11 timed against `1e9bfd9`, deliberate bugs, screenshots at 1280, 375 and 320, a video of each choice watched, README and AGENTS.md brought up to date.

There is no fuzzer or look test in this project, so those points are marked as not held. No real phone or social site will have been tried.

## Where it came out otherwise

- **`Route` gained one thing, `build?: Path`,** in place of `builds` and `first`. Where there is a path, there is a build.
- **One picture that is not built** stands for its Pause and its Duration together, as it has nowhere to go.
- **A `luck` goes with each tile on its way,** so that Breathe and Shimmer do not jump as tiles change places.
- **Letters in the 2D canvas** move by quarters of a pixel under a camera, at best. WebGL has no such steps.
- **Reaching the size at which small tiles stop being drawn large** showed as a step in brightness, so under a camera it is come to gradually.

## How long a frame takes

On an M4 Pro, 200 across, with a build, idle motion and a pull back from 8 times. The aim was under 16 ms.

- **WebGL:** 3 ms as a rule and 10 at most in 95 of 100, Paint included. A single frame in a video can take 15 to 20, and Words has one of about 200 ms near the start, as its letters are drawn for the first time. The page itself is not held.
- **The 2D canvas** takes 7 ms as a rule, but up to 30 in mid-flight at 200 across, and up to 36 for Paint at 100. It drops some frames there.

## Who builds it

Parts 1 and 5 need an eye and are worth keeping on Opus. Parts 2, 3 and 4 are specified well enough for Sonnet, if you want to switch in the model menu. They share files, so they are built one after another.
Nothing is committed or pushed without being asked for.
