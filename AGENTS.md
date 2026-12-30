# imgsvg2: working on it

Turns a picture into an SVG of tiles, or a clip into a video of them, in the browser. TypeScript and Vite, with nothing taken in at run time. The README
says what it is; this file says how it is changed.

## Commands

    npm run dev            the page, served by Vite
    npm run check:quick    formatting, types, lint, unit tests
    npm run check          the quick check, then a build and the browser tests against it
    npm run smoke          the build and the browser tests alone
    npm run format         the formatter, writing

On npm 10.9 adding or moving a package can fail with `reading 'edgesOut'`, which is npm's own fault: use
`npx npm@11 install`. `npm ci` works. Playwright is pinned to a version whose browser is already on this machine.

## Layout

- `src/core/` is the thing itself: a picture and settings in, an SVG out. It runs headless, and lint keeps the page and
  `Math.random` out of it.
  - `shapes.ts`: every shape there is to choose, and how each fills a rectangle: its different tiles, and where they go.
  - `tilings.ts`: the shapes that are a patch repeated, as exact geometry. `cover` finds the tiles that show in a rectangle.
  - `endless.ts`: the tilings that never repeat, as kinds of tile and a way to find those about a place. `multigrid.ts` is
    Penrose and eightfold, by de Bruijn's method; `hat.ts` is the hat, by clusters of clusters, from hatviz, whose licence is
    served from `public/`.
  - `blocks.ts`: squares split where the picture differs most from their average, found once for a picture and a detail.
  - `creatures.ts`: what the spiral winds, and Creatures lays flat: a square or a creature, as an outline, its marks and the steps
    that repeat it, cut in or out for the gap in one whole piece. `drawings.ts`: the creatures themselves, as plain numbers.
  - `spiral.ts`: a repeating pattern wound into a centre by the complex exponential, so that one tile does for all, turned and
    scaled; how many go round for the average tile to have an area of 1; and the dot in the middle.
  - `soft.ts`: straight sides bent into curves that still fit, cut for the gap, and held back where it is too wide for them.
  - `truchet.ts`: the lines through a square, and which way to turn it for them to run along a flow.
  - `puzzle.ts`, `words.ts`, `hilbert.ts`, `paint.ts`: the shapes that lay themselves out, on `grid.ts`, a grid of whole cells.
  - `jitter.ts`: how far each tile strays by chance. `flow.ts`: which way tiles lie. Both are put on in `mosaic.ts`, and a
    shape that is `joined` only shrinks, though one that `steers` answers a flow by which tiles it lays. `sort.ts`: a
    quicker sort by size, in exactly the built-in one's order.
  - `outline.ts`: a tile's outline, its inset for the gap, its SVG path and its bounds.
  - `stamp.ts`: a different tile as data, a path or a letter, and the markup of one. What the file and the preview share.
  - `image.ts`: the average colour of any part of a picture, and the grey one the settings are shown on before there is one.
  - `settings.ts`: the settings, their limits, and the link. This is the persisted shape: a key or an id given out is kept.
  - `rebuild.ts`: a second picture from the first's tiles: `croppedLike`, which crops it or keeps it whole, by `frameOn`, `matcher`, which finds a tile for each place and can be left
    at any point, and `rebuilt`, a scene like any other, recoloured as far as is asked: lightness first, all of it by halfway, and with
    it any size that shows it. A tile keeps its `shade`, which is Variance's doing. All the way, the end is the second picture's
    own mosaic. `between` follows its tiles from one rebuilt picture to another. `movement.ts`: the tiles at any
    moment between two, and the `Route` round them all: a whole moment is a picture, and after the last comes the way home, a crossing like any other, with the last one's motion. `own` has the times that are a picture's
    own, read by `pauseOf` and `durationOf` alone; `spansOf` is the whole of it in order, for the strip. With a `build` in it, 1 past the last is a stop with nothing in it, and both ways to and from that are by the first picture's path.
    `lab.ts`: colours by how they look. `mp4.ts`: a video file of one H.264 track, as there is no library for it.
  - `staying.ts`: the calm movements, in which every tile stays in its place. What two pictures have in one place is one tile that changes, and never by
    its outline, which light may change as a picture goes by. Outlines that differ cross over, the old going only once it is covered, and a line goes
    through the thicknesses between, by `thickens.between`. By light is worked out afresh at each moment, as the colours may be moving.
  - `building.ts`: a picture coming from nothing and going to it, by the movement chosen. It goes onwards, never backwards. The calm ones are `staying` with nothing on one side.
    `idle.ts`: what tiles do as they stand. Neither moves a `fixed` tile. A tile on its way says its `luck`, which goes over from
    that of the place it left to the next, or what it does as it stands would jump.
  - `looking.ts`: the picture seen through a `Window` that moves, under tiles that stay where they are: `see` rewrites their colours, sizes,
    thicknesses and turns in place, so `moving`, `flipping` and `building` read a tile at each moment and keep no copy. It is read by
    `smoothSampler`, from a finer copy, and is come to from the still's own colours without a jump. A tile's `laid` says what it was
    laid by, and `spare` holds those the still leaves out, which another part of the picture may bring in.
  - `passing.ts`: a clip going by under tiles that stay where they are. The scene is laid from one frame, and `see` makes its tiles what
    `layMosaic` would have made them for another, but for their order, Blocks' squares and a steered Truchet's lines. `Among` is for one among pictures:
    how far it is recoloured, and turns that never jump from one way up to the other as its tiles cross.
  - `mp4read.ts`: where the frames of an MP4 or a MOV are, for the browser's decoder, and by `readSound` where its sound is. It says nothing of a file it is not sure of.
  - `mixing.ts`: the sound of a video as one piece, 48,000 moments to a second, a slice at a time. The page plays it and the file holds it, so the two cannot differ.
  - `mosaic.ts`: puts them together. `measureMosaic` says how large, `layMosaic` gives a scene of stamps and placed tiles,
    `writeSvg` writes it. `random.ts`: the one source of chance, seeded.
