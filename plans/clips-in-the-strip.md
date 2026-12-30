# Clips in the strip

State: built, then parked. Taken out on 2026-12-30, as putting a video together is now the work of Cutup. A clip is opened by itself again. It was all there at `82a09bf`.

Before that: built 2026-12-29. Facts hold on `9ee10a3`.

## Context

The app makes a video from up to six pictures, or from one clip, but never both. Opening a clip hides the strip and sets the pictures aside. You want to head towards a stylised video editor, and chose this as the next step: clips and pictures in one video, with the tiles of one shot becoming the next **while the footage still plays**. There is no sound yet.

## What the user gets

- **Add pictures or clips** takes both, in any order, up to six in all. The first can be either.
- **A clip has a piece in the strip** like a picture's: a thumbnail of its first chosen frame with a small film mark, as wide as it is long. It is moved, removed and chosen in the same way.
- **Dragging its right edge** changes its Length.
- **With a clip on show,** the panel has its **Start** and **Length** in place of Sharp and its Pause. Proportions, Motion, Build and While still work on it as on a picture.
- **Footage plays through the crossings.** Tiles set off from a moving clip and arrive in a moving one.
- **Play and Save video** cover the whole sequence, at 30 frames a second.
- **One clip by itself** works as it does now, but for the Add button.

## Decisions, with my recommendation built in

- **What plays in a crossing.** Start and Length choose the part seen in full. While tiles come and go, the clip runs on into the footage either side of that part. Where there is none, it holds its first or last frame.
- **A new clip keeps some footage back for this:** as long as the crossing at each end, but no more than a quarter of the clip. A 10 s clip starts at 2.5 s with a Length of 5 s. You can change both, and what you set is kept.
- **Tiles are matched once, by the clip's Start frame.** Each tile then follows the footage by colour and size. Matching every frame would take seconds each and make the tiles seethe.
- **Opening a clip keeps the added pictures,** as opening another picture does. Today it sets them aside.
- **A video with a clip in it can be 2 minutes at most to save,** or it could outgrow the browser's memory: the longest now, 90 s, is 235 MB. A longer one still plays, and the panel says why it cannot be saved.
- **Left for later:** Sharp on a clip (real footage coming out of its tiles, and my pick to follow this), a camera of a clip's own, and keeping clips on the shelf. The camera that goes closer on the tiles does work.

## Where it stands now: measured

Timed on this machine with two 1080 × 608 H.264 clips at 200 tiles across, on the present code. Drawing and encoding are not included.

| Shape and movement    | One clip, a frame | Two clips crossing, a frame |
| --------------------- | ----------------- | --------------------------- |
| Square, Fade          | 2.9 ms            | 6.9 ms                      |
| Square, Strong, Sweep | 3.4 ms            | 7.1 ms                      |
| Hilbert, Strong, Fade | 4.5 ms            | 12.6 ms                     |

- The budget is 33 ms a frame, and drawing one clip took 7 to 9 ms in all when last measured. So it should fit.
- Two browser players ran together at full rate, under 1 ms apart. Going to another place took 8 to 21 ms.
- **Not measured:** 1080p and 4K pairs, a phone, and formats that have to be stepped through.

## Acceptance criteria

1. With pictures alone, links, SVGs and videos are the same to the byte. One clip by itself makes the same frames as now.
2. For any frame of a clip in any place, at 100% Recolour, each tile's colour, size and turn are those `rebuilt` gives for that frame alone with the same match. The exceptions are those of one clip now: Blocks' squares, a steered Truchet's turns and the stacking order.
3. At a time in the video, a clip shows Start + (time since it arrived), held to its first and last frames. This is so while its tiles come, while it stands, and as they go.
4. In the saved video no frame is skipped or out of order, in either clip of a crossing, and each matches the preview held at that time, in both renderers.
5. No tile jumps as a clip begins, ends, or meets a held frame. Loop closes: the way home arrives in the first clip at its Start.
6. While playing, a clip is within 0.1 s of the video's clock. Slow drawing drops frames and does not fall behind. A hidden page pauses all of it.
7. Start, Length, order and Proportions can be changed for each clip and stay with it when it is moved. A change of Length matches nothing again; a change of Start matches that clip alone, unless it is the first.
8. Duration and Pause for All leave a clip's Length as it is.
9. Cancel or any change stops a save at once, and lets go of every decoder.
10. A file that cannot be played is refused by name, and the rest of those chosen go in.
11. All of it works by keyboard and is named to a screen reader, and fits at 1280, 375 and 320 wide with 44px targets on a phone.
12. At 200 across with WebGL2, a frame in a crossing of two 1080p clips takes the worker under 33 ms for 95 in 100, and the page never stalls for over 50 ms.

