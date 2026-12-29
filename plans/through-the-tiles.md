# Ken Burns through the tiles: the picture moves, and tiles turn to new framings

State: agreed 2026-12-29, built the same day. Facts hold on `45def4b`.

## Context

The camera built last time goes closer on the tiles, so they only get bigger. You wanted a Ken Burns effect that the mosaic itself does. From four samples you chose:

- **A:** the tiles stay put and the picture moves through them, so going closer shows more of the picture.
- **B:** the same, with tiles that swell with the light. This is A with Scaling on.
- **D:** a wave of tiles turns over to show each new framing.

You then chose a move for each picture, several markers for D, and A as what a camera does first. Splitting tiles (C) is left out.

## What the user gets

The Camera rows change. With several pictures they are for **the one on show**, and say so: "Camera for 2 owl.jpg".

| Control      | Kind                                                            | Starts at                                  |
| ------------ | --------------------------------------------------------------- | ------------------------------------------ |
| **Camera**   | menu: Still, Pull back, Push in, Drift, **Framings**            | Still                                      |
| **Moves**    | The picture, or The tiles, which is today's camera              | The picture                                |
| **Close-up** | slider, 1.5 to 8 times; from 1, the whole, for a framing        | 4                                          |
| **Framing**  | the numbers 1, 2, 3…, with Add and Take away; only for Framings | two: the whole, then 4 times at the middle |

- **Pull back, Push in and Drift** move the picture under still tiles, to or from that picture's marker. With Scaling on, tiles grow and shrink as light passes.
- **Framings** has a numbered marker for each. Click the picture to move the chosen one. Each has a Close-up of its own. A box shows what the chosen one takes in.
- **A picture that is added** starts with the last one's Camera and Close-up, and a marker in its middle.

## Decisions

- **When a picture moves:** from halfway through its tiles arriving to halfway through their leaving, easing at both ends. One picture with no build goes there and back, or its loop would jump.
- **Framings:** the picture arrives on its first and leaves on its last. Each stands for the Pause. A turn takes about 1.3 s, as in the sample, and goes the way Direction says where a flip can. One picture with no build turns back to its first.
- **The tiles** stays one move over the whole video, about one marker. Framings is greyed out there.
- **Blocks** can only have The tiles, and a line says why: its squares are laid out from the picture, so they would show the old view under the new one.
- **Joined lines** (Hilbert, Truchet) change colour and thickness. A Truchet steered by a flow keeps the turns it has.
- **Contours** has tiles swing to follow the edges as they pass. If that looks restless, they keep the turns they have. I judge that in part 2 and show you.
- **Recolour:** below 100%, later pictures move that much less; at 0% they do not move, as their tiles keep the first picture's colours. A line says so.
- **Not in the link,** and **a downloaded SVG** is still the whole picture.
- **At most 5 framings to a picture and 12 beyond the first of each in all,** or a video could outgrow the browser's memory.

## Acceptance criteria

1. With Camera at Still, or at The tiles, everything is as now. Links and files are unchanged to the byte.
2. Where the view is the whole picture, the tiles are exactly the still mosaic's: colour, size and order.
3. Under The picture no tile leaves its place or changes shape, except by thickness or Contours. The spiral's dot only changes colour.
4. A slow move is smooth: between two frames no tile's colour jumps by more than the picture's own detail explains.
5. A close-up shows detail the still cannot: at 8 times, on a 2048-pixel test picture, tiles match a mosaic laid from that crop.
6. Each picture uses its own marker, in crossings too, and nothing jumps as tiles set off or land.
7. Framings are shown in number order, each for the Pause. No tile shows a new framing before it is edge on.
8. A loop closes for each choice, with one picture and several, built and not. Once ends still, on the last view.
9. The view never passes the picture's edge, nor what a tall, square or wide frame keeps.
10. The video has what the preview shows, in both renderers.
11. Markers work by mouse, touch and keyboard, each named to a screen reader ("Framing 2 of 3"). The panel fits at 1280, 375 and 320, with 44px targets on a phone.
12. WebGL draws a frame in under 16 ms at 200 across with a move, a crossing and idle motion together. The page is held for no more than 50 ms.

## Design

- **A finer picture.** `LONGEST_SIDE` in `src/page/load.ts` is 1024, which at 8 times leaves less than a pixel to a tile. A second copy of up to 2048 is kept for moving through. Stills go on using the first, or every file would change.
- **`src/core/image.ts`:** a second sampler that reads between pixels, as `sampler` rounds to whole ones and a slow move would flicker. Its table is in whole 32-bit numbers, about 45 MB a picture, and is made only for pictures that move.
- **New `src/core/looking.ts`:** `looking(scene, read, settings)` gives a scene's tiles as they are with the picture seen from `{ x, y, nearer }`, rewriting ones it keeps, as `idling` does. Near the whole view it eases over to the still's own colours, for criterion 2.
- **`src/core/mosaic.ts`:** a tile also says its `size` and its share of chance in its scale. The scene keeps, apart, the tiles left out for being clear or too small, as they may be wanted once the picture moves. They grow and shrink in place.
- **`src/core/movement.ts`, `building.ts`:** read a tile's colour and size at each moment, not once, so that both ends of a crossing can be moving. `Route` gains how long each picture stands. A turn between framings is `flipping`, given two views of one scene.
- **`src/draw/camera.ts`:** the sums that find where a close-up sits come out of `through` as a function both kinds of move use, so frames and edges are kept to in one place.
- **`src/draw/staging.ts`:** `Staging` holds a camera for each picture, and `stageAt` says what each picture in sight is seen from. Page and video go on sharing it.
- **`src/draw/chain.ts`, `engine.ts`, `messages.ts`, `handle.ts`, `preview.ts`:** pass that on. The matches are found on the whole pictures and are not found again. The second pictures are cropped by the sums of `croppedLike`, on the finer copy.
- **`src/core/flow.ts`:** Contours can be asked between its cells, or tiles would turn in jerks.
- **`src/page/`:** `spot.ts` takes several markers and the box; `staging.ts` the rows; `rebuild.ts` says which picture is on show. `index.html` and `style.css` follow. Ids that the tests use are kept.