- `src/draw/` draws a scene on a canvas. Lint keeps the page out of it, as it runs in a worker.
  - `engine.ts`: holds the picture and the scene, chooses the renderer, and carries on when WebGL is refused, fails or is lost.
  - `chain.ts`: the first picture and up to five made from its tiles, for the engine. A `Link` is one of those and its match, which
    is kept however the list changes; the chain is what to draw at a moment on the way through them. Only the step on show is made. A
    renderer is shown the stamps of all once, and then only told where the tiles are, by `move`. `looking` on it is the same with each
    picture moving, both of them on the way from one to the other, and the turn from one framing to the next.
  - `framing.ts`: the frames a video can have, and what each keeps of the mosaic. The page uses it too, for the outline.
  - `staging.ts`: all there is to see so long after the start, for the page and the video alike. It gives
    `sights`, how each picture in sight is seen, or one `camera` that goes closer on the tiles. `staged` makes a picture stand for as long
    as its framings take. `camera.ts`: `windowOf` is what either kind of camera sees. `through` is a view closer in on the tiles, which stays
    `within` where the mosaic was, and is `moving`, so that letters and small tiles do not step.
  - `sheet.ts`: a picture as itself, to go over its tiles: what of it shows, by the same `frameOn` as its tiles, what goes round it and what under it.
    `over.ts` lays one over them in WebGL, once small tiles are averaged down, and `canvas.ts` does its own. `staging.ts` says which, and how far, as `over`.
  - `film.ts`: the movement, or a clip, frame by frame, through the browser's `VideoEncoder`. `clipTimeOf` is what of a clip each frame shows.
  - `sound.ts`: decodes only the part of a clip's sound that is used, and encodes the mix as AAC. The encoder's delay is measured once, and `mp4.ts` writes it in an
    edit list, or all sound would come late. When each clip is heard is `soundsOf` in `staging.ts`, from the same spans as what is seen.
  - `footage.ts`: how large a clip's frames are read, 640 at most, and their pixels. `decode.ts`: those of a file by `VideoDecoder`, each
    once and in order. Where it cannot, `handle.ts` asks the page for each with a `step`, which is right but slow. `reelsOf` reads those among pictures:
    one is opened as it comes into sight, closed as it goes, and opened again where the time goes back.
  - A tile's `tip` narrows it as it turns over. Only a moment has one, never a file given out, though `writeSvg` can write it for the tests.
  - `webgl.ts`: every tile in one instanced draw call, from the stamps in `atlas.ts`. `supersample.ts` draws small tiles
    large and averages them down, or the whole mosaic comes out too dark or too light.
  - `canvas.ts`: the same in 2D, where there is no WebGL2 worth having.
  - A clip among pictures is an `Opened` that says `clip`. `staging.ts` says as `footage` which are in sight and the second each shows, for the page and the
    video alike. `chain.ts` sees it through `passing`, and `engine.ts` holds the newest frame of each, read by `likeFirst` exactly as its still was.
