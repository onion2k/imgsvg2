# A strip of pictures, each with its own times

State: built, then parked. The strip and the times of each picture were taken out on 2026-12-30, as putting a video together is now the work of Cutup. It was all there at `82a09bf`.

Before that: built and landed 2026-12-29, agreed 2026-12-29 and again the same day as reworked for the shelf of kept pictures. The look was chosen the same day. Facts hold on `2fb0b7b`, where the clip work and `866b7fc` are merged.

**What changed in the rework:** Keep moves to This picture, as the strip has no rows for it. Sharp goes by each picture's own pause. A kept picture remembers its pause, which is part 6 and can be left out by itself. Part 0 became the merge of the clip work with `866b7fc`.

## Context

A video goes through up to six pictures, but they are a list of names in a side panel, and one Duration and one Pause serve them all. You cannot see the pacing, or hold one picture for longer than the rest. A Sharp title card shows why that matters: to be read it wants a Pause of about 3 s, which today every other picture then has too. You asked for a strip that shows the sequence, with times for each picture. Clips stay separate, as they are now.

## What the user gets

- **A strip under the canvas,** once there are two or more pictures. It takes the place of the list in the Video panel. On a phone it shows while the Video panel is open.
- **Each picture is a thumbnail, and each crossing a plain piece between two.** Both are wider the longer they last, and say their seconds. The strip follows the video: the way home shows for Loop and not for Once, and the build shows where there is one.
- **Choosing a thumbnail** shows that picture, as choosing a row does now.
- **Choosing a crossing** sets the Motion controls to it.
- **Dragging the right edge** of a picture changes how long it stands; of a crossing, how long it takes. All after it moves along.
- **Dragging a thumbnail** reorders. **Move earlier**, **Move later** and **Remove**, at the end of the strip, do the same for the picture on show.
- **A line moves along the strip** as it plays, and the strip scrolls to keep it in sight.
- **Duration and Pause** in the panel obey the menu that Movement already does, renamed from "Way to" to **For**: All pictures, or one of them. Set for All, a time replaces any that pictures had of their own.
- **Keep moves to This picture,** the group for the picture on show, beside its name and over Proportions and Sharp. It is there with one picture too. The shelf under Add pictures stays as it is, and what is added from it goes last in the strip.
- **A kept picture remembers its own Pause,** with its Proportions and Sharp. So a title card kept at 3 s comes back at 3 s, and the pictures round it keep to theirs.

## Decisions, with my recommendation built in

- **The strip replaces the list,** so that the pictures are in one place.
- **The first picture stays first.** The others are made from its tiles, so moving it would change every picture. It cannot be dragged or removed.
- **A crossing's time belongs to the picture it comes to,** as its motion does. So the way home takes as long as the way to the last picture, and building in and out both take the first picture's time.
- **Widths are a fixed piece plus the time,** not the time alone, or a picture with no pause could not be seen or pressed.
- **Edges and thumbnails are dragged with a mouse or pen only.** By finger the strip scrolls; the buttons and the panel's sliders do the rest, there and by keyboard.
- **Keep is for the picture on show,** so another has to be chosen before it is kept. The other way, a button on each thumbnail, has no room on a picture 44px wide.
- **There is no strip for one picture.** The list shows for one today only so that Keep can be reached, and This picture sees to that.
- **Only a pause of the picture's own is remembered,** and not the common one. Its Duration is not remembered, as that is about the picture before it. A new first picture starts with no times of its own, as it starts with Sharp off, unless it comes from the shelf.
- **The limits stay:** six pictures, crossings of 1 to 10 s, pauses of 0 to 5 s. The longest video is no longer than now.

## Out of scope

Clips in the sequence; more than six pictures; saving a set of pictures; dragging the line to a time; zooming the strip; a separate time for the way home; showing in the strip where a picture is Sharp; undo.

## Acceptance criteria

1. With no picture given its own time, every moment, frame count and video is as now. Links and SVGs are the same to the byte.
2. With any mix of own times, each picture stands, and each crossing takes, exactly what was set; no tile jumps; Loop closes; Once ends on the last picture.
3. A picture with framings stands on each of them for its own pause. A camera on a picture eases over that picture's own crossings in and out.
4. A time changed while playing leaves the tiles at the same moment, going the same way.
5. A picture keeps its own times when it is moved, and loses them only when it is removed or All is set.
6. A drag changes the time by what the pointer moved, in steps of 0.1 s, held to the limits, with the edge staying under the pointer.
7. The line is at the start of a piece exactly when that piece begins, and moves evenly within it.
8. Moving or removing a picture matches no other again. Changing a time matches and lays nothing again. Either calls off a video being saved.
9. Everything the strip does can be done by keyboard and is named to a screen reader. Focus goes somewhere sensible after a move or removal.
10. It fits at 1280, 375 and 320 wide with 44px targets on a phone, and the canvas stays usable. The page never stalls for over 50 ms while it plays or is dragged.
11. With one picture, or a clip, there is no strip. But for where Keep is, the panel works as now. With a clip there is no Keep.
12. A Sharp picture fades by its own pause: over 0.3 s, or a third of that pause where it is shorter. With a pause of its own of 0 it stays in tiles and the hint says so, whatever the common one is.
13. Keep is pressed or not as the picture on show is on the shelf, also after another is chosen, moved, removed, or kept in another tab.
14. A picture kept with its own pause has it after a reload, added or opened first. An entry written before this reads as having none, and the pictures already on a shelf are all still there.