## Edge cases

- **Pictures:** smaller than the tiles are many, where there is no more to see; one pixel; a sliver; part or all clear, where tiles come and go as the picture passes; an SVG.
- **Settings:** Strong scaling on near-black; Random scaling, which must not change; Variance; tiles that stray; no gap; each shape.
- **Markers:** in a corner; outside what a tall frame keeps; two in one place; the last one taken away; the picture swapped or reordered.
- **Changes while it plays or films:** Camera, Moves, a marker, a shape changed to Blocks, a picture added or taken away; the context lost.
- **Times:** no pause, where framings turn one after another; the shortest crossing; Once with no build.
- **With the rest:** Ripple, whose rings start at the marker of the picture on show and pass smoothly to the next; Flip as the movement as well as the turn.

## Risks

- **Speed:** re-reading 27,000 tiles took 1.6 ms in the sample, but a crossing re-reads two pictures and joins idle motion. Part 2 measures this before anything is built on it.
- **Memory:** six finer pictures are some 340 MB in all. If a phone-sized limit is met, the longest side comes down as pictures are added.
- **Overlaps:** with Scaling on, tiles are stacked by size, and sizes now change. The order is held as it is in the still. If that shows, they are sorted at each frame.
- **Joined lines** need a stamp for each of 24 thicknesses, made at the start. The atlas is timed.

## Out of scope

Splitting tiles; a speed for each move; a direction for the turn apart from Motion's; saving one framing as an SVG; finding the interesting part of a picture by itself.

## Parts, in order

- [x] **1. Reading the picture finely.** The finer copy, the smooth sampler and `looking.ts`. _Check: criteria 1 to 5 in a new `test/looking.test.ts` over every shape, seen failing first._
- [x] **2. The picture moves, for one picture,** in the staging, chain and engine. _Check: criteria 8 to 10 in `test/staging.test.ts` and `smoke/draw.spec.ts`; frame times; a short video of A, B and Contours sent to you._
- [x] **3. A move for each picture,** through crossings and builds. _Check: criterion 6 in `test/chain.test.ts` and `test/movement.test.ts`; frame times again, for criterion 12._
- [x] **4. Framings.** _Check: criterion 7 in `test/movement.test.ts`; a video sent to you, to judge the turn's speed._
- [x] **5. The panel and the markers.** _Check: criterion 11 in `smoke/rebuild.spec.ts`, by keyboard and on a phone; a saved video against the preview._
- [x] **6. The pass.** `npm run check` green; drawing tests on the real card; times against `45def4b`; deliberate bugs; screenshots at 1280, 375 and 320; a video of each choice watched; README and AGENTS.md brought up to date.

There is no fuzzer or look test in this project, so those points are marked as not held. No real phone or social site will have been tried.

## What came out otherwise

- **Framing stands above Close-up** in the panel, as the close-up is that of the framing chosen.
- **The first two framings** are the whole, and what the camera was close to before. With nothing set that is 4 times at the middle.
- **Moves passes its camera on.** Choosing The tiles takes the camera of the picture on show, and choosing The picture gives it back if it was changed. Framings become a Push in, and are kept.
- **Play from a later picture that moves** begins as it begins to stand, and not as its tiles set off, or its move would not be seen.
- **Contours swings.** On the sample, half of the tiles turn less than 0.2° from frame to frame and 0.2% of them more than 10°, so it was kept.
- **The checks are in `test/looking-chain.test.ts`** where the plan said `test/chain.test.ts` and `test/movement.test.ts`, and in `test/cameras.test.ts` for the new `src/page/cameras.ts`.
- **Found by the tests on the way:** a tile that grew out of nothing in a crossing kept the colours it had set off with; a Hilbert line that thickened on its way could have shown at the edge too early.

- **Speed at 200 across,** with a move, a crossing and Ripple together, on this machine's card: the middle frame takes 8 to 11 ms, and 95 in 100 are under 13 to 17 ms. Hilbert and Contours are the slowest, a little over the 16 asked for. The first time a second picture is made, one frame takes some 40 ms. None of it is on the page's own thread.
- **Drift** was held by the tests, and not watched as a saved video.

## Who builds it

Parts 1, 3 and 4 are specified well enough for Sonnet, if you want to switch in the model menu. Parts 2 and 5 need an eye and are worth keeping on Opus. They share files, so they are built one after another.
Nothing is committed or pushed without being asked for.
