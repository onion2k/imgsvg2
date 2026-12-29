# Video in: one clip as a moving mosaic

State: built and passed 2026-12-29, on the branch `video-in`, with `866b7fc` from `main` brought in. Part 1 missed its target by stepping, so an MP4 reader was chosen on the same day. Facts hold on `2e13788`.

## Context

The app makes videos from still pictures, but cannot open one. You asked whether it could, and chose the simplest form: one clip in, a silent mosaic MP4 out, with no mixing with pictures. Tiles stay in their places, and their colours follow the clip.

## What the user gets

- **Open** and drag-and-drop take a video as well as a picture. The clip's first frame is shown as a mosaic, and every setting works on it as now.
- **The Video panel** changes while a clip is open:

| Control               | What it does                                                         | Starts at             |
| --------------------- | -------------------------------------------------------------------- | --------------------- |
| **Start**             | Where in the clip to begin. While stopped, this is the frame on show | 0 s                   |
| **Length**            | How much to use, from 0.5 to 60 s                                    | All of it, up to 60 s |
| **Frame** and **Fit** | As now                                                               | As the picture        |
| **Play**              | Plays that part over and over, as a mosaic                           |                       |
| **Save video**        | Makes the MP4, 30 frames a second, with progress and Cancel          |                       |

- **Download SVG** saves the frame at Start.
- Add pictures, Recolour, Ending, Motion and Camera are hidden, as they are for pictures.

## Decisions, with my recommendation built in

- **Length limit: 60 s.** At today's bitrate that is about 90 MB, or 160 MB for a tall or wide frame.
- **Scaling and Contours follow every frame,** so tiles swell and turn as the clip moves. This may look restless on noisy footage. I send you a sample in part 2; if it does, Contours keeps the turns of the Start frame.
- **Blocks keeps the squares of the Start frame** and only recolours them. I said earlier I would leave Blocks out; this is simpler than disabling it. A line in the panel says so.
- **Pictures already added** are set aside while a clip is open, and come back when a picture is opened.
- **Security header:** `media-src blob:` is added in `netlify.toml`. It lets the page play a file the user chose, and nothing from another site.

## Not measured yet

How fast a browser steps through a clip frame by frame is unknown. It depends on how far apart the clip's key frames are, and could be slow. Part 1 measures it before anything rests on it.

**Target: a 10 s clip at 1080p saves in under 60 s on this machine.** If stepping misses that, I stop and bring you the numbers. The likely alternative is our own MP4 reader feeding the browser's `VideoDecoder`: quicker, but more code, and MP4 and MOV only.

### What part 1 found

Headless Chromium on this machine, 10 s of H.264, reading alone, with nothing drawn or encoded:

| Clip                                              | Stepping                   | `VideoDecoder` |
| ------------------------------------------------- | -------------------------- | -------------- |
| 1080p, 30 a second, key frames 1 s apart, 47 Mb/s | 40 s                       | not timed      |
| 1080p, 30 a second, 8 s apart, 46 Mb/s            | 167 s                      | 2.9 s          |
| 1080p, 30 a second, 8 s apart, 10 Mb/s            | about 66 s, from 12 frames | 1.2 s          |
| 4K, 30 a second, 8 s apart, 180 Mb/s              | not finished               | 10.9 s         |

The decoder gave all 300 frames in order each time. It was fed streams taken apart by `ffmpeg`, so an MP4 reader is still to be written.
Catching frames as the clip plays at its own speed missed none in 4 s of the three clips timed, again with nothing else going on.
Stepping to a time that falls exactly between two frames can give the earlier one, so criterion 4 needs a rule for ties.

## Acceptance criteria