## Design

**Core, `src/core/movement.ts`.** `Route` gains `own?: readonly { duration?: number; pause?: number }[]`, in seconds, the first picture and so on; what is missing is the common time.

- `lapsOf` takes each crossing's time by the picture it goes to: the last picture's for the way home, the first's for both builds.
- `inSightAt` now gives `comes` the lap's own crossing. It must be **the previous lap's**, wrapping round in a loop. This is the likeliest bug.
- New `spansOf(route)`: the stops and crossings in order, each with its start, length and whose time it is, made from `lapsOf`. The last crossing is left out for Once. The strip draws from this alone, so it cannot differ from the video.
- One picture that goes nowhere stands for its pause and duration together, as now.

**`src/draw/staging.ts`.** Three places read `route.pause`, all for framings: `staged`, `sightOf` and `standsFor`. Each reads the picture's own instead, through one helper exported from `movement.ts`. Without framings `standsFor` goes by the laps, so Sharp and its hint follow by themselves. The page and the worker share this code, and `route` is already sent whole, so the engine, film and messages do not change.

**New `src/page/timeline.ts`,** pure and tested without a page, as `view.ts` is:

- where each span lies for a given width: a picture is 44px plus its time, a crossing 20px plus its time;
- a scale that fits the strip to its width, between 24 and 48px a second, and scrolls past that. At 24px the shortest crossing is 44px wide. The scale is held during a drag;
- where the line is at a time, and what time a drag comes to. For a picture with framings the drag is shared among them, so it goes in larger steps.

**`src/page/pictures.ts`** becomes the strip. It keeps its interface, the radios and the reading of files, and `Added` gains its own times.

- Its element sits in `<main class="stage">`, between the canvas and the footer, still with the id `pictures`.
- It is inside the form but outside `#rebuild`, so it must stop its own `input` events, or the form takes its radios for settings.
- `data-for` hides what is only for pictures by a rule under `#rebuild`, which does not reach it there. It has to be hidden for a clip by itself, or it stays under one.
- Only the first crossing in the strip with a given owner has an edge to drag. The way home, or the second build, follows it.
- Pieces are kept and restyled, not made again, so that focus and a drag survive a change.
- Each radio is still named as its row was, such as "2 second.svg", though only the number and seconds are seen.
- `add`, for the shelf, and `room` stay as they are.

**Keep.** `kept.ts` makes one button to a picture, and forgets any that is not in the page (`mark`). So all of them go in a place in `#this-picture`, hidden but for the one on show, and are taken out as their picture is. The heading says which picture it is, as Camera's does.

**`src/page/load.ts`** has `thumbOf` already, 132 pixels on the longer side, for the shelf. The strip's pieces can be far wider, so `loadPicture` also gives one of 480, drawn by the same function from the picture it has just decoded. It is shown from a `blob:` address, which the header allows, and which is let go of as its picture is removed or replaced.

**`src/page/shelf.ts`, `kept.ts` (part 6).** `Choices` gains `pause?: number`. The entry is a persisted shape, so:

- `readKept` takes a number, holds it to the limits, and leaves out anything else. An entry without one reads as before, so the store's version stays 1;
- `keep` and `choose` in `shelf.ts`, and `keeper` and `chosen` in `kept.ts`, each name the choices one by one. All four have to pass it on, and `chosen` must tell a pause that is taken away from one that is not mentioned;
- a drag writes to the store once, as it is let go of, and not at every step;
- `WRITTEN` in `test/shelf.test.ts` keeps version 1 as it is, and gains the new shape.

**`src/page/rebuild.ts`**

- `route()` includes the own times; `reroute` already keeps the moment through `retimed`.
- The menu lists the first picture whenever there are several, as it has a Pause even where nothing comes to it. Movement and Duration are then greyed out.
- The hint for Sharp is worked out again as a time changes, which `moved` does already.
- The playing step moves the line by `elapsed`, with a transform alone.

**`index.html`, `style.css`.** The strip's place, its three buttons and a left and a right arrow icon. Only the tokens there are. The 1.2 s and 3.6 s labels sit on the panel colour and not over a thumbnail, so that contrast holds.

## Edge cases

