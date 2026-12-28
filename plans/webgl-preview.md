# WebGL2 preview

State: built 2026-12-28, not committed.
Facts hold on `dcaeba1`.

## Context

The preview is an SVG in an `<img>`. Chromium styles thousands of `<use>` with different fills in roughly quadratic
time, so the page freezes. Measured at 200 across (about 30,000 tiles):

|         | SVG `<img>` (now) | Canvas 2D redraw | WebGL2 redraw |
| ------- | ----------------- | ---------------- | ------------- |
| Hexagon | 2,850 ms          | 27 ms            | 2.4 ms        |
| Puzzle  | 570 ms            | 49 ms            | 0.9 ms        |
| Paint   | 3,230 ms          | 138 ms           | 2.8 ms        |

The SVG column was run headless without a GPU, the others on an M4 Pro's GPU, so compare them loosely.

**Outcome:** the preview is drawn by WebGL2 in a worker, by canvas 2D in the same worker where WebGL2 is missing, and
the page's own thread does nothing but the controls. The downloaded SVG does not change by a byte.

## What the user will notice

- No freeze, and zoom stays sharp because each view is drawn afresh.
- WebGL2 tile edges are very slightly softer than the SVG's.
- The file size in the footer appears a moment after a change settles, since the SVG is no longer written on every draw.
- Right-click, "Save image" on the preview no longer gives the SVG. Download does.
- A browser with no `OffscreenCanvas` in workers (Safari before 16.4) is told so in words. No third renderer is built.

## Design

**Core (`src/core/`): one scene, two uses.** `makeMosaic` in `mosaic.ts` splits into:

- `measureMosaic(imageSize, settings)`: `{ width, height, across }`, cheap, so the page can size the view at once.
- `layMosaic(image, settings, sample)`: a `Scene` of size, background, stamps and drawn tiles in drawing order
  (x, y, turn, scale, stamp, colour with alpha). Same code and same order of random draws as today.
- `writeSvg(scene)`: today's text. `makeMosaic` stays as the two together, so its tests stand.

Stamps are functions returning markup today (`Layout.stamps` in `shapes.ts`). They become data:
`{ kind: 'path', d, box, place?, opacity? }` or `{ kind: 'text', letter, family, weight, size, y }`, with one
`stampMarkup(stamp, attributes)` for the SVG and `swatch`. `box` comes from a new `boundsOf(outline)` in `outline.ts`
(exact for lines and arcs, control points for curves); paint uses its known `BOX`. Hilbert's `resized` still adds stamps
late, so stamps are still read last.

**Drawing (`src/draw/`, new; no `document` or `window`, held by lint as the core is):**

- `renderer.ts`: `interface Renderer { show(scene); look(view); dispose() }`; a view is canvas size, scale and offset.
- `canvas.ts`: a `Path2D` per stamp, `fillText` for letters, tiles out of sight skipped.
- `atlas.ts`: draws each stamp once, white, into a texture, at 2 to 4 times its size on screen, padded by 4 px, mipmapped.
  Redrawn only when zoom crosses a power of two.
- `webgl.ts`: one instanced draw call, so order holds across stamps. Premultiplied alpha; clear where there is no background.
- `engine.ts`: picture and settings in, scene kept, renderer chosen. `src/page/draw.worker.ts` only passes messages.

**Page.** `#mosaic` becomes a `div role="img"` with an `aria-label`, sized as the `<img>` is now, so scrolling, dragging
and zooming in `view.ts` stay as they are. A `<canvas aria-hidden>` the size of the frame sits still behind the scroll
and is told where `#mosaic` is on every scroll, zoom and resize, in device pixels. A new `src/page/preview.ts` owns the
worker: one request in flight, the latest waiting, replies numbered so that a late one is dropped.

**Download.** The worker writes the SVG for the settings on show when asked, and once changes have rested 200 ms, for
its size. Both use the same kept result.

**Falling back, in order**

1. WebGL2 with `failIfMajorPerformanceCaveat`, so that software WebGL is passed over.
2. If the context is refused, canvas 2D on the same canvas.
3. If WebGL fails after starting, or a lost context is not back in 2 s, the page swaps in a new canvas (one that has
   been WebGL can never be 2D) and the worker carries on in 2D with the same scene and view.
4. If the worker itself fails, the status line says so.

**Cases the prototype did not cover**