- `src/page/` is the page.
  - `main.ts`: the picture and the settings go in, the mosaic, its link and its download come out.
  - `preview.ts`: owns the canvas and the worker, and says where the mosaic is on the screen. `queue.ts`: one request at a
    time, the newest waiting. `draw.worker.ts` and `handle.ts`: the worker's end. `messages.ts`: what passes between them.
  - The page's own thread lays out, draws and writes nothing, or the controls would stick. `#mosaic` is an empty element
    that is sized and scrolled; the canvas sits still behind it.
  - `rebuild.ts`: the Video group, called Rebuild once, as its ids still are: playing, filming and the motion of each picture. What it holds is not in the settings. Recolour
    goes with the view too, so it lays and matches nothing again. The moment goes with the view in `look`, so late frames are dropped as
    late views are. The matches are worked at in slices once changes rest, by asking `finish` until it says 1.
  - `staging.ts`: the rows in it for Build, While still and Camera. `cameras.ts`: the camera of each picture, and that of the tiles, with
    how many framings there can be; it knows nothing of the page. `spot.ts`: the markers, and the box for what a framing takes in.
  - `clip.ts`: a video file as the browser's player reads it: one player to look at, another to step through for a video. `footage.ts`: a `Take`, which is
    a clip and the part of it that is used, and the rows for it. The frame at Start is handed over as a picture is, so all but what moves is as it is for one.
    A clip by itself (`alone` in `rebuild.ts`) plays by its own time and goes by `frame` in the queue. Among pictures it is a stop on the route, whose pause is
    its Length: it goes by `footage`, the newest of each waiting, and its player `follow`s the video's clock. `settle` reads its still again where Start, or
    the size it is wanted at, is another. In the group `data-for` says what is only for pictures, or only where there is a clip.
  - `sound.ts` and `sound.worker.ts`: the files there are to hear, and the worker that reads, mixes and encodes them. A file the reader is not sure of, and all music, is
    decoded whole by `decodeAudioData` on the page, up to `MOST`, and handed over in parts. Only the newest mix is gone on with.
  - `speaker.ts`: plays the mix. The picture eases to the sound by `stepFor`, and the sound is sent to the picture where they are far apart. `goOn` in `rebuild.ts` is the clock of both. A clip
    by itself that is heard goes by it too, by `follow`; one that is silent plays by its own time, by `play`.
  - `music.ts`: the one piece of music, its limits and its rows. Neither it nor a clip's Volume is in the link or on the shelf.
  - `load.ts`: a picture as pixels, and a second copy of up to 2048, `fine`, which is only for moving through: a file is never made from it.
  - `pictures.ts`: which pictures there are, in what order, what is chosen for each, and which is on show. Each has a piece in the strip and a button in
    `#keepers` that keeps it, of which only that of the one on show is seen.
  - `strip.ts`: the strip under the canvas, for two pictures or more: it puts those pieces and the crossings in their places, from `spansOf` in `movement.ts` alone,
    and has the line. It lies outside `#rebuild`, so what is `data-for` pictures does not hide it. `timeline.ts`: its sums, which know nothing of the page.
  - `shelf.ts`: the pictures kept in this browser, in IndexedDB. An entry is a persisted shape too: `readKept` takes every one written so far, and a new
    key has a default there. `kept.ts`: its rows, and the button that keeps a picture. `buttons.ts`: a button with an icon and a name.
  - `controls.ts`: fills the places `index.html` marks: `data-number` is a slider and a box, `data-choice` a few answers all
    on show, `data-menu` a menu. `data-in` is the panel it is in on a phone.
  - `view.ts`: the canvas: fit, zoom, pinch and drag.
  - `style.css`: the design. The interface is neutral, so the only colour is the picture's; what is chosen is filled with the
    ink; one size of type, one height of control, no shadows. Every colour is a token, given for light and for dark.