## Design

A clip becomes a picture whose tiles are rewritten for each frame. A picture that moves under its tiles already works so, and its crossings, builds and calm movements read each tile as it is at that moment. So those need no change.

**Core**

- **`src/core/passing.ts`** also takes a rebuilt scene: how far it is recoloured, and its stamps' `numbers`, by the same sums as `looking.ts`. With neither, it does exactly what it does now. Given no frame, it gives the still.
- **`src/core/movement.ts`** is unchanged. A clip's Length goes in the route as that picture's own `pause`, and `spansOf`, `inSightAt` and the strip follow.

**Drawing**

- **`src/draw/staging.ts`:** `Staging` gains `clips`, the Start and full length of each. `stageAt` gives `footage`: which clips are in sight and the second each shows, from `inSightAt`, whose `since` is below 0 while tiles come. The page and the film both go by this, so they cannot differ.
- **`src/draw/chain.ts`:** in `LookingChain`, a clip is seen through `passing` and a picture through `looking`. Its word includes the frame, or a new one would not be drawn. A clip with Blocks goes this way too, seen whole.
- **`src/draw/engine.ts`:** holds the newest frame of each clip by the picture's number, in place of the one in `going`. Frames are read already cropped, or made whole, in the first's proportions and at most 640 pixels long, so that the still and the moving clip read the same pixels. The colour round a whole one is held from its Start frame.
- **`src/draw/film.ts`, `decode.ts`, `src/page/handle.ts`:** a decoder for each clip in sight, opened as it comes in and closed as it goes. It is opened again where time goes back, as at the end of a loop. Where a file cannot be decoded, `step` asks the page and says which clip.

**Page**

- **`src/page/messages.ts`, `queue.ts`:** a view can carry a frame for each of several clips, and only the newest of each waits.
- **`src/page/clip.ts`:** a player can be cued to a place, played and paused by the video's clock, and sent back into step where it is over 0.1 s out. The next clip is cued before its tiles set off.
- **`src/page/pictures.ts`:** `Added` may hold a clip, with its Start and Length. `readAll` opens clips where it now refuses them, and removing one closes it.
- **`src/page/footage.ts`:** its rows are for the clip on show, whichever that is, and the limits are worked out for each.
- **`src/page/rebuild.ts`:** three states in place of two: pictures, one clip alone, and a sequence with a clip in it. The first two keep the paths they have.
- **`strip.ts`, `index.html`, `style.css`:** the film mark, and the edge that sets Length. `api.ts`: `hold` and `film` wait for every clip in sight.

No dependency or security header changes.

## Edge cases

- **Footage:** none before Start or after the end; a clip of one frame or under half a second; one shorter than its crossings; the same file twice, side by side; two that have to be stepped through; a mix of 24, 30 and 60 frames a second.
- **Order:** a clip first, last, in the middle, or all six; one moved, removed or trimmed while it plays or is saved; ten files at once, some of them neither.
- **The first is a clip:** Start moved, which lays and matches everything again; replaced by a picture and back; a sliver; one turned by a phone.
- **Endings:** Loop with a clip first; Once ending on a clip, whose last frame is held; Build in and out of a clip; the empty stop.
- **Settings:** every shape and movement; By light, with the light changing; Strong scaling; Hilbert's lines; Contours; Truchet in a flow; Blocks; the spiral's dot; Recolour at 0 and 50%.
- **Beside a picture:** one that is Sharp, has framings or has a camera; a clip clear in part; Whole with a clip that has another shape.
- **Drawing:** WebGL lost in a crossing, playing and saving; no `VideoEncoder`; the page hidden in a crossing; six players on a phone.
- **Not reachable:** the shelf, which still takes pictures alone, and links, which hold neither.

