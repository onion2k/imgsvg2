# Sound for the videos

State: built, then parked. Taken out on 2026-12-30, as sound is now the work of Cutup. Videos here are silent. It was all there at `82a09bf`.

Before that: agreed 2026-12-29, being built. Facts hold on `18eb588`.

## Context

Every video the app makes is silent, and the panel says so. You are heading towards a stylised video editor: clips and pictures now share one strip, and sound is the next step agreed on. The aim is a video that keeps the sound of its clips, can have one piece of music under it all, and sounds the same when played in the page as when saved.

## What the user gets

- **Clips keep their sound.** Each has a **Volume**, from 0 to 100%, beside its Start and Length. It starts at 100%.
- **Sound crosses over with the tiles:** one clip fades out as the next fades in, over the same crossing.
- **Add music:** one MP3, M4A, WAV or whatever else the browser reads, under the whole video. It has a **Start**, a **Volume** and a remove button. It works for a video of pictures alone too.
- **Play is heard,** with a **Mute** button beside it that affects only the page, not the file.
- **Save video** has the sound in it, as AAC, which phones and social sites take.
- **A clip with no sound** says so in place of its Volume. "It has no sound" goes, except where it is true.

## Decisions, with my recommendation built in

- **Both clips' sound and music, now.** They share one mixer, so leaving music for later saves little. If you want less, music is part 6 and can be dropped whole.
- **Sound is on by default.** So a clip saved after this has sound, where today it has none.
- **Music that is shorter than the video begins again** from its Start. It fades out over the last second.
- **Where a clip's footage has run out** and its last frame is held, its sound has ended too.
- **If the mix is too loud,** all of it is turned down evenly. It is never clipped.
- **Music is limited to 10 minutes and 50 MB,** as it is held decoded in memory: 10 minutes takes some 230 MB.
- **Left for later:** a waveform in the strip, more than one piece of music, music that starts partway through, voice recording, music dipping under speech, and music on the shelf. It is forgotten when the page is closed, as the clips are.

## Where it stands now: measured

Measured headless on this machine on 2026-12-29, for two minutes of stereo at 48 kHz:

| What                             | Result                                                              |
| -------------------------------- | ------------------------------------------------------------------- |
| Encoding it as AAC in a worker   | 0.27 s in Chrome and Chromium, 0.30 s in WebKit                     |
| Decoding it again                | 0.08 s in Chrome, 0.24 s in WebKit                                  |
| Size at 192 kbit/s               | about 2.9 MB by the bit rate, beside some 100 MB or more of picture |
| Delay the encoder adds in Chrome | 2,111 samples, or 44 ms                                             |

- **The 44 ms has to be written into the file** as an edit list, or sound would come late in every video. `mp4read.ts` already reads such lists.
- **Whole files cannot simply be decoded.** An hour of stereo is 1.4 GB in memory, so only the part that is used is read.
- **Not measured:** WebKit's own delay, which my probe did not find; Firefox, which is not installed for the tests and may have no AAC encoder; a phone; the cost of the mix itself. Part 1 settles the first and the last.

## Acceptance criteria

1. With no sound in it, a video has the same frames and file layout as now, with no sound track. Links and SVGs are the same to the byte.
2. In the saved file, a click in a clip is heard within 10 ms of where its frame is seen: first, in the middle and at the end of a two-minute video.
3. In the page, sound and picture are within 0.1 s of each other. This holds after a change of Length, on the way round a loop, and after the page was hidden.
4. The page plays the same mix that is saved, sample for sample before encoding.
5. In a crossing the two sounds cross at equal power. Nothing jumps at a clip's start or end, at the loop, or where music begins again.
6. The mix never goes past full scale, however many sounds are at 100%.
7. Volume, Start and Length are heard within half a second of being changed, and match no tiles again.
8. A clip whose sound cannot be read still plays and saves. The panel names it and says it will be silent.
9. Where a browser cannot encode AAC, the video is still saved, silent, and the panel says so before Save is pressed.
10. Cancel, a change, or removing a clip or the music stops the work and lets go of its memory.
11. All of it works by keyboard and is named to a screen reader, and fits at 1280, 375 and 320 wide with 44px targets on a phone.
12. The page never stalls for over 50 ms, and saving two minutes takes no more than 3 s longer than it does silent.

## Design

One mix is made for the whole video. The page plays it and the file holds it, so the two cannot differ.

**Core, with no browser in it**

- **`src/core/mixing.ts`** (new): given what each clip and the music are at 48 kHz stereo, and the gains over time, writes the mix in slices. Holds resampling, equal-power crossings, 10 ms ramps at every cut, the music's repeat and the even turning down.
- **`src/core/mp4read.ts`:** also finds the first AAC track, with its samples, setup record and edit list. It must take the older layout of a sound entry that MOV files use. A file it is not sure of gives none, as now.
- **`src/core/mp4.ts`:** `writeMp4` takes an optional sound track: its own `trak`, an edit list for the delay, and sound stored between the frames about every second, so that players need not seek. With none, it writes exactly what it does now.

**Drawing side**

- **`src/draw/staging.ts`:** `soundsOf(route, staging)` says when each clip is heard, from which second and how loud. It is read from the same `spansOf` and `Reel` that the pictures go by.
- **`src/draw/sound.ts`** (new): decodes only the part of a clip that is wanted, by `AudioDecoder`. Encodes the mix by `AudioEncoder`, and finds that browser's delay once by encoding a click and reading it back.
- **`src/draw/film.ts`:** encodes the sound and hands both to `writeMp4`.

**Page**