- `netlify.toml` is how it is built and served at https://imgsvg.ooer.com: every push to `main` goes live. It holds the
  security headers, and `vite.config.ts` reads them from it, so the browser tests run under the live ones. They refuse
  inline scripts and styles, `data:` pictures and every connection, and allow a video only from a file the user chose; what needs one is changed before they are loosened.
- `404.html` is the page for an address with nothing at it. `public/share.png` is the picture a shared link shows.

## Model features

- **A pattern:** `crossTiling` for one made of polygons, `fansTiling` for one with curves. A tile has an area of 1. Add it
  to `TILINGS` and every test, the picker and the link take it up.
- **A tiling that never repeats:** `eightfold`. The average tile has an area of 1. Its tiles come in the same order however far
  is asked for, since each takes its shade from the seed in turn. `test/endless.test.ts` holds each one.
- **A shape that is not a repeated patch:** `puzzle` in `shapes.ts`, with its geometry in a file of its own.
- **A shape whose lines join from tile to tile:** `truchet`: `joined`, with `resized` for thickness and `steered` for a flow.
- **A shape the picture lays out:** `blocks`: it reads `Space.picture`, and is `sized`: a stamp to each size, largest first, and
  each place says its `size`.
- **A shape whose tiles are one tile at many sizes:** `spiral`: each place says its `scale`, over that of its stamp, its `size`, and
  `fixed` for one that nothing moves or scales. Scaling sorts by the setting's scale alone. `finest` says how small the smallest is, or
  the preview draws small ones too dark.
- **A movement:** `swirl` in `movement.ts`: `MOVEMENTS`, `WAYS` for its directions and `SUITS` for what it starts with. Its order runs from 0
  to 1, and a tile must be there by 1. One in which tiles stay put is `flipping`. The controls and the video take it up by themselves.
- **A calm movement, in which tiles stay:** `wash` in `movement.ts`, as for any other, with `StayingId` and `STAYS`, which puts it in the first part of the menu. When
  each sets off is by its way, and what it looks like on the way is `put` in `staying.ts`. Framings and builds take it up by themselves, as does `test/staying.test.ts`.
- **Something else to say of a motion:** `spin`: `Path`, `MOTION_LIMITS` and `pathOf`, or the paths are not made again. What is of the whole video is in `Route`.
- **Something for tiles to do as they stand:** `shimmer` in `idle.ts`: `IDLES`, `PERIODS`, and `idleFor` if lines that are joined can do
  it. It comes round once for each whole phase, and changes only size or colour. `test/idle.test.ts` takes it up by itself.
- **A way for the camera to go:** `drift` in `camera.ts`: `CAMERAS`, and how near and about where at each part of its way, in `windowOf`. Both kinds of camera
  take it up.
- **Something else to choose for each picture, and remember on the shelf:** `sharp`: `Choices` and `readKept` in `shelf.ts`, `PLAIN` in `pictures.ts`, and its control
  in `#this-picture`. `test/shelf.test.ts` holds the entries written before it. `shelf.ts` and `kept.ts` pass each on by name in four places.
- **A time of a picture's own:** `pause`: `Times` in `pictures.ts`. Change it inside `reroute` in `rebuild.ts`, which keeps what plays at its moment and
  tells the shelf; a route is given copies, or the one from before is changed too.
- **Something else to say of how a clip is heard:** `volume`: on `Take` in `footage.ts`, into `score` in `rebuild.ts`, which is all the worker is told. End its change with `hearAgain`, which
  mixes again as it plays, and with `cut`, which calls off a video being saved.
- **A frame for the video:** `tall` in `FRAMES`, in `framing.ts`. Its sides are even, and no more than a level 4.0 encoder takes.
- **Something else to wind:** `FISH` in `drawings.ts`, or `CAT` for one half of which go the other way. Its sides must match in pairs,
  corner to corner, which `test/creatures.test.ts` holds, with where its marks may lie. Add it to `CREATURES` too, and to the lists in that
  test, `test/flat.test.ts`, `smoke/draw.spec.ts` and `smoke/page.spec.ts`. Where shrinking would bring a tail up against a
  neighbour, say `about` where.
- **A pattern made of what the spiral winds:** `standing` in `shapes.ts` turns a creature into a `Tiling`, for `cover` to lay as any
  other. A new creature is taken up by itself. `CREATURES` is all there are, and `MOTIFS` those and the square.