## Out of scope

Sound; Sharp and a camera for a clip; clips on the shelf; more than six; cutting one clip in two; saving a project; clips at another speed.

## Parts, in order

- [x] **1. Measure the hard pairs.** Two 1080p and two 4K clips with key frames 8 s apart, decoded together, and stepped through. _Check: ms a frame for each. If two at 1080p cannot keep to 33 ms, I stop and bring you the numbers._ Done 2026-12-29: two at 1080p take 6.9 ms a frame with their tiles, and two at 4K 8.7. Stepped through, a pair of frames takes some 330 ms at 1080p and 890 at 4K, with key frames 8 s apart.
- [x] **2. A clip in another's tiles.** `passing.ts`. _Check: criterion 2 in `test/passing.test.ts`, over every shape and scaling, and crossings in `test/movement.test.ts` and `test/staying.test.ts`; seen failing first._ Done 2026-12-29. The crossings are held in `test/looking-chain.test.ts`. With Contours a tile turns no further than it must from frame to frame, or an edge that wavers about upright would jerk it as it crosses.
- [x] **3. What shows when.** `staging.ts`. _Check: criteria 3 and 5 in `test/staging.test.ts`, for Loop, Once and Build._ Done 2026-12-29.
- [x] **4. The engine and the save.** _Check: criteria 1, 4 and 9 in `test/engine.test.ts`, `test/queue.test.ts` and `test/looking-chain.test.ts`, with frames made by hand. I send you a sample video of two clips crossing, for you to judge before the page is built._ Done 2026-12-29, with the reels held in `test/footage.test.ts`, and the samples agreed.
- [x] **5. Adding and playing.** _Check: criteria 4, 6 and 10 in a new `smoke/sequence.spec.ts`, added to `PAGE` in `playwright.config.ts`, with the numbered clips in `smoke/clips/`._ Done 2026-12-29.
- [x] **6. The strip and the panel.** _Check: criteria 7, 8 and 11 there too, by mouse, by keyboard and on a phone. The test that pictures wait while a clip is open is changed to say that they stay._ Done 2026-12-29, with the sums of Start and Length in `test/take.test.ts`.
- [x] **7. The pass.** See below. Done 2026-12-29. Two 1080p clips crossing at 200 across take the worker, 95 times in 100, 10.6 ms a frame for Square, 12.9 for Hilbert and 13.6 for Paint with Contours, with no long task on the page. Against `9ee10a3` the SVGs are the same to the byte and so is every frame given to the encoder, for pictures and for one clip. The encoder itself writes other bytes each time, in both versions, so criterion 1 is held by frames and not by files.

## Verification

- `npm run check` green, and `smoke/draw.spec.ts` on the real graphics card with `DRAW_GPU=1`.
- Criterion 12 timed for Square, Hilbert, and Paint with Contours. Pictures alone and one clip alone timed and compared against `9ee10a3`.
- Bugs put in one at a time, each seen to fail a test: a stale frame; the two clips' frames swapped; footage frozen in a crossing that has some; a decoder not opened again at the end of a loop; Pause for All changing a Length; a removed clip left open.
- One mixed video watched from start to end. The app looked at headless at 1280, 375 and 320, light and dark.
- README and AGENTS.md brought up to date.
- Not held: this project has no fuzzer, look test or mutation tool. Safari, Firefox and clips from a real phone are not in the tests, and would be said to be untried.

## Who builds it

Parts 2 and 3 are specified well enough for Sonnet, if you switch in the model menu. Parts 1 and 4 to 6 need judgement and are worth keeping on Opus. They are built one after another, on a branch of their own. Nothing is committed or pushed without being asked for.