- **Times:** no pause on one picture alone; the longest beside the shortest; Loop to Once with the line on the way home; Build turned on and off with own times set.
- **The list:** down to one picture and back up, with own times on the first; six; ten files at once; a picture added during a drag; the one being dragged removed by keyboard; a long name.
- **Pictures:** a sliver, one pixel, or clear in part, as thumbnails; a new first picture, which keeps the rest and their times.
- **Drags:** let go outside the window; Escape or a cancelled pointer, which puts back what was; past either limit; with the strip scrolled; while it plays.
- **Sharp:** a last picture in Once, which stays sharp; framings, between which it is tiles again; a pause dragged to 0 and back while it is sharp.
- **The shelf:** the same file twice in the strip, whose Keep is pressed for both; one added while the strip is scrolled, which is brought into sight; the strip full; a pause in the store that is past the limits or no number.
- **Clips:** one opened with pictures there hides the strip and This picture, and a picture opened after brings them back.
- **Not reached:** shapes, renderers and the SVG file, which know nothing of times.

## Parts, in order

- [x] **0. One tree to build on.** The clip work and `866b7fc` are merged, as `2fb0b7b` on `video-in`, with every check green. The strip is built on that, on the branch `timeline-strip`, in a worktree of its own.
- [x] **1. A mock to choose from.** A still page in the scratchpad with the real tokens: the strip at 1280 and 375, light and dark, with two and six pictures. _Stop here until you have chosen._ Chosen: a thumbnail fills its piece, 48px high, with its number and seconds under it; a crossing is a plain piece with the name of its movement, and its seconds under it. The buttons are greyed out for the first picture.
- [x] **2. Own times in the core,** Sharp among them. _Check: criteria 1 to 4 and 12 in `test/movement.test.ts` and `test/staging.test.ts`, seen failing first; the present tests pass unchanged._ Done 2026-12-29: with no times of their own, 74,256 routes give the same frame counts as `2fb0b7b`, and the same moments wherever they were sampled.
- [x] **3. The strip's sums.** _Check: criteria 6 and 7 in a new `test/timeline.test.ts`, every kind of route._ Done 2026-12-29.
- [x] **4. The strip in place of the list,** with choosing, buttons, and the line, and Keep in This picture. _Check: criteria 5, 8, 9, 11 and 13 in `smoke/rebuild.spec.ts` and `smoke/shelf.spec.ts`. Tests that press a button in a row choose its picture first._ Done 2026-12-29. The pieces are laid by a file of their own, `strip.ts`, and on a phone the canvas gives up 88 pixels to the strip. With two pictures and no build there is one motion alone, so a crossing that is pressed only brings Motion into sight, until part 5 lists the first picture too.
- [x] **5. Times in the panel, and dragging.** With them, a fault that is live today: one picture with no build, a single framing and no pause makes a video of 0 seconds, so Play stops with an error and Save video fails. It is to stand for its Duration, as one with no framings does. _Check: criteria 4, 5 and 6 by mouse and by keyboard; a video with uneven times whose frames are held to the preview's._ Done 2026-12-29. One picture with a single framing now stands as long as one with none. A route must be given copies of the own times: given the pictures themselves, the one from before a change was changed with them, and what played jumped.
- [x] **6. A kept picture remembers its pause.** _Check: criterion 14 in `test/shelf.test.ts` and, reloading for real, in `smoke/shelf.spec.ts`._ Done 2026-12-29. A picture by itself that came with a pause of its own goes on having one, and For at All says the common time.
- [x] **7. The pass.** Done 2026-12-29. A fresh review found five faults, all mended with a test: Duration greyed out for All where the first has framings; a drag gone wrong as the strip is laid again; one left held as its picture is taken away; Escape on an edge brought back to where it was; and the shelf written at every step of a drag. With the graphics card, six pictures at 200 across play at 60 frames a second with none over 50 ms, as on `2fb0b7b`. The page's script is 8 KB larger, before it is compressed.

## Verification

- `npm run check` green, in both renderers.
- Deliberate bugs, each seen to fail a test: `comes` from the wrong lap; the way home with the common time; own times left behind when a picture moves; the strip's radios reaching the settings; the scale changing during a drag; Sharp by the common pause; Keep left showing the last picture's; a pause dropped by any one of the four that pass it on.
- The longest stall and the frame time while playing six pictures at 200 across, against the commit it is built on.
- Looked at headless at 1280, 375 and 320, light and dark, still and playing. One uneven video watched through.
- README and AGENTS.md brought up to date. README says that a title's Pause is then that of every picture, which stops being so.
- Not held: there is no fuzzer or look test, and Safari, Firefox and real phones are not in the tests.

## Who builds it

Parts 2, 3 and 6 are specified well enough for Sonnet, if you switch in the model menu. Parts 0, 4 and 5 need judgement or an eye and are worth keeping on Opus. Nothing is committed or pushed without being asked for.