1. With a picture open, links, SVGs and videos are the same as now, to the byte.
2. For any frame, each tile's colour, size and turn are those `layMosaic` gives for that frame alone. Exceptions: Blocks' squares, a steered Truchet's turns, and the stacking order, which are held from the Start frame.
3. No tile changes place during a clip.
4. Frame _n_ of the MP4 shows the clip at Start + (_n_ + ½)/30 s: none skipped or out of order, for sources at 24, 30 and 60 frames a second.
5. The MP4 is as long as Length to within one frame, is silent, and matches the preview held at the same time, in both renderers.
6. Moving Start shows that frame, and Download SVG saves it.
7. Play loops within Start and Length. When drawing is slow it drops frames and does not fall behind.
8. Cancel, a changed setting, or another file stops a save at once, and nothing is downloaded.
9. A file the browser cannot play is refused in plain words, and the last mosaic stays.
10. Opening a picture after a clip brings back the usual panel and any added pictures.
11. The panel works by keyboard, and fits at 1280, 375 and 320 wide with 44px targets on a phone.
12. At 200 across with WebGL2, reading and drawing a frame takes the worker under 33 ms, and the page never stalls for over 50 ms.

## Design

The Start frame is handed over as an ordinary picture, so layout, settings, SVG and zoom need no change. Only what moves is new.

- **New `src/core/passing.ts`:** `passing(scene, settings)` gives the tiles and a `see(sample)` that rewrites them for a frame. It is modelled on `looking.ts` and reuses `refresh`, `scaleOf`, `channel`, `thickens`, `spare` and each tile's `laid`. Contours come from `flowField`. It needs no easing, since tiles stand still and read the same whole pixels as the still.
- **`src/core/image.ts`:** `sampler` can refill its own table, or each frame would allocate about 7 to 13 MB.
- **New `src/page/clip.ts`:** owns the `<video>` elements, muted and inline, one for the preview and one for saving. It opens a file, gives its size and length, plays with `requestVideoFrameCallback`, and steps to a time. Frames are made by `createImageBitmap`, at most 640 pixels on the longer side (3 to a tile at 200 across), and transferred. The worker reads the pixels, so the page does not wait.
- **`src/page/queue.ts`, `messages.ts`, `preview.ts`, `handle.ts`:** a `frame` request, of which only the newest waits; older bitmaps are closed. For a save, the worker asks for each frame by number and the page answers. `cut` ends that wait too.
- **`src/draw/engine.ts`:** holds the frame on show and draws it through `passing`. A new picture clears it. A save has a `passing` of its own, so the preview can go on.
- **`src/draw/film.ts`:** `makeFilm` takes a number of frames and a `draw` that may be awaited, in place of the route. The picture path passes what it does now.
- **New `src/page/footage.ts`:** the Start and Length rows, on `numberControl`. `rebuild.ts` hides its own rows and keeps Play, Save video, Frame and Fit for both.
- **`load.ts`, `main.ts`, `index.html`:** accept `video/*`, choose the reader by the file's type, and reword "picture" where it is now either. Add pictures still takes pictures only, and says so if given a clip.
- **`src/page/api.ts`:** `hold(seconds)` and `film()` work for a clip.

No dependency is added.

## Edge cases

- **Clips:** one frame; under 0.5 s; hours long; no stated length, as browser recordings have; variable frame rate; turned by a phone; see-through WebM; a sliver; sound only; cut short; HDR, which the browser converts.
- **Settings:** every shape; no gap; Strong scaling from black to white, where tiles left out must come in; joined lines, which change thickness; the spiral's dot, which only changes colour; loose tiles; Background at None, black in a video.
- **Changes on the way:** a setting, another clip or a picture opened while playing or saving; Start near the end, which shortens Length; pictures added before the clip.
- **Drawing:** WebGL lost while playing and while saving; no `VideoEncoder`, where it plays but cannot save; the tab hidden, where Play pauses.
- **Not reachable:** Recolour, matching, Build, framings and the camera, which are hidden.

## Out of scope

Sound; clips among pictures; camera, Build or While still on a clip; keeping the source's frame rate; an animated SVG; smoothing over time.

## Parts, in order

