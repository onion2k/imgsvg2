# imgsvg2

Turns a picture into an SVG of tiled, coloured shapes, in the browser. A new version of
[patterns](https://github.com/onion2k/patterns), the code behind imgsvg.ooer.com.

    npm install
    npm run dev

Choose or drop a picture, pick a shape, set the size, gap, scaling, colour variance and background, and download the
SVG. The settings are kept in the address, so a link or a reload brings them back. The picture never leaves the browser.

## Shapes

Hexagon, triangle, cross, flower, Cairo pentagon, bricks, fans, square, circle, heart, tapestry, cross stitch, puzzle, words,
Hilbert, paint: every shape the first version had.

A puzzle is always whole, with a flat frame, and has a choice of tabs. Words are set in your own text. The letters in the
SVG are text in a common fixed-width font, not outlines, so they look a little different on a computer without it.

Hilbert is one unbroken line through the whole picture, whatever its proportions, with a choice of corners and thickness.
Scaling makes the line thicker and thinner. Paint is overlapping brush strokes, with a choice of direction and length.

## What is different from the first version

- **The tiling is exact.** A pattern is a patch of tiles and two steps to repeat it by. The first version placed each
  shape with its own hand-tuned factors, and several did not fit: the fans' rows were too close, and the crosses,
  flowers and pentagons were only near to locking together.
- **The picture is sampled where each tile lands,** averaged over the tile. The first version stretched the picture by a
  factor per shape first, which put it out of proportion.
- **Tiles run to every edge.** The first version began with half a row and half a column cut off.
- **Every tile has the same area whatever the shape,** so changing shape keeps the level of detail.
- **The gap is the same along every edge,** for every shape.
- **Random is seeded,** so a link gives the same mosaic each time.
- **Small ones:** a variance of 0 works; shades stay in range; black tiles shrink when scaled by brightness, where they
  used to come out full size; transparent parts of a picture stay transparent; values in a link are checked.

The settings in a link are written differently, so links to the first version do not carry over.
