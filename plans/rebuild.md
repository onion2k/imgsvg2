# Rebuild: one picture from another's tiles

State: agreed 2026-12-28, built the same day. Facts hold on `56f1738`.

## Context

You liked the mock-ups in which the parrot's tiles rearrange into a zebra, an owl and an eagle. This puts that in the app: choose a second picture, see it
made from the first one's tiles, watch them move, and save it as an SVG or a video.

## What the user gets

A new group, **Rebuild**, last of the settings on a desk and a fourth tab on a phone.

- **Second picture:** a button to choose one, then its name and a button to remove it. Until there is one, that is all the group shows.
- With one chosen, the canvas shows it **rebuilt**: every tile is the first picture's, in its own colour, put where it suits the second best.
- **Show:** First or Rebuilt. Download SVG saves whichever is on show.
- **Movement:** Sweep, Swirl or Scatter, as in the three clips. Sweep comes first.
- **Play:** the tiles go there and back, over and over, until Stop. It never starts by itself.
- **Save video:** an MP4 of there and back, 9.6 seconds, which loops without a jump.

Shape, detail, gap, colours and the rest work as now, and change both ends at once. Both pictures stay on the computer.

## Where it stands now

All tried in scratch, with the app's own layout and renderer:

- **Matching** by brightness and colour together looks best. Few colours are enough: owl tiles still make a clear parrot. It reads from about 36 across.
- **Matching time:** 0.15 s for 3,600 tiles, 0.4 for 10,000 and 2.3 for 40,000 in full; a fifth of that in brief. By brightness alone it takes next to nothing.
- **Shapes:** a tile that only goes where its own outline is looks as good as one that goes anywhere, for 16 of the 19 cases tried. It fails for Spiral
  and Blocks, whose tiles are of many sizes, and does worse for Puzzle, whose edge pieces are few.
- **Movement:** in WebGL on this machine's card, a frame of 40,000 creatures takes 9 ms and one of 3,300 takes 1. In 2D, 10,000 creatures take 39.
- **Video:** a small writer of our own, some 40 lines, made an H.264 MP4 that plays in Chrome 159, Firefox 156 and Playwright's WebKit 27.2. Eight seconds at 1080
  pixels took 0.6 to 1.3 s to make, and was 16 MB at the rate tried. Safari itself, and phones, are not tried.

## Acceptance criteria

1. Where both ends have as many tiles, each of the first picture's is used once, with its colour, alpha and scale as they were.
2. The same pictures and settings give the same file to the byte, whether or not a slider was dragged on the way.
3. Rebuilt, each place's rank in brightness is within 4 hundredths on average of the second picture's, for every shape at 44 across, with the parrot and owl pair.
4. At the start the moving picture is exactly the first, and at the end exactly the rebuilt one. No tile jumps between two frames.
5. Play stops at once when told to, when a setting changes, or when a picture is chosen, and leaves what Show says.
6. At 48 across a frame takes under 16 ms in either renderer, and at 200 across in WebGL. Dragging a slider stays as quick as now at 48 across, and stalls the
   page for no more than 50 ms anywhere.
7. The video is a valid MP4 of 288 frames at 30 a second, its longer side 1080, and its frames are those of the preview. It plays in Chromium, WebKit and Firefox.
8. Where a browser cannot make video, the button says so, and the rest works.
9. With no second picture every file, link and drawing is as it was, to the byte. The security headers do not change.
10. All of it is worked by keyboard, is said to a screen reader, and fits at 1280, 375 and 320 wide.

## Decisions, with what I recommend

- **Crop the second picture to the first's proportions,** from its middle. Then both ends have the same places and the video one size. The cost is that the edges of
  a wide picture are lost against a tall one.
- **Tiles go only to an outline like their own,** so they never change shape. Where fewer than 30 share an outline, and for Spiral and Blocks, they go anywhere, and
  grow or shrink and change outline halfway there. That has only been seen as a still, so it is looked at in part 3, and if it looks wrong those are left out.
