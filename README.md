# imgsvg2

Turns a picture into an SVG of tiled, coloured shapes, or a video into a moving mosaic of them, in the browser. A new version of
[patterns](https://github.com/onion2k/patterns), the code behind imgsvg.ooer.com.

    npm install
    npm run dev

Pick a shape, set the size, gap, scaling, flow, colour variance, background and randomness, choose or drop a picture, and download the
SVG, in any order: until there is a picture, the settings are shown in grey. The canvas zooms with its buttons, a
pinch on a trackpad or a touch screen, ctrl and the wheel, or `+`, `-` and `0`, and is dragged about. The page is
light or dark as the system is. The settings are kept in the address, so a link or a reload brings them back. The
picture never leaves the browser.

The preview is drawn by WebGL2 in a worker, or by a 2D canvas where there is no WebGL2, so the controls stay quick with
30,000 tiles. The SVG is written only to be downloaded and to say its size. It needs a browser with `OffscreenCanvas`:
Safari 16.4 or later, or any recent Chrome, Edge or Firefox.

It is at https://imgsvg.ooer.com, served by Netlify from `main` as `netlify.toml` says.

## Shapes

Hexagon, triangle, cross, flower, Cairo pentagon, bricks, fans, square, circle, heart, tapestry, cross stitch, puzzle, words,
Hilbert, paint: every shape the first version had. And seven it did not: Penrose, eightfold, hat, Truchet,
blocks, spiral and creatures.

A puzzle is always whole, with a flat frame, and has a choice of tabs. Words are set in your own text. The letters in the
SVG are text in a common fixed-width font, not outlines, so they look a little different on a computer without it.

Hilbert is one unbroken line through the whole picture, whatever its proportions, with a choice of corners and thickness.
Scaling makes the line thicker and thinner. Paint is overlapping brush strokes, with a choice of direction and length.

Blocks are squares or circles of four sizes, small where the picture has detail and large where it has none. There are never more
than Square would have at the same detail, and fewer for a plain picture, so more of the picture is seen for as many tiles.

Spiral is squares that wind into a centre and shrink as they go, as in Escher's whirlpools. The centre goes wherever you set it, and
Winding goes from rings, through a spiral, to an even weave. There are about as many tiles as Square would have, so what the centre
gains in detail the edges lose. They would shrink for ever, so at a tenth of the usual size a plain dot takes over.

In place of squares it can be fish, birds, turtles, manta rays, lizards, beetles or cats. Fish and beetles all go one way. Half of the
others go the other way, as that is how they fit. Winding sends them round the centre, or into it. They fit together exactly, and their
eyes and other marks are cut out, so the background shows through. Where a wide gap would cost them a tail or a leg they shrink whole.

Creatures is the same seven laid flat, all of one size. Fish swim to the right and beetles stand upright. Of the others half
stand upright and half are upside down. Which is shown is chosen apart from what the spiral winds.

Truchet is squares with two lines through each, which join up into a maze of loops, round or slanted. It shares its corners and
thickness with Hilbert. Its lines never touch, so round ones cover at most some three fifths of the picture.

Penrose, eightfold and hat fill the plane without ever repeating. Penrose is fat and thin diamonds that fall into fivefold
stars, and eightfold is squares and diamonds that fall into eight-pointed ones. The hat is a single tile of thirteen sides,
found in 2023 by David Smith, Joseph Samuel Myers, Craig S. Kaplan and Chaim Goodman-Strauss. Shuffle shows another part of
the same tiling, and changing the detail closes in on the middle of the part that is shown.

## Soft edges

Triangle, pentagon, bricks, square, Penrose and eightfold have a Softness. It bends their straight sides until the corners are gone,
and each runs on in a smooth line or comes to a point: squares become wavy scales, pentagons pebbles, and Penrose river stones. The
tiles still fit exactly, and keep their area and their places. Where a wide gap would pinch a thin tile apart, all of them are drawn
only as soft as it allows.

## Loose tiles

Tiles need not sit exactly on their pattern. Position, Turn and Shrink let each stray by chance, up to as far as is set, and
Shuffle has them stray another way. Flow turns them all to lie along something: the edges in the picture, a swirl round
its middle, or waves drawn from the seed. A tile takes the colour of where it lands, so the picture stays as it was.

Hilbert and Truchet only shrink, as their lines would come apart. A flow does steer Truchet, by which way each square is
turned. In paint, the flow takes the place of the direction. Tiles that turn no longer fit together, so the background shows
between them.

## Video

One picture is enough for a video. Play has it fade away and come back, and Save video makes that an MP4 that loops without a jump, 10.45
seconds long unless it is told otherwise. Movement says how. In the calm ones every tile stays in its place: all fade together, or the
colours wash across, or a few change at a time anywhere, or tiles shrink and grow back, or the dark ones go first and the bright last. In
the others they sweep, swirl or scatter, or turn over. Motion says which way they go, how long they take and how long the picture
stands, how many are on their way at once, how far their paths curve, and how often they spin. Set to play once, it starts from nothing and ends on the finished picture.

While a picture stands its tiles can ripple in rings, breathe out of step or shimmer, as strongly as Strength says, and never leave
their places. Hilbert and Truchet only shimmer, as their lines would come apart.

A camera can pull back from a close-up to the whole, push in, or drift across. It moves the picture through tiles that stay where they
are, so that going closer shows more of the picture, with tiles that swell and shrink if Scaling is on. Or it can go closer on the
tiles themselves. With Framings, the tiles show one part of the picture after another, up to five, changing by the calm movement chosen or, with the
others, turning over in a wave. A marker on
the picture says what each goes close to: click, drag it or use the arrow keys. Each picture has a camera of its own. Blocks are laid
out by the picture, so there the camera can only go closer on the tiles.

The video has the picture's own proportions, 1080 pixels on the longer side, or is square, tall or wide: filled, with an outline on the
preview to show what is kept, or with the whole picture between bars. It is made in the browser, and no picture leaves it. None of this
is in the link, and a downloaded SVG stands still.

## A video of your own

A video can be opened in place of a picture. Every setting works on its first frame, and the tiles then stay in their places while
their colours follow it, with their sizes too if Scaling is on, and their turns if Flow is Contours. Start and Length say which part is
used, up to 60 seconds. Play goes over it again and again, Save video makes it an MP4 of 30 frames a second, and
Download SVG saves the frame at Start. Blocks keep the squares of that frame, and only change colour.

It opens whatever the browser plays. An MP4 or a MOV in H.264 or HEVC is saved quickly, a 10 second one in a few seconds. Anything
else, WebM included, is gone through a frame at a time, which can take minutes. No video leaves the browser.

## Clips among pictures

Clips and pictures can go in one video, up to six in all, in any order and with either first. The tiles of one become the next while
its footage still plays. A clip that is added begins a little way in and leaves off a little before its end, by as much as a crossing
takes or a quarter of the clip, so that there is footage for its tiles to leave and arrive by. Start and Length change that, as does
dragging the clip's edge in the strip. Where there is no more footage, its first or last frame is held.

Tiles are matched by the frame at Start, and follow the clip from there. A clip is seen whole, so the camera that moves the picture is
not for it, but the one that goes closer on the tiles is. It cannot be Sharp, or kept on the shelf. A video with a clip in it can be saved up to two minutes long.

## Sound

A clip is heard as it is seen: from its Start, for its Length, and crossing over with the next as their tiles do. Each has a Volume.
Play is heard, and the button beside it mutes the page alone, not the video that is saved, whose sound is AAC.

One piece of music can lie under the whole video, whether that has clips in it or only pictures. It has a Start and a Volume, begins
again where it is shorter than the video, and fades out over the last second. It can be 10 minutes and 50 MB at most. If everything
together is too loud, all of it is turned down evenly. Music, like clips, is forgotten when the page is closed.

A clip with no sound says so, and one whose sound cannot be read is named and stays silent. Where a browser cannot write sound, the
video is saved without it, and the page says so before.

## Several pictures

Up to five more pictures can be made from the tiles of the first. Each tile is used once in a picture, and goes where it suits that one
best, by brightness and then by colour. A picture can be made out from about 36 tiles across. They are in a strip under the canvas, in
the order they are gone through, and choosing one shows it. Each is cropped to the proportions of the first, or with Proportions at Whole is all there, with
the average colour of its edge round it, so that no words are cut off.

Every one looks like the picture that was chosen: each tile starts in the first one's colour and changes to the next one's as it
goes. Recolour says how much of that is done. At 0% the tiles keep their own colours, so an owl made from a parrot is a parrot's reds
and greens, which suits pictures with much in common. At 50% they are as light and dark as the second picture and half way to its colours.

The tiles then go from each picture to the next and home to the first. In the calm movements each changes where it is, and in
a flip it turns over, like a card, to show the next picture on its back. The way to each can have a motion of its own. Build has the last go to nothing
and the first come from it. It can go through them once, and end on the last. Download SVG saves whichever is on show.

In the strip each picture, and each crossing between two, is as wide as it is long, and a line goes along it as the video plays. Drag an
edge with a mouse or a pen to have a picture stand for longer, or a crossing take longer, and drag a picture to have it come sooner or
later. Escape puts back what is being dragged. The sliders and the strip's own buttons do the same by keyboard or by finger. For says
which picture Duration, Pause and the motion are for: a time set for all of them takes the place of any they had of their own. The way
home takes as long as the way to the last. The first picture stays first, as the others are made from its tiles.

A tile goes only where the outline is its own, where there are enough of those to choose from. In a spiral and in blocks it takes the size
of where it lands. Where the first picture has too few tiles, some are used twice, and where it has too many, some are left out.

## Title cards, and pictures used again

Small lettering cannot be read in tiles. With Sharp on, a picture gathers in tiles as any other, fades to the picture itself while it
stands, and goes back into tiles before they leave. Each fade takes 0.3 seconds, or a third of the Pause where that is shorter, so a
title that is to be read wants a Pause of its own of about 3 seconds. It is seen in Play and in a saved
video. The still preview and a downloaded SVG are always tiles.

Keep, beside This picture, puts the one on show on a shelf of kept pictures, with its Proportions, Sharp and any Pause of its own. It is there the next time the
page is opened, to be added to another video or opened first, so one title card does for a whole series. The shelf holds 24 pictures of
up to 20 MB each. It is in that one browser and nowhere else, and a browser may clear it, so keep your own copies too.

## What is different from the first version

- **It does not freeze.** The first version showed the SVG itself, and Chrome takes seconds to style thousands of tiles
  of different colours, during which nothing on the page moves. This one draws the same tiles on a canvas.
- **The tiling is exact.** A pattern is a patch of tiles and two steps to repeat it by. The first version placed each
  shape with its own hand-tuned factors, and several did not fit: the fans' rows were too close, and the crosses,
  flowers and pentagons were only near to locking together.
- **The picture is sampled where each tile lands,** averaged over the tile. The first version stretched the picture by a
  factor per shape first, which put it out of proportion.
- **Tiles run to every edge.** The first version began with half a row and half a column cut off.
- **Tiles have the same area on average whatever the shape,** so changing shape keeps the level of detail. Penrose and
  eightfold have tiles of two sizes. Blocks have four, and are larger on average only where a picture is plain. Those of
  a spiral run from a tenth of the average side to several times it.
- **The gap is the same along every edge,** for every shape but the spiral, where it grows and shrinks with the tiles.
- **Random is seeded,** so a link gives the same mosaic each time.
- **Small ones:** a variance of 0 works; shades stay in range; black tiles shrink when scaled by brightness, where they
  used to come out full size; transparent parts of a picture stay transparent; values in a link are checked.

The page is set in IBM Plex Sans, served with it, under the
[SIL Open Font License](public/ibm-plex-sans-licence.txt). The hat is laid out as in Craig S. Kaplan's
[hatviz](https://github.com/isohedral/hatviz), under its [BSD licence](public/hatviz-licence.txt).

The settings in a link are written differently, so links to the first version do not carry over.