- **`src/page/sound.worker.ts`** (new): reads and mixes, so neither the page nor the drawing worker waits for it.
- **`src/page/sound.ts`** (new): holds the music, asks for a new mix once changes rest, and plays it through an `AudioContext` begun by the press of Play. Music, and clips the reader is not sure of, go through `decodeAudioData`, up to the limits above.
- **`src/page/rebuild.ts`:** while there is sound, the video's clock is the audio's own, and `Follower` in `clip.ts` keeps the players in step with it as it does now. Players stay muted. With no sound, or Mute on from the start, the clock is as now.
- **`src/page/footage.ts`, `pictures.ts`, `index.html`, `style.css`:** Volume on a `Take`, the music's rows, and Mute.

No dependency or security header changes: files are read directly, and `connect-src 'none'` stays.

## Edge cases

- **Clips:** no sound track; mono, 5.1, 44.1 and 96 kHz; sound shorter or longer than the picture, or starting late; a phone's MOV with two sound tracks; WebM; one clip twice; cut without being written anew; hours long.
- **Way round:** one clip alone, whose loop is a cut; Loop with a clip first; Once; Build, whose empty stop has only music; a crossing longer than the footage on either side; clips with Volume at 0.
- **Music:** shorter than a second; Start near its end; longer than the video; a file that is not sound; a video file given as music; replaced while it plays; over the limits.
- **Playing:** changes one after another; Play pressed before the mix is ready; headphones changed; the page hidden; a browser that holds sound back until a press; a phone's silent switch.
- **Saving:** Cancel while mixing; no AAC encoder; a sound that ends just off a frame.
- **Not reachable:** the shelf, links and SVGs, which hold no sound.

## Out of scope

Everything under "Left for later" above, and sound effects, pitch, speed, and separate fades for each clip.

## Parts, in order

- [x] **1. Measure what is not known.** The encoder's delay in WebKit, the cost of mixing six clips and music for two minutes, and how far a playing `AudioContext` and a player drift apart in two minutes. _Check: figures for each. If criterion 2, 3 or 12 looks out of reach, I stop and bring you the numbers._
- [x] **2. Reading and writing.** `mp4read.ts` and `mp4.ts`. _Check: criterion 1 and the edit list in `test/mp4read.test.ts` and `test/mp4.test.ts`, with files made by `ffmpeg` that say where their clicks are._
- [x] **3. The mix.** `mixing.ts` and `soundsOf`. _Check: criteria 5 and 6 in a new `test/mixing.test.ts` and in `test/staging.test.ts`, for Loop, Once and Build._
- [x] **4. Sound in the saved file.** `sound.ts` and `film.ts`. _Check: criteria 2, 9 and 10. I send you a sample with sound to judge before the page is built._
- [x] **5. Playing it, with Volume and Mute.** _Check: criteria 3, 4, 7, 8 and 12 in a new `smoke/sound.spec.ts`, in both renderers._
- [x] **6. Music.** _Check: its rows, limits and refusals there too, by mouse, by keyboard and on a phone._
- [x] **7. The pass.** See below.

## Verification

- `npm run check` green, and `smoke/draw.spec.ts` on the real graphics card. The new spec is added to `PAGE` in `playwright.config.ts`.
- The saved file's sound is decoded by the browser and by `ffmpeg`, and the clicks are found in both.
- Silent videos compared with `18eb588` by every frame handed to the encoder. The encoder's own bytes vary from save to save.
- Bugs put in one at a time, each seen to fail a test: the delay left out; the crossing linear; a clip's sound frozen at its Start; an old mix played after a change; the home crossing left silent; the music's memory kept once it is removed.
- The app looked at headless at 1280, 375 and 320, light and dark. README and AGENTS.md brought up to date.
- **I cannot listen.** I can measure timing, level and jumps, but how it sounds is yours to judge, from the sample in part 4 and again at the end.
- Untried unless you do it: a real phone, Safari itself, Firefox, and social sites.

## Who builds it

Parts 2 and 3 are specified well enough for Sonnet, if you switch in the model menu. The rest is worth keeping on Opus. They are built in order, on a branch of their own. Nothing is committed or pushed without being asked for.

## As built

- **Part 1, measured 2026-12-29.** The encoder's delay is 2,112 moments in Chromium and in WebKit alike. Seven sounds at once over two minutes take 0.4 s to mix in Chromium and 0.2 s in WebKit. In a minute, a player and an `AudioContext` drifted 5 ms apart at most; two minutes was not run.
- **The sound worker encodes too,** and not the drawing worker as the design has it. Some 3 MB of finished sound is handed over in place of 46 MB of raw.
- **Two minutes saved:** 10.5 s with sound and 10.8 s without. By `ffmpeg`, all 118 clicks were within 0.02 ms of their place, and the page had no long task.
- **A sharp click can come out of the encoder louder than it went in:** 1.15 where the mix had 0.95. The mix itself never goes over.
- **A crossing is 1 s at the least,** so that is what the browser test uses.
- **Mute is a small button with an icon,** as three with words did not fit beside each other in the panel.
- **Playing, measured 2026-12-30** with two clips, 118 s in all, and ten minutes of music, on the graphics card: heard 0.18 s after Play, a change of Volume after 0.19 s, the music read in 0.8 s, and no long task. A clip's player was 53 ms behind the sound at first; it now goes up to a tenth faster until it is in step, and stays within 8 ms.
- **A clip by itself that is heard goes by the sound's clock,** and one that is silent still by its player's own.
- **Silent videos** had the same frames as `18eb588` in five shapes, one frame in ten compared.
- **Bugs put in, each caught:** the delay left out, the crossing linear, a clip's sound frozen, an old mix after a change, the home crossing silent, the music's memory kept, and the sound never sent back into step, for which a test had to be added.
- **Not tried:** Safari itself, Firefox, a phone, real headphones, social sites.