- **MP4 alone.** It is what phones and social sites take, and all three browser engines made it. No GIF and no WebM.
- **Video has no clear background,** which H.264 cannot hold. With Background at None it is black, and a hint says so.
- **Nothing in the link.** A link cannot hold a picture, so a second one, Show and Movement are not in it.
- **No sliders for speed or length yet.** 1.2 s still, 3.6 s there, 1.2 s still, 3.6 s back.

## Design

- **`src/core/rebuild.ts`,** new and headless:
  - `cropped(image, aspect)`: the middle of a picture.
  - `matchTiles(from, to, effort, seed)`: which tile goes to each place. By rank of brightness first, then by seeded swaps that bring brightness and colour nearer.
    Effort is none while a slider moves and full once it rests.
  - `rebuiltScene(from, to, match)`: a plain `Scene`, so `writeSvg` and both renderers take it as it is.
  - With too few tiles, as in Blocks or a picture part clear, some are used twice and part on the way; with too many, the rest shrink away.
- **`src/core/movement.ts`,** new: `moving(from, to, match, kind)` gives the tiles at any moment from 0 to 1, written into arrays made once. When each sets off, how
  its path bends and how it grows on the way are the scratch clips'. Those moving lie over those still. The spiral's dot stays.
- **`src/draw/`:** `Renderer` gains `move(tiles)`, which sends only where the tiles are. `show` makes the stamps again each time, so cannot be used for this.
  `engine.ts` holds the second picture, the match and the moment, so that a lost context comes back to where it was.
- **`src/draw/film.ts`,** new: draws each frame on a canvas of its own, as `engine.pixels` does, and encodes it with the browser's `VideoEncoder`, in the worker.
  **`src/core/mp4.ts`,** new: the encoded frames in, the file out.
- **`src/page/`:**
  - A moment is part of what `look` sends. So `queue.ts` drops frames that are late as it does views, and the page's own frame clock drives it.
  - `messages.ts` and `handle.ts`: the second picture, the match's effort, the film with its progress, and a way to call it off.
  - `rebuild.ts`, new: the group's own controls. `load.ts` reads the second picture as it does the first. `main.ts` only joins them up.
  - `api.ts`: `rebuild(moment)` and `film()` for the tests.
- **`index.html`, `style.css`:** the group and the fourth tab, with the tokens and sizes there are.

## Edge cases

- **Pictures:** the same one twice; one pixel; one colour; very tall against very wide; part clear; the first changed while a second is held; one that cannot be read,
  which leaves the last one.
- **Settings:** each shape; each scaling, where a tile keeps its size with its colour, but Hilbert's thickness stays with the place; contours, which follow the second
  picture at that end; loose tiles; no gap; 2 across; the most tiles.
- **Lines:** Hilbert and Truchet come apart as they move and join again at the end. **Words** no longer read as they were on the way.
- **Playing:** a slider moved, a zoom, a scroll, a hidden tab, a lost context, WebGL refused partway.
- **Filming:** called off; a setting changed; an encoder that fails; no encoder; a sliver, whose short side is taken up to 16 pixels; odd sizes, made even.
- **Reduced motion:** nothing moves unless Play is pressed, so nothing more is needed.
- **Dropping a file** still sets the first picture. **No first picture:** Rebuild is there and says that one is needed.

## Performance risk

- **Matching at 200 across** is the dearest, and runs in the worker once a slider has rested. Changes wait for it, so it works in slices and gives way to a newer one.
- **2D canvas** will move past some 4,000 creatures below 60 frames a second. Late frames are dropped, and it takes no longer to finish.
- **Download:** some 5 KB more, zipped, is my guess; measured in the pass.

## Out of scope

More than two pictures; sound; GIF; an SVG that moves by itself; sliders for speed; the other movements, such as Swim and Ripple; sharing straight to an app.

## Parts, in order

