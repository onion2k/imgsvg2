# Reusing pictures: a shelf, whole title cards, and sharp ones

State: agreed and built 2026-12-29. On `2e13788` since part 5.

Agreed 2026-12-29. Facts hold on `1e9bfd9`, plus the uncommitted Video work seen that day.

## Context

You want the same image, such as a title card, in several videos. Today every picture is forgotten on reload. An added one is also cropped to the first picture's
proportions, which can cut words off, and is only ever seen in tiles, so small lettering can't be read. You chose a shelf of kept pictures, a choice of proportions
for each picture, and titles that go from tiles to sharp.

**This has to wait for other work.** Another session is building `plans/one-picture-videos.md` in this checkout, uncommitted, at part 2 of 6. It changes most of the
same files and renames this panel Video. Parts 1 and 2 below can be done now, in a worktree of their own. Parts 3 to 6 start once that plan has landed.

## What you get

- **Keep:** a button on each picture in the list, the first among them, so the list shows as soon as one picture is open. Pressed again, it takes the picture off the shelf.
- **Kept pictures:** a small shelf under Add pictures, with a thumbnail and a name for each. Each has three buttons: **Add** puts it last in the list, where Up moves it;
  **Open first** makes it the first picture, leaving the others in the list; **Remove** takes it off the shelf but not out of the video.
- **This picture:** two controls for the picture on show.
  - **Proportions:** Crop, or Whole, which fills the space round it with the average colour of its own edge. Not shown for the first picture, which sets the proportions.
  - **Sharp:** the tiles gather, fade to the real picture while it stands, and fade back before they leave. The first picture can have it too.
- A kept picture remembers its Proportions and Sharp.

To make a series: keep the title, build one video, then swap the other pictures. After a reload, add the title from the shelf.

## Decisions

- **New pictures start at Crop, with Sharp off,** so nothing changes for anyone who touches neither.
- **Fades last 0.3 s each, and never more than a third of the Pause.** With no Pause there is no sharp picture, and a hint says so.
- **Pause is still one time for all pictures.** At the usual 1.2 s a title is fully sharp for only 0.6 s, so a title to be read needs a Pause of about 3 s, for every picture.
  A Pause for each picture would be the natural next step, and is not in this plan.
- **Sharp shows in Play and in the video only.** A still preview and Download SVG stay in tiles, and a hint says so.
- **In a video set to Once, a sharp last picture stays sharp to the end.** A loop starts and ends in tiles, so it closes without a jump.
- **The shelf holds 24 pictures of up to 20 MB each,** kept as the original file so that an SVG stays sharp. Past either limit it says so and keeps nothing.
- **The shelf is this browser's alone.** Nothing is uploaded, and links do not hold it. A browser may clear it: Safari can after seven days without a visit. A line under the shelf says to keep your own copy.

## Acceptance criteria

1. With nothing kept, Crop, and Sharp off: tiles, files, links and video frames are the same as before.
2. A kept picture is there after a reload, with its name, Proportions and Sharp, and can be added or opened first with no file chosen.
3. Keeping the same file twice gives one entry. Removing it from the shelf leaves the video alone, and removing it from the video leaves the shelf alone.
4. Whole shows every edge of the picture, centred and undistorted, in tiles and sharp alike.
5. When fully sharp, the frame matches the picture itself, in both renderers and in the video. It lines up with its tiles to within a pixel, and Fill, Whole and zoom apply to it as to the tiles.
6. Sharpness changes smoothly, is 0 whenever a tile moves, and a loop has no jump.
7. Clear parts of a sharp picture show the background, never leftover tiles.
8. If storage is refused, full or damaged, that is said in plain words, and everything else works.
9. All of it works by keyboard, is named to a screen reader, and fits at 1280, 375 and 320, with 44px targets on a phone.

## Design

- **New `src/page/shelf.ts`:** the store, in IndexedDB: database `imgsvg`, store `kept`, version 1. An entry is `{ id, name, file, thumb, proportions, sharp, kept }`. `id` is the
  SHA-256 of the file's bytes, and `thumb` a small picture made when it is kept. `readKept(value: unknown)` checks each entry and drops what it does not know. It asks
  `navigator.storage.persist()` at the first Keep, and reads again when the tab is returned to, in case another tab changed it.
- **New `src/page/kept.ts`:** the shelf's rows. `pictures.ts` keeps each row's `File`, gains an `add(file, choices)` that shares `readAll`'s queue and limit of six, and gives Keep its place.
  Open first goes through `use()` in `main.ts`.