- [x] **1. Can it be read fast enough?** A throwaway test in the scratchpad: 10 s clips made with `ffmpeg` at 1080p and 4K, with key frames 1 s and 8 s apart, stepped through headless. _Check: ms a frame for each, and that each frame is the right one. Stop here if the target is missed._
- [x] **1b. The MP4 reader,** chosen after part 1. New `src/core/mp4read.ts` finds a file's frames, and `src/draw/decode.ts` has the browser decode them in the worker. H.264 and HEVC in MP4 and MOV are read so. All else is stepped through: other formats, files in fragments, cut lists of more than one piece, and codecs the decoder refuses. _Check: `test/mp4read.test.ts` on files made by `mp4.ts` and by `ffmpeg`, and damaged ones; the frames held to those stepped to._
- [x] **2. Tiles follow a frame.** `passing.ts` and the sampler. _Check: criteria 2 and 3 in a new `test/passing.test.ts`, over every shape and scaling, seen failing first. Sample videos of plain, Scaling and Contours sent to you._
- [x] **3. The engine and the save.** Frames through the queue, worker and film. _Check: criteria 1, 5 and 8 in `test/engine.test.ts`, `test/queue.test.ts` and a handler test, with frames made by hand._
- [x] **4. Opening and playing a clip.** `clip.ts`, the header, the page. _Check: criteria 4, 6, 7 and 9 in a new `smoke/clip.spec.ts`, added to `PAGE` in `playwright.config.ts`. It uses small clips kept in `smoke/clips/`, whose frames each show their own number as bands of light and dark._
- [x] **5. The panel.** _Check: criteria 10 and 11 in `smoke/clip.spec.ts`, by keyboard and on a phone._
- [x] **6. The pass.** See below, and what it found at the end.

## Verification

- `npm run check` green, and `smoke/draw.spec.ts` on the real graphics card with `DRAW_GPU=1`.
- Criterion 12 timed at 200 across for Square, Hilbert, and Paint with Contours; the picture path timed against `2e13788`.
- The bugs put back one at a time to see the tests fail: a frame skipped, a stale frame, tiles left out never coming in, a setting that does not cancel.
- A real phone clip, if you have one to give, saved and watched from start to end; the app looked at headless at 1280, 375 and 320.
- README and AGENTS.md brought up to date, the header and the edge cases included.

This project has no fuzzer, look test or mutation tool, so those points are marked as not held. Safari, Firefox and real phones are not covered by the tests, and would be said to be untried.

## Who builds it

Parts 2 and 3 are specified well enough for Sonnet, if you switch in the model menu. Parts 1, 4 and 5 need judgement and are worth keeping on Opus. They are built one after another. Nothing is committed or pushed without being asked for.

## What came out otherwise

- **Saving and calling off.** A video begun just as another was called off could be made and never handed over, as the page took the end of the first for the end of the second. This was so for pictures before, on `2e13788`. Each video now has a number.
- **Small and thin clips** are refused by the browser's decoder, and are stepped through.
- **Contours** keeps following every frame: of a real film, it was calm in the frames looked at.
- **`main` had moved on** to `866b7fc`, with kept pictures, Proportions and Sharp. It was brought in on 2026-12-29. Those are for pictures, so they are hidden while a clip is open, and are as they were after it.

## What the pass found

Done on 2026-12-29, on this machine's graphics card where speed or drawing is measured.

- **Speed at 200 across,** a 1080p clip playing: from a frame being handed over to the worker saying it is drawn took 7 to 9 ms as a rule and under 20 ms for 95 in 100. The longest was 28 ms for
  Square, 37 for Hilbert with Strong scaling and 35 for Paint with Contours, so a frame can now and then go past 33. The page was never held for 50 ms. Saving 10 s took 2.0, 2.8 and 4.9 s.
- **Pictures** are as quick as on `2e13788`: a redraw 8 to 10 ms on both, and a video of two pictures the same number of bytes.
- **Odd clips,** opened, played and saved by hand: one frame, 0.2 s, 3 hours with Start near its end, uneven frames, a sliver of 1280 by 8, clear in part, one that does not say how long it is, and
  10-bit HDR in HEVC. All were made by `ffmpeg`. No clip from a phone has been tried.
- **Deliberate bugs:** 25. 21 were caught at first and 24 once three tests were added: that nothing more is made of a video called off, that a clip waits while the page is hidden, and that what can be decoded
  is not stepped through. The other lets two steps of the player overlap, which shows only if one lands at the very moment the next is asked for.
- **Drawing tests** on the real card: all 546 pass.
- **"Every shape follows the clip"** ran out of its 30 s on a busy machine, and takes 18 by itself. It has 90 now.