- **A shape that can be softened:** `square`: `softens`, and each tile's `corners`, with any corner of a neighbour that lies along a
  side, as in `bricksTiling`. Add it to the fieldset named Edges, and to the lists in `test/soft.test.ts` and `smoke/page.spec.ts`.
- **An option of one shape:** `tabsize`: `ShapeOptions` and the shape's `options` in `shapes.ts`, then as a setting, in the
  fieldset with that shape's `data-options`, which may name several shapes.
- **A setting:** `shrink`, or `flow` for one with a list. A new one is left out of a link at its default, by `QUIET_KEYS`, and
  draws its chance from a stream of its own, or every link given out changes: `test/plain.test.ts`. It goes
  through `settings.ts`, `mosaic.ts` and `index.html`; one with a list goes in `LISTS` in `controls.ts` too, and one that
  can do nothing with some shape in `IDLE`.

## Test API

`window.imgsvg` (`src/page/api.ts`): `rebuild(moment)` holds the tiles at a moment, 1.5 being halfway from the second picture to the third, `hold(seconds)` holds all there is to see at a time in the video, the camera or the clip included, `film()` is the video,
`drawn()` waits for what was asked for, `svg()` is the file, `pixels(scale)` the scene
as the renderer draws it, `renderer()`, `lost()` and `loseContext(restoreAfter)`. `?draw=webgl` or `?draw=canvas` says which
renderer to start with, and `webgl` then allows one done in software. Playwright runs `page.spec.ts`,
`rebuild.spec.ts`, `shelf.spec.ts`, `clip.spec.ts`, `sequence.spec.ts` and `sound.spec.ts` once with each. `SMOKE_PORT` moves them to another port, where another worktree is at work.
`DRAW_GPU=1 npx playwright test` with `smoke/draw.spec.ts` uses the real graphics card.

The core is called directly. `test/path.ts` reads a written path back, and shares nothing with the code that writes it.

## Edge cases

- **Pictures:** one pixel, very tall or wide, part transparent, turned by EXIF, an SVG, not a picture at all.
- **Settings:** each limit; a gap at half the tile's size; no gap, where tiles overlap by half a pixel to hide seams;
  every scaling; every background; a link with anything in it.
- **Puzzle:** a gap with no room for tabs, one wider than a tab's crook, a picture one piece tall.
- **Tilings that never repeat:** the ends of the longest picture, where the hat could run out; two seeds in a row, which must
  not show the same part; the thin diamond at the widest gap; a flow, in which tiles give up the way they lay.
- **Words:** no letters, markup, accents, wide scripts and emoji, characters that cannot be written in XML.
- **Loose tiles:** each limit; the edges, which need tiles laid outside to stray in; letters, which stand on whole pixels only
  while upright; flat pictures, which have no contours; paint in a flow, whose strokes fan out and can leave slits.
- **Hilbert:** its grid must be even both ways, or the line needs a slanting step; scaling must not take it apart.
- **Truchet:** its two lines must never touch, at any thickness or scaling; an edge exactly level is a way to go, and a flat
  picture is none, where chance decides; past 100 across its lines can be thinner than a pixel, and the file is drawn too light.
- **Blocks:** never more than Square's tiles, even where every square differs alike; a flat picture has only the largest; the edge
  of a cut-out counts as detail; small lie over large. Moving Across finds them again, which with all else on takes a little longer than Hilbert.
- **Spiral:** its centre in a corner; a picture 2 tiles across, where 3 go round; a very long one, whose far tiles are nine times the
  average and show little; the dot, which must leave nothing bare and stay put; no gap at the centre, where half a pixel is much of a
  tile; what shows must be the same whether or not tiles stray, or their shades move.
- **Creatures:** every gap, as a tail can pinch off at one of them alone; no gap, where neighbours meet in no more than an overlap and
  only marks and shades tell them apart; 4 across, where each is bent half round the centre; marks on a background of their own colour; the
  widest gap, where one that curls round a neighbour could touch it. With no gap, a new tile size cuts some 30 outlines at once.
- **Creatures laid flat:** each reaches well past its middle, so one that shows by a foot alone must be laid; in a flow they no longer fit.
  Marks are meant to show the background, so the test for seams leaves them out.