- **`src/core/rebuild.ts`:** `croppedLike` gains `proportions`. Where the picture goes is worked out by one function, which the sharp picture uses too, so that the two line up.
- **`src/draw/staging.ts`:** `stageAt` says which picture is `over` its tiles, and how far, from 0 to 1. It is there and not in `movement.ts`, as it must know of framings: between two of them the tiles turn over, and a picture is tiles again.
- **`src/page/load.ts`:** nothing more. Pictures that move brought a finer copy of up to 2048 with them, and Sharp uses that.
- **`src/draw/renderer.ts`:** `View` gains `over`, a sheet, how far it covers the tiles, and the window it is seen through, and `sheets`, those to have ready. `sheet.ts` says what of a picture there is
  and what goes round it and under it, for both renderers. It is a true crossfade, so clear parts are right: a constant blend in `over.ts`, after the small tiles are averaged down; `destination-out` then `lighter` in `canvas.ts`.
- **`engine.ts`, `film.ts`, `messages.ts`, `handle.ts`, `preview.ts`:** carry the proportions and the finer pictures by number, 0 being the first. The film asks for the moment and the sharpness
  together. Changing Proportions drops only that picture's crop and match.
- **`src/page/rebuild.ts`:** while playing it now redraws only when the moment changes, so it must also when the sharpness does. `index.html` and `style.css` take the rows and a Keep icon. The existing Fit control, which is the video frame's, keeps its name and ids.
- **Tests** use `hold(seconds)`, which the Video plan adds to `window.imgsvg`.

## Edge cases

- **Pictures:** one pixel; a sliver, Whole; part or all clear, Whole and Sharp; turned by EXIF; an SVG with a small size of its own; an edge of many colours.
- **Shelf:** full; a file over the limit; two tabs; private browsing; a damaged entry; a very long name; the video's list full when Add is pressed; Remove while it is being read.
- **Sharp:** no Pause; the shortest Pause; Once and Loop; all six at once; Recolour under 100%, where it fades to its true colours; the build's empty stop; a moving camera; idle motion.
- **Changes while it works:** Sharp or Proportions changed while playing or filming; the WebGL context lost while sharp.
- **Not reachable:** the shapes and tile settings, as no tile is laid differently except from a Whole picture.

## Performance risk

- Six sharp pictures take up to some 90 MB, by reckoning. Uploading one may drop a frame, so each is sent before play begins. Both are measured, against a 16 ms frame at 200 across.
- Nothing is read from the shelf until the page has drawn. Page load is timed against the parent commit.

## Out of scope

A Pause for each picture; saving whole videos; sharing a shelf between browsers; making title cards from typed words; sharp pictures in the SVG.

## Parts, in order

- [x] **1. Samples to look at.** In scratch: a title going from tiles to sharp and back at three fade lengths, Crop beside Whole, and a mock of the shelf at a desk's width and a phone's. _Check: your word._ Agreed 2026-12-29: the 0.3 s fade, and the shelf as mocked.
- [x] **2. The store,** `shelf.ts`, joined to nothing yet. _Check: `readKept` in a new `test/shelf.test.ts`, with every entry shape written so far; the store itself is proved in part 3, as there is no IndexedDB in the unit tests._
- [x] **3. The shelf on the page.** _Check: criteria 2, 3 and 8 in a new `smoke/shelf.spec.ts`, reloading for real, and added to `PAGE` in `playwright.config.ts`._ Every picture is kept at Crop with Sharp off until parts 4 and 5, which prove that criterion 2 holds for those too.
- [x] **4. Proportions.** _Check: criterion 4 in `test/rebuild.test.ts` and `smoke/rebuild.spec.ts`._
- [x] **5. Sharp.** _Check: criteria 5, 6 and 7 in `test/staging.test.ts`, `test/fallback.test.ts`, `smoke/draw.spec.ts` and frames of a saved video._
- [x] **6. The pass.** `npm run check` green, criteria 1 and 9, drawing tests on the real card, times against the parent commit, deliberate bugs, screenshots at 1280, 375 and 320, a series of two videos made and watched, README and AGENTS.md brought up to date.

There is no fuzzer or look test in this project, so those points are marked as not held. Safari's clearing of storage will not have been tried.

## Who builds it

Parts 1 and 5 are worth keeping on Opus; 2, 3 and 4 suit Sonnet. Once agreed, this is copied to `plans/reusing-pictures.md`. Nothing is committed or pushed without being asked for.
