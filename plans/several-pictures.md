# Several pictures in one video, with frame shapes and play once

State: agreed 2026-12-28, built the same day. Facts hold on `b2a8ef8`.

## Context

Rebuild takes the tiles of one picture to a second and back, and saves that as a video. You like the videos and want more from them. Today there are always two
pictures, the video always goes there and back, and it always has the first picture's proportions. This adds up to six pictures, a choice of frame, and a video that ends.

## What the user gets

All of it is in Rebuild. With two pictures and nothing else changed, the movement and the video are as they are now.

- **A list of pictures** takes the place of Show and of the one second picture. The first row is the picture that is open, whose tiles all the others are made from. Under it
  are up to five more, each with a button to move it up and one to remove it. **Add pictures** takes several files at once.
- **Choosing a row** shows that picture, and Download SVG saves it, as First and Rebuilt do now.
- **Play** goes 1 → 2 → 3 → and home to 1, standing at each for the Pause.
- **Ending:** a choice of **Loop** (starts here) or **Once**, which stops on the last picture, in Play and in the video.
- **Frame:** a menu for the video.

| Frame                        | Video size                      |
| ---------------------------- | ------------------------------- |
| As the picture (starts here) | 1080 on the longer side, as now |
| Square                       | 1080 × 1080                     |
| Tall                         | 1080 × 1920                     |
| Wide                         | 1920 × 1080                     |

- **Fit:** **Fill** (starts here) cuts off what does not fit, evenly from both sides. **Whole** shows all of it, with bars in the Background colour. It is greyed out for As the picture.
- **An outline on the preview** shows what a filled frame will keep. It is never in a file.
- **Motion for each picture:** with three or more, a menu at the top of Motion says what the controls are for: **All pictures** (starts here), or one of them, meaning the way
  the tiles come to it. Duration and Pause are always for the whole video.
- **The line under the buttons** says the length and size: "The video is 14.4 seconds long, 1080 × 1920."

## Where it stands now

Measured on the app's own code, with the machine quiet and sample photos:

- **Finding places for the tiles** takes 0.05 to 0.07 s a picture at 48 across, and 1.4 to 1.5 s at 200. So six pictures at 200 would take about 7 s before Play can begin, against 1.5 now.
- **How far tiles travel** from picture 2 to 3, if each picture is made from the first one's tiles: 49% of the width on average, much like the 45 to 47% from the first to either. Matching
  2 to 3 directly would make that 35%, but takes nearly twice as many matches.
- **Making the paths** for one step takes 1 to 8 ms, so each can be made as it is needed.
- **Stamps:** six pictures need no more different tiles than one does, for all 23 shapes at 48 across.
- **A tall video** takes about 5 ms a frame in either renderer, against 4 to 6 for a square. Both come to 1.4 to 1.7 MB a second, which is about the limit set. A tall frame has
  1.8 times the pixels, so the limit should rise with it, or it may smear. Chromium says it accepts 21 megabits a second at that size.
- **The longest video** would be 90 s: six pictures at 10 s and 5 s. That is 2,700 frames, and by these figures some 14 s to make, and about 130 MB square or 235 MB tall.

## Acceptance criteria

1. Two pictures, Loop, As the picture: the same moments, tiles, frame size and 288 frames as now. Files, links and stills are unchanged to the byte.
2. Each picture in the list looks, and downloads, just as it would if it were the only second picture.
3. For 3 and 6 pictures, every shape and movement: each step starts exactly at one picture and ends exactly at the next, no tile jumps, and the loop closes on the first picture.
4. A tile is the same tile throughout: at 0% Recolour it has its own colour in every picture.
5. Once: Play stops on the last picture and selects it, the video's last frame is that picture, and it is one crossing shorter than Loop. Play then begins again from the first.
6. Each frame gives exactly the size in the table. Fill leaves no bare edge; Whole shows the whole mosaic, centred, with bars of the background colour, or black for None.
7. The outline is where the video is cut, to within a pixel of the screen, at every zoom.
8. Adding, moving or removing a picture matches no other picture again. It stops Play and calls off a video, as a change does now.
9. A motion set for one picture changes only the way to it, and the way home where it is the last. Set for All, only the control that was moved changes, on every picture; choosing a
   movement brings its own Direction, Spread and Curve, as now.
10. The list and all else is worked by keyboard and named to a screen reader. Focus goes somewhere sensible after a move or a removal. It fits at 1280, 375 and 320, with 44px targets on a phone.
11. Nothing holds the page for more than 50 ms, and a new step in Play costs one frame at most. A 90 s tall video is made, plays, and can be called off, also while its tiles are being matched.

## Decisions, with what I recommend

- **Every picture is made from the first one's tiles,** and the steps between the others follow those same tiles. They travel further than they need to, but it keeps the promise of
  the same tiles throughout, each still is what it is today, and the list can be changed without matching again.
- **The way home is the way to the last picture run backwards.** That is what two pictures do now, so nothing changes for them.
- **Six pictures at most.** More is possible, but the longest video would pass 235 MB, all held in memory.
- **The cut is centred.** Choosing where to cut could follow. Added pictures are already cropped to the first one's proportions, so a tall frame suits a tall first picture best.
- **Three more rows of controls,** Ending, Frame and Fit, above Motion, as they are about the video. On a phone the panel gets longer again.
- **Still not in the link,** as it cannot hold pictures.

## Design

- **`src/core/movement.ts`:** `Motion` is split into `Path` (movement, way, spread, curve, spin) and the times. A `Route` is `{ paths, duration, pause, loops }`, one path to each added picture.
  `lengthOf`, `startsOf`, `momentAt` and `retimed` take a `Route`. A moment runs from 0 to the number of pictures: a whole number is a picture standing, and the last stretch is the way home.
  Once is the same timing, cut off after the last picture's pause. How `moving` and `flipping` work does not change.
