# imgsvg2: working on it

Turns a picture into an SVG of tiles, in the browser. TypeScript and Vite, with nothing taken in at run time. The README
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
  - `puzzle.ts`, `words.ts`, `hilbert.ts`, `paint.ts`: the shapes that lay themselves out, on `grid.ts`, a grid of whole cells.
  - `outline.ts`: a tile's outline, its inset for the gap, and its SVG path.
  - `image.ts`: the average colour of any part of a picture, and the picture shown before one is chosen.
  - `settings.ts`: the settings, their limits, and the link. This is the persisted shape: a key or an id given out is kept.
  - `mosaic.ts`: puts them together. `random.ts`: the one source of chance, seeded.
- `src/page/` is the page: it reads the controls and shows what the core returns. Its colours are tokens in `style.css`.

## Model features

- **A pattern:** `crossTiling` for one made of polygons, `fansTiling` for one with curves. A tile has an area of 1. Add it
  to `TILINGS` and every test, the picker and the link take it up.
- **A shape that is not a repeated patch:** `puzzle` in `shapes.ts`, with its geometry in a file of its own.
- **An option of one shape:** `tabsize`: `ShapeOptions` and the shape's `options` in `shapes.ts`, then as a setting, in the
  fieldset with that shape's `data-options`.
- **A setting:** `variance`, through `settings.ts`, `mosaic.ts`, `index.html` and `main.ts`.

## Test API

None is needed yet: the core is called directly, and the page is worked through its controls. `test/path.ts` reads a
written path back, and shares nothing with the code that writes it.

## Edge cases

- **Pictures:** one pixel, very tall or wide, part transparent, turned by EXIF, an SVG, not a picture at all.
- **Settings:** each limit; a gap at half the tile's size; no gap, where tiles overlap by half a pixel to hide seams;
  every scaling; every background; a link with anything in it.
- **Puzzle:** a gap with no room for tabs, one wider than a tab's crook, a picture one piece tall.
- **Words:** no letters, markup, accents, wide scripts and emoji, characters that cannot be written in XML.
- **Hilbert:** its grid must be even both ways, or the line needs a slanting step; scaling must not take it apart.
- **Paint:** strokes lie past the edge, and are the dearest thing to draw: look at the time at the most tiles across.
- **Scale:** `MOST_TILES` is the ceiling, and `across` comes down to keep under it.
- **Phone:** 375 and 320 wide.

## Gates

None yet. There is no budget for speed or download size.

## Done, here

A unit test in `test/`, a step in `smoke/page.spec.ts` that works the control, `npm run check` green, and the shape or
page looked at in a headless browser at a desk's width and a phone's.

## What is not held

- Only Chromium is tested. Safari, Firefox and SVG editors are not.
- Words are only seen in this machine's fonts.
- There is no fuzzer, look test, mutation tool, accessibility scan or commit hook.

## How a change lands

Not agreed yet. Nothing is committed, pushed or merged without being asked for.

## Who uses it

Nothing pins it.