- [x] **1. The match and the still.** _Check: criteria 1 to 3 and 9 in `test/rebuild.test.ts`, seen failing first, for every shape; hashes of a rebuilt file for each._
- [x] **2. The second picture on the page.** _Check: criteria 9 and 10 in `smoke/page.spec.ts`: choose, show, download, change a setting, remove. Can be used from here._
- [x] **3. Movement.** _Check: criteria 4 to 6 in `test/movement.test.ts`; both renderers against a file of the same moment in `smoke/draw.spec.ts`; each shape looked
      at in motion, Spiral, Blocks and Puzzle first._
- [x] **4. Video.** _Check: criteria 7 and 8; `test/mp4.test.ts` reads the file back with code of its own; a browser plays it; frames held to the preview's._
- [x] **5. The pass.** `npm run check` green, drawing tests on the real card, timings, deliberate bugs, screenshots at 1280, 375 and 320 and a video looked at, Firefox
      and Safari's engine tried by hand, README and AGENTS.md brought up to date.

There is no fuzzer or look test in this project, so those points are marked as not held.

## Who builds it

Parts 1, 2 and 4 are specified well enough for Sonnet, if you want to switch in the model menu. Part 3 needs an eye, and is worth keeping on Opus. The test pictures
are drawn in code or already in the project, as the zebra, owl and eagle are Apple's. Nothing is committed or pushed without being asked for.

## What came of it

- **Matching** is about twice as quick as the mock-up's: 50 ms in full at 48 across, 0.3 s at 100 and 1.2 s at 200. The quick guess while a slider moves is 3 to 35.
- **A frame at 48 across** takes 1.3 to 2.6 ms in WebGL, and in 2D 4 for Hexagon, 8 for fish, 10.5 for lizards and 17 for Paint. At 200 across in WebGL it takes 7
  to 13, and 17.5 for Paint. So Paint alone is past the 16 of criterion 6, by a little, at both.
- **Dragging a slider** at 200 across with a second picture holds the page for 33 ms at most, and at 48 for 18, as with one picture. After the last move at 200 it
  is some 2 s until the finished match shows.
- **An outline needs 100 alike,** not 30, before its tiles keep to it. With some 80 of each, Puzzle came out 7 hundredths off, past criterion 3.
- **The second picture is cropped to whole times the first's size,** not only to its proportions, or the places would differ by a rounding.
- **All shapes stay in.** Spiral, Blocks and Puzzle look right in motion. Pieces of a line are sized by their length on the way, as by their area they swelled into lumps.
- **Tiles that start outside the picture** would have been on their way still at the end. The test for jumps found it.
- **The video** at 1080 square is 14.4 MB, and takes 1 s to make with WebGL and 5 with the 2D canvas. Its frames are within 0.6 of a level of the preview.
- **The page's scripts** are 6.4 KB larger, zipped: 74.4 against 68.
- **Deliberate bugs:** 18 put in. 14 were caught, three more once tests were sharpened, and the last showed a line that was not needed, now gone.

## Afterwards: Recolour

Asked for the same day, as two pictures with very different palettes made a poor second one. Six such pairs were tried: tiles keeping their colours were 36 to 68
off in Lab. Of three remedies the clearest took all the light and dark from the second picture and half its colour.

- [x] A slider from 0 to 100%, starting at 50 and later at 100. At 0 every file is as it was, to the byte, which changes criterion 1: it now holds at 0 alone.
- [x] Lightness goes twice as fast as colour, so it is all there by 50. Sizes that show brightness go with it. A tile keeps its shade from Variance.
- [x] Colours change on the way, in the preview, the file and the video. It is not in the link, like the rest of Rebuild.
- **Dragging it** lays and matches nothing again: a change is drawn in 4 ms at 48 across, 17 in 2D and some 40 at 200, and holds the page for 18 at most.
- **Deliberate bugs:** 13 put in, and all caught.
- At 50% two pictures far apart still mix, so the parrot's red under a blue snowflake is purple.
- **It starts at 100%,** as half was tried and was not enough: both ends are to look like what was uploaded. A tile's alpha goes with its colour, or one from the
  faint edge of the first picture stayed faint in the second.