- **`src/core/rebuild.ts`:** a new function gives which tile of one rebuilt picture goes to each place of another, by way of the first's tiles, from the `source` that `rebuilt` already gives.
  Where a tile is in one and not the other, the nearest stands in.
- **`src/draw/pair.ts`** becomes `chain.ts`: one match kept for each picture, stamps joined over all of them by `joined`, one picture after another, and paths for the present step alone.
- **`src/draw/film.ts`:** `framing(scene, frame, fit)`; bars in the background colour; a bit rate that goes with the area.
- **`src/draw/engine.ts`, `src/page/messages.ts`, `handle.ts`, `preview.ts`:** the one second picture becomes a list, of which only new pictures' pixels are sent; `rebuilt: boolean` becomes which picture.
  A video works at its matches in slices, so that it can be called off meanwhile.
- **`src/page/rebuild.ts`** is long already. The list goes in a new `pictures.ts`; `rebuild.ts` keeps playing and filming. `main.ts` asks which picture is on show, for the file, its size and its name.
- **`index.html`, `style.css`:** the list, three rows, and the outline over `#mosaic`, with the tokens there are.
- **Test API:** `rebuild(moment)` takes moments past 1. Those up to 1 mean what they do now.

## Edge cases

- **The list:** full, where Add is greyed out and says why; ten files chosen at once, of which those that fit are taken and it says how many were not; one that is not a picture among
  good ones; the same picture twice; removing the one on show; a new first picture, which keeps the list.
- **Uneven tiles:** a picture part clear, or all clear in the middle of a chain; Blocks; tiles that split and join again.
- **Pictures** of quite different proportions, one pixel, or a sliver; a sliver in each frame, both ways.
- **Timing:** no pause; Once chosen while on the way home, which goes on home and round, and stops when it next comes to the last; a change of Duration in a later step.
- **Frame:** tiles that stray over the edge, which must not show in the bars; Background at None; the outline while zoomed, scrolled and resized.
- **While it works:** a picture added during a match or a video; a lost context in a later step.
- **Reduced motion:** still nothing moves unless Play is pressed.

## Performance risk

- **The wait before Play** at 200 across, some 7 s with six. Matching starts once changes rest, and Play says how far it has got.
- **Memory for a long tall video,** which is held twice while it is written. It is measured at 90 s; if it is too much, the bit rate comes down for long videos.
- **Frame time** should not change, as one step is drawn at a time. Timed against `b2a8ef8`.

## Out of scope

Choosing where to cut; sound; text; 60 frames a second or 4K; GIF; a Duration for each picture; making the way home its own step; videos from one picture, such as the spiral flow; saving a set of pictures.

## Parts, in order

- [x] **1. The route and the tiles between, in the core.** _Check: criteria 1, 3, 4 and the timing of 5 in `test/movement.test.ts` and `test/rebuild.test.ts`, seen failing first, over every shape; the hashes there are._
- [x] **2. The chain in the engine.** _Check: criteria 2 and 8 in `test/fallback.test.ts`; a later step for each renderer against the file in `smoke/draw.spec.ts`._
- [x] **3. Frames and Once in the video.** _Check: criterion 6 for every frame and fit, slivers among them; the first, middle and last frames of a saved video against the preview in `smoke/rebuild.spec.ts`._
- [x] **4. The list and the controls.** _Check: criteria 5, 7, 8, 9 and 10 in `smoke/rebuild.spec.ts`, by keyboard and on a phone._
- [x] **5. The pass.** `npm run check` green, drawing tests on the real card, criterion 11 and frame times against `b2a8ef8`, deliberate bugs in the core, renderers, video and page alike,
      screenshots at 1280, 375 and 320, a video of each frame and fit watched through, Firefox and Safari's engine by hand, README and AGENTS.md brought up to date.

There is no fuzzer or look test in this project, so those points are marked as not held.

## Who builds it

All of it is specified well enough for Sonnet, if you want to switch in the model menu, though the list in part 4 needs an eye. Nothing is committed or pushed without being asked for.

## What came of it

- **All eleven criteria hold.** The files, the links and the two-picture video are as they were.
- **A tile that is in one picture and not in the one before grows where it is to be,** rather than the nearest standing in for it as planned.
  It comes up only where the first picture has too few or too many tiles.
- **The matches of the rest are worked at once the one on show is done,** so there is less to wait for before Play. Six at 200 across still take some
  10 s in all, where 7 was foreseen, and Play says how far it has got. At 48 across it is half a second.
- **A new step** costs 11 to 13 ms at 200 across, after `between` was made without a list to each tile; it was up to 65 before that. The first of a run can
  take longer, 74 ms at most, in the worker and not on the page.
- **Frames** take what they did on `b2a8ef8`. The longest the page was held was 42 ms, with six pictures at 200 across.
- **The longest video,** 90 s and tall, took 15 s to make and came to 235 MB. The page's memory went from 583 MB to 1.4 GB meanwhile.
- **Found on the way:** a long name pushed the list off the side of a phone; taking a picture away while others were being read stopped the drawing;
  what was wrong with a file was wiped by the next thing said; Play and Save video, pressed before a change had been drawn, were stopped by it. Four of the page's tests reloaded before the link had been written, one of them failing now and then.
- **Deliberate bugs:** 36, in the core, the chain, the engine, the frames, the video and the page. 34 are caught, some once their tests were made
  sharper. Of the other two, one looks for a picture's pixels among those held before those sent, which comes to the same, as no number is used
  twice. The other keeps the match of a picture that was taken away, which costs memory and shows nowhere.
- **Not held:** no phone, player or social site has been tried. There is no fuzzer or look test in this project.