- **Emoji** in words have their own colours. A stamp whose pixels do not come out white is drawn untinted.
- **Many stamps:** Hilbert with scaling can have hundreds. Past 4096 × 4096 (or `MAX_TEXTURE_SIZE`), only stamps in sight go in
  the atlas; if still too big, resolution is halved. Paint at the greatest zoom may therefore be soft.
- **No gap:** softer edges could let the background through. If so, stamps of shapes that tessellate are grown by half a
  screen pixel in the atlas when the gap is 0.
- **Small tiles** (found in part 2): under 12 device px apart, WebGL draws up to 4 times larger and averages down
  (`supersample.ts`), or the whole mosaic comes out up to 12% too dark or too light.
- **Part-transparent pictures:** a tile's alpha multiplies the stamp's own.

## Parts

Built on a branch `webgl-preview`, in a worktree if anyone else's changes are in the checkout. Tests first in each.
Suited to `sonnet` or the `builder` agent, one part at a time. Commits only when the user asks.

- [x] **1. The core gives a scene.** Files: `mosaic.ts`, `shapes.ts`, `outline.ts`, `paint.ts`, `words.ts`, tests.
      _Check:_ SVGs byte for byte the same as `dcaeba1` for all 16 shapes × every scaling × every background × gap 0, 1 and
      widest, from a throwaway script; `boundsOf` against `test/path.ts`; quick check green.
- [x] **2. Both renderers, all 16 shapes.** Files: `src/draw/*`, `eslint.config.js`, `smoke/draw.spec.ts`.
      _Check:_ each drawn beside the browser's own rendering of the SVG, at fit, 100% and 400%, with the edge cases above.
      Canvas is to match almost exactly. WebGL is compared averaged over 4 × 4 px, with a tolerance set from measurements
      and seen to fail when tiles are moved by 1 px. The existing "no background shows between tiles" test passes on both.
      **Stop and ask** if WebGL cannot pass it even with grown stamps.
- [x] **3. The worker and the page.** Files: `draw.worker.ts`, `preview.ts`, `main.ts`, `view.ts`, `index.html`, `style.css`.
      _Check:_ the whole smoke suite, moved to the test API below; 375 and 320 px wide; both themes; an on-screen screenshot
      against the SVG, so that the real canvas is tested and not only a copy.
- [x] **4. Falling back.** _Check:_ refused, failed and lost contexts each end with the right picture; restored within 2 s stays
      WebGL; a dead worker says so.
- [x] **5. The pass.** Full check; speed before and after on hexagon, puzzle, paint, Hilbert and words, on the real GPU, with the
      page's longest stall while dragging Across; looked at moving and still; new tests mutation-checked; `AGENTS.md` and
      `README.md` brought up to date.

## Measured at the end

The longest the page stood still while Across was moved to 200, on an M4 Pro, headless, with a 3000 × 2000 picture. The old
page was given 4 moves and the new one 30. The machine was busy with other work.

|         | Before   | After |
| ------- | -------- | ----- |
| Hexagon | 4,510 ms | 19 ms |
| Puzzle  | 475 ms   | 19 ms |
| Paint   | 4,950 ms | 18 ms |
| Hilbert | 956 ms   | 33 ms |
| Words   | 4,628 ms | 19 ms |

## Test API

The smoke tests read the `<img>`'s source, which goes. `window.imgsvg` gives them `drawn()`, `svg()`, `pixels(scale)`,
`renderer()` and `loseContext()`. `?draw=canvas` or `?draw=webgl` forces a renderer, and `webgl` also allows software WebGL, so
that Playwright runs the suite once for each.

## Verification

1. `npm run check`: unit tests, build, and the browser tests as two Playwright projects, `webgl` and `canvas`.
2. Headless Chromium with `channel: 'chromium'` and `--use-angle=metal` for speed. Confirm the renderer names the GPU first.
3. By hand: `npm run dev`, a large photo, paint at 200 across, zoom and drag, then download and open the SVG.

Goals, not gates, as this project has no speed gate: a redraw under 16 ms at 200 across with WebGL2, and no stall over 50 ms on
the page from dragging a slider.

## Out of scope

- The SVG's own slowness when opened in Chrome. It stays as it is.
- WebGPU, a rendering fallback for browsers without `OffscreenCanvas`, and raising the 16,000 px zoom limit.
- Testing in Safari and Firefox. It stays listed as not held, and matters more now: try both by hand before release.

## Reference

The prototype's working shaders, atlas and timing method are in
`/private/tmp/claude-501/s/226420847780/scratchpad/compare/render.js`. A restart may clear it, so copy it beside the work
first. It handles paths only: no text, alpha, background or context loss.