- **Softness:** 0 must write what was always written; a point at 100%, where sides meet like a needle; the widest gap, and the
  waist of the thin diamond, whose sides can pass each other; tiles that bulge in from outside, which come after the rest so that no
  shade moves. Look at every size and gap after changing how it is held back: what goes wrong is a hair wide, and at a few of them.
- **Paint:** strokes lie past the edge, and are the dearest thing to draw: look at the time at the most tiles across.
- **Scale:** `MOST_TILES` is the ceiling, and `across` comes down to keep under it.
- **Rebuild:** two pictures with no colours in common, at 0, 50 and 100% Recolour; the spiral's dot, which changes colour where it stands;
  a second picture of other proportions, or a sliver; either part clear, or all of it, where there are too few tiles or too many;
  shapes whose stamps suit the picture (`suited`), whose tiles change outline halfway; tiles that start outside the picture, which must
  still arrive in time; a change while the match, the movement or the video is under way; Background at None, which is black in a video.
- **Motion:** no pause at all; a tenth of a second to cross; all at once; each direction with tiles that start outside; a change in a pause, in the
  crossing and on the way back; a tile nearly edge on, letters among them; Blocks and Spiral, whose tiles do not pair up in a flip; the dot, which never turns.
- **Tiles that stay:** Blocks, split another way in the next picture; Truchet in a flow; a line of another thickness; tiles stacked by size, whose order goes over from one
  picture's to the other's; a picture clear in part or all through; one of a single brightness, by light; the dot, which only changes colour; a change from one of these to one
  that moves while framings play, as they take 2 seconds to change and 1.3 to turn over.
- **Building:** a large tile whose reach is wide; letters, whose reach is not known; no pause; Spread, Curve and Spin at each limit; Background at None,
  where the stop with nothing in it is all black in a video.
- **While still:** no gap, where a tile that shrinks opens a seam; joined lines, which only shimmer; the shortest video, still a whole number of times
  round; a crossing, through which it goes on.
- **Camera:** the spot in a corner, or outside what a tall frame keeps; the size at which small tiles stop being drawn large; letters, which the 2D
  canvas moves by quarters of a pixel at best; a page zoomed or scrolled while it plays.
- **A picture that moves:** the whole, which is the still to the last tile; one with fewer pixels than there are tiles; part clear, whose tiles come and
  go; Strong scaling, and Hilbert's lines, which grow after they set off; Contours; a crossing with both moving; Recolour at 0%, where later pictures
  have nothing to show; Blocks, which cannot.
- **Framings:** one alone; five, and twelve more in all; two in one place; no pause; one by itself, which turns back to its first; Once, which ends on its last.
- **Several pictures:** the list full, or added to by ten files at once, some not pictures; one clear all through in the middle, where every tile
  shrinks away and grows again; the one on show taken away; Once with no pause, or chosen on the way home; six at 200 across, which take some 10 s to match.
- **The strip:** one picture or a clip, which have none; no pause, still 44px wide; Loop, Once and Build, which have other pieces; an edge at its limit, let go of
  outside, or left by Escape; a picture taken away or added as it is dragged; scrolled by hand while it plays; the first, which stays.
- **Times:** one alone with a pause of its own; All, which clears them; the way home, which has the last one's; a pause of 0 beside one of 5; a new first picture.
- **Whole:** a sliver; one part clear, whose edge is too; an edge of many colours; a sharp one, which must lie where its tiles do; the first, which has none.
- **Sharp:** no pause, where it is never seen; the shortest; Once, which ends on it; framings, between which it is tiles again; one clear in part, under which no tile
  may show; one far finer than the screen; Recolour under 100%, where it still has its own colours; changed while it plays or is filmed; a context lost while it shows.
- **The shelf:** full; a file too large; storage refused, full, or with an entry that is damaged; a pause in it past the limits; two tabs; a very long name; the list full when Add is pressed.
- **Frames:** a sliver in each; tiles that stray, which must not show in the bars; the longest, 90 s and 235 MB.
- **No picture yet:** every setting works and shows; there is nothing to download.
- **A number being typed:** the 1 of 120 is below the least, and must be left alone until it is finished.
- **Clips:** one frame; under half a second; hours long; one that does not say how long it is; frames of uneven length; one cut without being
  written anew, whose file has frames it does not show; turned, or with pixels that are not square; clear in part; a sliver, which the
  decoder refuses; sound alone; cut short. Start near the end; a setting, a picture or another clip while it plays or is saved.
- **Clips among pictures:** first, last, in the middle, or all six; the same file twice; one shorter than its crossings; Start at 0 or Length to the end, where a
  frame is held; two that have to be stepped through; the first replaced by one of other proportions, which reads every still again; one taken away, moved or
  given another Length while it plays or is saved; Loop, whose way home arrives in the first at its Start; Once and Build; Contours; Recolour under 100%; a video
  over two minutes; a page hidden in a crossing.
- **Sound:** a clip with none; mono, six channels, 44.1 kHz; a file only the browser can read, or one over its limits; Volume at 0, with the music too, where the file has no sound track; one clip
  by itself, whose loop is a cut; a browser that cannot write AAC; Cancel while it is mixed; Play pressed before it is; changed again and again as it plays; a page hidden; wireless headphones, which are late.
- **Music:** shorter than a second; Start at its latest; a video given as music; not music at all; over the limits; changed, removed, or still being read while it plays or as a picture is added.
- **Zoom:** a mosaic of 16,000 pixels, a picture of one pixel, a window made smaller while fitted.
- **The preview against the file:** they are drawn by different code from one scene. A new kind of stamp needs both
  renderers and the file, and `smoke/draw.spec.ts` holds them together.
- **Small tiles:** a few pixels each, where part covers add up wrongly. Look at 200 across, not only at 24.
- **WebGL:** refused, failing once started, lost and given back, lost for good, lost while a slider moves.
- **Phone:** 375 and 320 wide, one panel at a time, 44px targets. The zoom buttons are there twice, in the header and, where it
  is narrow, under the canvas; one set is ever on show. A desk's controls are 32px, under AAA's 44.

## Gates

`test/contrast.test.ts` holds the colour tokens to WCAG AAA in both themes. There is no gate for speed
or download size. What to keep to: a redraw under 16 ms at 200 across with WebGL2, and no stall over 50 ms on the page.

## Done, here

A unit test in `test/`, a step in `smoke/page.spec.ts`, `smoke/rebuild.spec.ts`, `smoke/shelf.spec.ts`, `smoke/clip.spec.ts`, `smoke/sequence.spec.ts` or `smoke/sound.spec.ts` that works the control, `npm run check` green, and the shape or
page looked at in a headless browser at a desk's width and a phone's.

## What is not held

- The browser tests run in Chromium alone. Firefox 156 and the WebKit of macOS 26.7, which is Safari's, were worked by hand
  on 2026-12-28: every shape, both renderers, and in Firefox the controls, the download and a pinch. No real phone, iOS
  or SVG editor has been tried.
- Playwright's own WebKit shows nothing of a canvas drawn in a worker, not even a plain one, so its pictures of the
  preview are blank. That is not Safari's doing, nor the page's.
- Safari before 16.4, and any browser without `OffscreenCanvas` in a worker, is told it cannot draw the preview.
- The video is played back in Chromium by a test, and its frames held to the preview's. No player, phone or social site has been tried.
- A clip is tried in Chromium alone, and none from a phone has been. The tests' own browser plays no HEVC, which was tried by hand on
  2026-12-29 in the one with the graphics card. The clips in `smoke/clips/` were made by `ffmpeg`, and each frame says its number.
- Two clips crossing were decoded at 4K by hand on 2026-12-29. No phone has been tried with several clips playing.
- A lost context is only ever forced by a test. A real reset of the graphics card is not tried.
- Sound is held to by where its tones are and how loud, in Chromium alone, and in one file by `ffmpeg`. Nobody but the user has listened. Safari, Firefox, a phone and its silent switch, and
  real headphones are not tried.
- With no gap, Chrome's 2D canvas can leave a quarter of one pixel bare beside a soft tile's point. The file and WebGL do not.
- Words are only seen in this machine's fonts.
- The shelf is tried in Chromium alone. Safari can clear what a site keeps after seven days without a visit, which has not been seen to happen.
- There is no fuzzer, look test, mutation tool, accessibility scan or commit hook.

## How a change lands

Not agreed yet. Nothing is committed, pushed or merged without being asked for.

## Who uses it

Nothing pins it.
