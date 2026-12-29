/**
 * Both renderers against the browser's own drawing of the file, which is what the download will look like. The harness
 * is bundled from src and run in a blank page, since nothing in the page uses the renderers yet.
 */
import { usual } from '../src/core/movement';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { build } from 'vite';
import { CREATURES, type CreatureName } from '../src/core/creatures';
import { SHAPE_IDS, SHAPES } from '../src/core/shapes';
import type { Case, Figures, Kind, Sharp } from './draw-harness';

/**
 * The suite's own browser has no graphics card, so WebGL is done in software. With DRAW_GPU=1 the whole of this file is
 * run on the machine's card instead.
 */
const card = process.env.DRAW_GPU === '1';
test.use(
  card
    ? { channel: 'chromium', launchOptions: { args: ['--use-angle=metal', '--enable-gpu'] } }
    : { launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } },
);

/** Where the three pictures of a case are seen from, where they move under their tiles. */
const CLOSER = [{ x: 0.3, y: 0.6, nearer: 3 }, { x: 0.8, y: 0.2, nearer: 2 }, { x: 0.5, y: 1, nearer: 5 }]; // prettier-ignore

let bundle = '';
test.beforeAll(async () => {
  const built = await build({
    configFile: false,
    logLevel: 'error',
    build: {
      write: false,
      minify: false,
      lib: {
        entry: fileURLToPath(new URL('./draw-harness.ts', import.meta.url)),
        formats: ['iife'],
        name: 'drawHarness',
      },
    },
  });
  const [first] = Array.isArray(built) ? built : [built];
  bundle = (first as unknown as { output: [{ code: string }] }).output[0].code;
});

const CREATURE_NAMES = Object.keys(CREATURES) as CreatureName[];

const problems: string[] = [];
test.beforeEach(async ({ page }) => {
  problems.length = 0;
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  page.on('pageerror', (error) => problems.push(error.message));
  await page.goto('about:blank');
  await page.addScriptTag({ content: bundle });
});
test.afterEach(() => expect(problems).toEqual([]));

const compare = (page: Page, wanted: Case) => page.evaluate((one) => window.harness.compare(one), wanted);

type Limits = Partial<Record<'block' | 'mean' | 'flat' | 'placed', number>>;

/**
 * How far from the file a drawing may be, by the figures the harness gives. Each limit is over the largest measured
 * across every case here, on SwiftShader and on an M4 Pro (ANGLE Metal), which the run prints; the measured figure is
 * given beside it. A figure does not move from run to run on one of them, so the room left is for other machines.
 *
 * The canvas renderer fills the same outlines as the browser does for the file. What is left is the odd pixel of an
 * edge, which the browser smooths differently when it is drawn inside a picture.
 */
const CANVAS: Required<Limits> = {
  block: 16, // 12.8, a one-pixel picture on the card; 5.9 for most.
  mean: 0.1, // 0.03.
  flat: 1, // 0.
  placed: 0.5, // 0.01.
};
/** Small letters are smoothed a little differently by the two. */
const CANVAS_LETTERS: Required<Limits> = {
  block: 32, // 24.
  mean: 0.6, // 0.41.
  flat: 5, // 4.1, in letters with hardly a pixel wholly inked.
  placed: 0.5, // 0.06.
};
/**
 * WebGL stamps from a picture of each tile, so its edges are softer, and it is compared over squares of 4 by 4 pixels.
 * The faults at the foot of this file are each past one of these: a pixel's shift is past `placed`, two tiles in the
 * wrong order past `block`, and a shade five levels out past `flat`.
 */
const WEBGL: Required<Limits> = {
  block: 40, // 35, small letters.
  mean: 3.6, // 3.2, small letters.
  flat: 2, // 0.5.
  placed: 0.75, // 0.66; a pixel's shift makes it 11 or more.
};
/** The cases WebGL is known to draw further from the file, and why. */
const WEBGL_WORSE: Record<string, Limits> = {
  // Tiles smaller than a pixel: stamped squares cannot cover a pixel as finely as filled outlines do, even drawn large.
  'very tall': { block: 50, mean: 8, placed: 1.1 }, // 42, 6 and 0.92.
  // Letters some 13 pixels high, whose strokes the atlas smooths otherwise than the file's small text is smoothed.
  'small letters': { mean: 4.8 }, // 4.3; with baselines on the wrong pixels it is 5.4, and `block` 57.
  // An emoji's proportions change with the size it is laid out at, and the atlas is not drawn at the size on screen.
  'emoji and a letter': { block: 105, mean: 6 }, // 94 and 5.3.
  'part clear emoji': { block: 55 }, // 46.
  // The browser smooths a turned letter otherwise than an upright one, and the atlas holds only the upright. Each is
  // under what it was while turned letters were wrongly stood on whole pixels: 56, 4.7 and 103.
  'turned letters, near': { block: 52 }, // 48.
  'small turned letters': { mean: 4.2 }, // 3.7.
  'turned emoji and a letter': { block: 95, mean: 5.5 }, // 88 and 5.1.
  'spinning letters': { block: 46 }, // 42.
  // Tiles a pixel or two wide for a frame or so, which the card blurs over their edges. By eye they are the same.
  'flipping letters': { block: 85 }, // 78.
  'flipping all but edge on': { placed: 1.06 }, // 0.97.
  // Marks half a pixel wide, which the browser draws too faint and WebGL a little too strong. Against the file drawn
  // eight times as large and averaged, WebGL is the nearer over the whole picture. Beetles have only two squares of one
  // colour, both beside a mark, to be told `flat` by.
  'part clear flat mantas': { block: 46 }, // 42.
  'part clear flat beetles': { block: 49, flat: 6 }, // 45 and 4.8.
  'small flat beetles': { flat: 13 }, // 11.5.
};

function limitsFor(renderer: Kind, name: string): Required<Limits> {
  if (renderer === 'canvas') return /letter|emoji|words|markup/.test(name) ? CANVAS_LETTERS : CANVAS;
  return { ...WEBGL, ...WEBGL_WORSE[name] };
}

/** Which of the limits the figures are past. */
const past = (figures: Figures, limits: Required<Limits>): string[] =>
  Object.entries(limits)
    .filter(([key, limit]) => figures[key as keyof Limits] > limit)
    .map(([key]) => `${key} ${figures[key as keyof Limits]}`);

function close(figures: Figures, renderer: Kind, what: string): void {
  console.log(`${renderer} ${what}: ${JSON.stringify(figures)}`);
  expect.soft(figures.inked, `${what} has something to compare`).toBeGreaterThan(20);
  expect.soft(past(figures, limitsFor(renderer, what)), what).toEqual([]);
}

const RENDERERS = ['canvas', 'webgl'] as const;
const ZOOMS = ['fit', 1, 4] as const;
const GAPS = [0, 1, 6];
const SCALINGS = ['none', 'soft', 'strong', 'random'] as const;
const BACKGROUNDS = ['black', 'grey', 'white', 'none'] as const;

/** Every shape at every zoom, with the gap, the scaling and the background turned over between them. */
const casesFor = (i: number, renderer: Kind): Case[] =>
  ZOOMS.map((zoom, v) => ({
    renderer,
    zoom,
    settings: {
      shape: SHAPE_IDS[i]!,
      across: 24,
      size: 12,
      gap: GAPS[(i + v) % GAPS.length]!,
      scaling: SCALINGS[(i + v) % SCALINGS.length]!,
      background: BACKGROUNDS[(i + 2 * v) % BACKGROUNDS.length]!,
      text: 'imgsvg',
    },
  }));

const EDGES: [string, Omit<Case, 'renderer'>][] = [
  ['one pixel', { picture: 'dot', settings: { shape: 'hex', across: 8 } }],
  ['one pixel, paint', { picture: 'dot', zoom: 4, settings: { shape: 'paint', across: 4 } }],
  ['very tall', { picture: 'tall', settings: { shape: 'triangle', across: 12 } }],
  ['very tall, near', { picture: 'tall', zoom: 1, settings: { shape: 'puzzle', across: 12, gap: 0 } }],
  ['part clear', { picture: 'alpha', settings: { shape: 'hex', across: 24, background: 'none' } }],
  ['part clear, over white', { picture: 'alpha', zoom: 1, settings: { shape: 'hex', background: 'white', gap: 0 } }],
  ['part clear strokes', { picture: 'alpha', zoom: 1, settings: { shape: 'paint', background: 'none', across: 20 } }],
  ['emoji and a letter', { zoom: 1, settings: { shape: 'words', text: 'A😀', across: 20, size: 24 } }],
  ['part clear emoji', { picture: 'alpha', zoom: 4, settings: { shape: 'words', text: 'A😀', across: 20 } }],
  ['markup and wide letters', { zoom: 4, settings: { shape: 'words', text: '<&漢é', background: 'white' } }],
  ['strokes every way', { zoom: 1, settings: { shape: 'paint', direction: 'random', stroke: 8, across: 20 } }],
  ['great strokes, very near', { zoom: 10, settings: { shape: 'paint', stroke: 8, size: 60, across: 12 } }],
  ['a line of many widths', { settings: { shape: 'hilbert', scaling: 'soft', across: 200 } }],
  ['a great line, near', { zoom: 4, settings: { shape: 'hilbert', scaling: 'soft', across: 200, size: 60 } }],
  [
    'a great line, dragged',
    { zoom: 4, pan: [0.15, 0.8], settings: { shape: 'hilbert', scaling: 'soft', across: 200, size: 60 } },
  ],
  // Both are drawn large and averaged down, being a few pixels to a tile.
  ['small letters', { settings: { shape: 'words', text: 'imgsvg', across: 60, size: 24 } }],
  ['small tiles, part clear', { picture: 'alpha', settings: { shape: 'hex', across: 60, background: 'none' } }],
  ['square corners', { zoom: 1, settings: { shape: 'hilbert', corners: 'square', thickness: 90, gap: 0 } }],
  ['widest gap, smallest tiles', { settings: { shape: 'fans', size: 2, gap: 1, across: 100 } }],
  ['whole numbers of nothing', { zoom: 1, settings: { shape: 'flower', scaling: 'strong', gap: 20, size: 40 } }],
  // Turned, as nothing but a stroke was before tiles could stray.
  ['turned letters', { zoom: 1, settings: { shape: 'words', text: 'imgsvg', twist: 180, across: 20, size: 24 } }],
  ['turned letters, near', { zoom: 4, settings: { shape: 'words', text: 'É<漢g', twist: 180, across: 20 } }],
  ['small turned letters', { settings: { shape: 'words', text: 'imgsvg', twist: 180, across: 60, size: 24 } }],
  ['letters turned a very little', { zoom: 1, settings: { shape: 'words', text: 'imgsvg', twist: 1, across: 20 } }],
  [
    'turned emoji and a letter',
    { zoom: 1, settings: { shape: 'words', text: 'A😀', twist: 90, across: 20, size: 24 } },
  ],
  ['turned hearts', { zoom: 1, settings: { shape: 'heart', scatter: 60, twist: 180, shrink: 50, across: 24 } }],
  ['strokes in a flow', { zoom: 1, settings: { shape: 'paint', flow: 'contours', scatter: 40, across: 20 } }],
  ['loose hats', { zoom: 1, settings: { shape: 'hat', flow: 'swirl', scatter: 30, twist: 20, across: 24 } }],
  ['small thin diamonds', { settings: { shape: 'penrose', size: 2, gap: 1, across: 100 } }],
  ['a maze, near', { zoom: 4, settings: { shape: 'truchet', gap: 0, scaling: 'random', across: 24 } }],
  ['a slanted maze', { zoom: 1, settings: { shape: 'truchet', corners: 'square', thickness: 90, across: 24 } }],
  ['a slanted maze, near', { zoom: 4, settings: { shape: 'truchet', corners: 'square', thickness: 10, across: 24 } }],
  // Finer than this its lines are thinner than a pixel, and the file itself is drawn too light: see the brightness below.
  ['a steered maze', { settings: { shape: 'truchet', flow: 'contours', scaling: 'soft', across: 100 } }],
  ['round blocks', { zoom: 1, settings: { shape: 'blocks', block: 'round', across: 40 } }],
  ['great blocks, near', { zoom: 4, settings: { shape: 'blocks', gap: 0, size: 60, across: 100 } }],
  ['great blocks, very near', { zoom: 10, settings: { shape: 'blocks', block: 'round', size: 60, across: 24 } }],
  ['small blocks', { settings: { shape: 'blocks', scaling: 'soft', across: 100 } }],
  ['part clear blocks', { picture: 'alpha', zoom: 1, settings: { shape: 'blocks', background: 'none', across: 40 } }],
  [
    'loose blocks',
    { zoom: 1, settings: { shape: 'blocks', flow: 'swirl', scatter: 30, twist: 20, shrink: 30, across: 40 } },
  ],
  ['a spiral, near its centre', { zoom: 4, pan: [0.5, 0.5], settings: { shape: 'spiral', across: 24 } }],
  ['a spiral, very near', { zoom: 10, pan: [0.5, 0.5], settings: { shape: 'spiral', size: 60, across: 24 } }],
  ['a small spiral', { settings: { shape: 'spiral', across: 100 } }],
  ['a spiral with no gap', { zoom: 4, settings: { shape: 'spiral', gap: 0, winding: 45, across: 24 } }],
  ['a part clear spiral', { picture: 'alpha', zoom: 1, settings: { shape: 'spiral', background: 'none', across: 24 } }],
  ['a spiral from a corner', { settings: { shape: 'spiral', centrex: 0, centrey: 100, winding: 0, across: 24 } }],
  [
    'a loose spiral',
    { zoom: 1, settings: { shape: 'spiral', flow: 'waves', scatter: 30, twist: 20, shrink: 30, across: 24 } },
  ],
  ...CREATURE_NAMES.flatMap((creature): [string, Omit<Case, 'renderer'>][] => {
    const flat = { shape: 'creatures', creature } as const;
    return [
      [`flat ${creature}, near`, { zoom: 4, settings: { ...flat, across: 24 } }],
      [`flat ${creature}, very near`, { zoom: 10, settings: { ...flat, size: 60, across: 12 } }],
      // Twice as many are half a minute's work for the browser, with no card, as they are in the spiral.
      [`small flat ${creature}`, { settings: { ...flat, across: 50 } }],
      [`flat ${creature} with no gap`, { zoom: 4, settings: { ...flat, gap: 0, across: 24 } }],
      [`flat ${creature} with a wide gap`, { zoom: 1, settings: { ...flat, gap: 6, across: 24 } }],
      [
        `part clear flat ${creature}`,
        { picture: 'alpha', zoom: 1, settings: { ...flat, background: 'none', across: 24 } },
      ],
      [
        `loose flat ${creature}`,
        { zoom: 1, settings: { ...flat, flow: 'waves', scatter: 30, twist: 20, shrink: 30, across: 24 } },
      ],
    ];
  }),
  ...CREATURE_NAMES.flatMap((motif): [string, Omit<Case, 'renderer'>][] => [
    [`${motif}, near the centre`, { zoom: 4, pan: [0.5, 0.5], settings: { shape: 'spiral', motif, across: 24 } }],
    [`${motif}, very near`, { zoom: 10, pan: [0.5, 0.5], settings: { shape: 'spiral', motif, size: 60, across: 24 } }],
    // The file's own drawing of twice as many takes the browser half a minute, with no card.
    [`small ${motif}`, { settings: { shape: 'spiral', motif, across: 50 } }],
    [`${motif} with no gap`, { zoom: 4, settings: { shape: 'spiral', motif, gap: 0, across: 24 } }],
    [`${motif} with a wide gap`, { zoom: 1, settings: { shape: 'spiral', motif, gap: 6, across: 24 } }],
    [
      `part clear ${motif}`,
      { picture: 'alpha', zoom: 1, settings: { shape: 'spiral', motif, background: 'none', across: 24 } },
    ],
    [
      `loose ${motif}`,
      {
        zoom: 1,
        settings: { shape: 'spiral', motif, flow: 'waves', scatter: 30, twist: 20, shrink: 30, across: 24 },
      },
    ],
  ]),
  ['soft squares, near', { zoom: 4, settings: { shape: 'square', soft: 100, across: 24 } }],
  ['soft stones', { zoom: 1, settings: { shape: 'penrose', soft: 100, across: 24 } }],
  ['soft stones, very near', { zoom: 10, settings: { shape: 'penrose', soft: 100, size: 60, gap: 6, across: 12 } }],
  ['soft ribbons with no gap', { zoom: 4, settings: { shape: 'octagon', soft: 100, gap: 0, across: 24 } }],
  ['small soft tiles', { settings: { shape: 'triangle', soft: 100, across: 100 } }],
  ['soft pebbles, held back', { zoom: 1, settings: { shape: 'pentagon', soft: 100, gap: 6, across: 24 } }],
  [
    'loose soft bricks',
    { zoom: 1, settings: { shape: 'bricks', soft: 80, flow: 'swirl', scatter: 30, twist: 20, across: 24 } },
  ],
  ['a loose puzzle', { zoom: 1, settings: { shape: 'puzzle', flow: 'swirl', scatter: 30, twist: 20, across: 24 } }],
];

for (const renderer of RENDERERS) {
  for (let i = 0; i < SHAPE_IDS.length; i++) {
    test(`${renderer} draws ${SHAPE_IDS[i]} as the file is drawn`, async ({ page }) => {
      let compared = 0;
      for (const wanted of casesFor(i, renderer)) {
        close(await compare(page, wanted), renderer, `${SHAPE_IDS[i]} at ${wanted.zoom}`);
        compared++;
      }
      expect(compared).toBe(3);
    });
  }

  // A test to each, since all of them in one take longer than a test is allowed on a busy machine.
  for (const [name, wanted] of EDGES) {
    test(`${renderer} draws ${name} as the file is drawn`, async ({ page }) => {
      // With no card and much else going on, the browser can be most of a minute over the file of small tiles.
      test.setTimeout(90_000);
      close(await compare(page, { ...wanted, renderer }), renderer, name);
    });
  }

  test(`${renderer} leaves no background showing between tiles that touch`, async ({ page }) => {
    const shapes = SHAPE_IDS.filter((id) => SHAPES[id].tessellates);
    let compared = 0;
    for (const shape of shapes) {
      const { darkest } = await page.evaluate(([s, r]) => window.harness.seam(s, r), [shape, renderer] as const);
      console.log(`${renderer} seam ${shape}: ${darkest}`);
      expect.soft(darkest, shape).toBeGreaterThan(250);
      compared++;
    }
    expect(compared).toBe(15);
  });

  test(`${renderer} leaves no background showing between creatures laid flat`, async ({ page }) => {
    for (const creature of CREATURE_NAMES) {
      const wanted = ['creatures', renderer, 0, creature] as const;
      const { darkest } = await page.evaluate((given) => window.harness.seam(...given), wanted);
      console.log(`${renderer} seam ${creature}: ${darkest}`);
      expect.soft(darkest, creature).toBeGreaterThan(250);
    }
  });

  test(`${renderer} leaves no background showing between soft tiles that touch`, async ({ page }) => {
    const shapes = SHAPE_IDS.filter((id) => SHAPES[id].options.includes('soft'));
    expect(shapes).toHaveLength(6);
    for (const shape of shapes) {
      for (const soft of [50, 100]) {
        const wanted = [shape, renderer, soft] as const;
        const { darkest, bare } = await page.evaluate((given) => window.harness.seam(...given), wanted);
        console.log(`${renderer} seam ${shape} at ${soft}%: ${darkest}, ${bare} bare`);
        // Chrome's own canvas leaves a quarter of one pixel bare beside a point, where the file and WebGL have none. With
        // no overlap there are hundreds.
        expect.soft(bare, `${shape} at ${soft}%`).toBeLessThanOrEqual(renderer === 'canvas' ? 1 : 0);
      }
    }
  });

  test(`${renderer} draws one scene after another, and again once made anew`, async ({ page }) => {
    const found = await page.evaluate((r) => window.harness.again(r), renderer);
    expect(found).toHaveLength(3);
    found.forEach((figures, i) => close(figures, renderer, `again ${i}`));
  });
}

/**
 * How bright a mosaic of 30,000 small tiles is as a whole, in steps of 255 of red, the flat picture's being 200. What
 * goes wrong where part covers of a pixel are blended with what is behind them, and do not add up, is that the whole
 * comes out darker, or lighter where the gaps are lost.
 *
 * The file does that too: drawn in a small window, a square mosaic with no gap reads 186 where 200 is the truth, and
 * Chrome thickens small text. So WebGL is judged against the file drawn far larger and averaged, which is how bright
 * the mosaic is, and the canvas renderer against the file at the same size, which it draws the same way.
 */
const BRIGHT = {
  canvas: 1.5, // 0.7.
  webgl: 4, // 2.8, a square mosaic with a gap at 1200; drawn straight to the canvas it is 14 to 20 out.
  // Words are smoothed as letters of their own size are, here and in the file, and not alike.
  words: 11, // 8.9.
};
const WIDTHS = [343, 686, 1200];

for (const [shape, soft, which] of [
  ['hex', 0],
  ['square', 0],
  ['square', 100],
  ['penrose', 100],
  ['puzzle', 0],
  ['heart', 0],
  ['hilbert', 0],
  ['truchet', 0],
  ['blocks', 0],
  ['spiral', 0],
  ['spiral', 0, 'fish'],
  ['spiral', 0, 'birds'],
  ['spiral', 0, 'turtles'],
  ['spiral', 0, 'lizards'],
  ['creatures', 0, 'fish'],
  ['creatures', 0, 'turtles'],
  ['creatures', 0, 'lizards'],
  ['words', 0],
] as const) {
  for (const gap of [0, 1]) {
    test(`${soft ? 'soft ' : ''}${shape}${which ? ` of ${which}` : ''} with a gap of ${gap} is as bright at 200 across as the file`, async ({
      page,
    }) => {
      const found = await page.evaluate(([settings, widths]) => window.harness.brightness(settings, widths), [
        { shape, soft, motif: which, creature: which, gap, across: 200, size: 10, variance: 0 },
        WIDTHS,
      ] as const);
      expect(found.widths).toHaveLength(3);
      expect(found.truth).toBeGreaterThan(20);
      const limit = shape === 'words' ? BRIGHT.words : BRIGHT.webgl;
      for (const { width, file, canvas, webgl } of found.widths) {
        console.log(
          `bright ${shape} ${which ?? ''} gap ${gap} at ${width}: truth ${found.truth} file ${file} canvas ${canvas} webgl ${webgl}`,
        );
        expect.soft(Math.abs(canvas - file), `canvas at ${width}`).toBeLessThanOrEqual(BRIGHT.canvas);
        expect.soft(Math.abs(webgl - found.truth), `webgl at ${width}`).toBeLessThanOrEqual(limit);
      }
    });
  }
}

// Where the average tile is large enough to be drawn as it is, those about the centre are still a pixel or two.
for (const [across, scale, motif = 'square'] of [
  [24, 0.95],
  [24, 1.6],
  [24, 4],
  [100, 1],
  [100, 2],
  [24, 0.95, 'fish'],
  [24, 1.6, 'fish'],
  [100, 1, 'birds'],
  [24, 4, 'birds'],
  [24, 0.95, 'turtles'],
  [24, 1.6, 'mantas'],
  [100, 1, 'lizards'],
  [24, 1.6, 'beetles'],
  [100, 1, 'cats'],
] as const) {
  for (const gap of [0, 1, 3]) {
    test(`the centre of a spiral of ${motif}, ${across} across, with a gap of ${gap} is as bright at ${scale} as the file`, async ({
      page,
    }) => {
      // Wide enough to be mostly tiles, and not the dot.
      const side = Math.round((across === 24 ? 90 : 160) * scale);
      const found = await page.evaluate(([settings, ...rest]) => window.harness.centre(settings, ...rest), [
        { across, motif, gap, size: 13, variance: 0 },
        scale,
        side,
      ] as const);
      console.log(`centre ${motif} ${across} gap ${gap} at ${scale}: ${JSON.stringify(found)}`);
      expect.soft(Math.abs(found.canvas - found.file), 'canvas').toBeLessThanOrEqual(BRIGHT.canvas);
      expect.soft(Math.abs(found.webgl - found.truth), 'webgl').toBeLessThanOrEqual(BRIGHT.webgl);
    });
  }
}

/** Tiles on their way, against a file with them in the same places. */
for (const [name, wanted] of Object.entries<Omit<Case, 'renderer'>>({
  'moving creatures': { settings: { shape: 'creatures', creature: 'lizards', across: 24 }, moment: 0.5 },
  'moving puzzle': { settings: { shape: 'puzzle', across: 20 }, moment: 0.4 },
  'moving spiral': { settings: { shape: 'spiral', across: 20 }, moment: 0.5 },
  'moving line': { settings: { shape: 'hilbert', across: 20, scaling: 'soft' }, moment: 0.5 },
  'moving part clear': {
    settings: { shape: 'penrose', across: 20, background: 'none' },
    picture: 'alpha',
    moment: 0.6,
  },
  'moving on to a third': { settings: { shape: 'puzzle', across: 20 }, moment: 1.5 },
  'flipping on to a third': {
    settings: { shape: 'blocks', across: 24 },
    moment: 1.5,
    motion: { ...usual('flip'), spread: 60 },
  },
  'at a third': { settings: { shape: 'hilbert', across: 20, scaling: 'soft' }, moment: 2 },
  'moved all the way': { settings: { shape: 'blocks', across: 24 }, moment: 1 },
  spinning: {
    settings: { shape: 'triangle', across: 24 },
    moment: 0.4,
    motion: { spin: 2, spread: 100 },
  },
  'spinning letters': {
    settings: { shape: 'words', text: 'Tiles', across: 16 },
    moment: 0.35,
    motion: { spin: 1, spread: 100 },
  },
  'flipping creatures': {
    settings: { shape: 'creatures', creature: 'cats', across: 16 },
    moment: 0.5,
    motion: { ...usual('flip'), spread: 60 },
  },
  'flipping letters': {
    settings: { shape: 'words', text: 'Tiles', across: 16 },
    moment: 0.5,
    motion: { ...usual('flip'), way: 'top-left', spread: 60 },
  },
  'flipping loose tiles': {
    settings: { shape: 'pentagon', across: 20, twist: 90, scatter: 40 },
    moment: 0.5,
    motion: { ...usual('flip'), way: 'out', spread: 80 },
  },
  'flipping small tiles': {
    settings: { shape: 'hex', across: 50 },
    moment: 0.5,
    motion: { ...usual('flip'), way: 'top', spread: 80 },
  },
  'flipping part clear': {
    settings: { shape: 'penrose', across: 20, background: 'none' },
    picture: 'alpha',
    moment: 0.35,
    motion: { ...usual('flip'), way: 'chance', spread: 100 },
  },
  'flipping all but edge on': {
    settings: { shape: 'square', across: 16, gap: 0 },
    moment: 0.49,
    motion: { ...usual('flip'), spread: 100 },
  },
  'going to nothing': { settings: { shape: 'hex', across: 24 }, moment: 2.5, builds: true, motion: usual('sweep') },
  'come to nothing': { settings: { shape: 'hex', across: 24, gap: 3 }, moment: 3, builds: true },
  'coming from nothing': { settings: { shape: 'creatures', across: 20 }, moment: 3.5, builds: true },
  'winding out from nothing': {
    settings: { shape: 'blocks', across: 24 },
    moment: 3.6,
    builds: true,
    motion: usual('swirl'),
  },
  'flipping up from nothing': {
    settings: { shape: 'square', across: 20 },
    moment: 3.5,
    builds: true,
    motion: { ...usual('flip'), spread: 80 },
  },
  rippling: { settings: { shape: 'hex', across: 24 }, idle: 'ripple' },
  breathing: { settings: { shape: 'penrose', across: 20 }, idle: 'breathe' },
  shimmering: { settings: { shape: 'truchet', across: 20 }, idle: 'shimmer' },
  'a close-up': {
    settings: { shape: 'creatures', across: 40 },
    camera: { how: 'back', close: 8, spot: { x: 0.3, y: 0.7 }, part: 0 },
  },
  'a close-up with bars beside it': {
    settings: { shape: 'hex', across: 24 },
    camera: { how: 'drift', close: 2.3, spot: { x: 0.9, y: 0.2 }, part: 0.4 },
    height: 600,
  },
  'a close-up of small tiles with bars beside it': {
    settings: { shape: 'hex', across: 120 },
    camera: { how: 'in', close: 1.5, spot: { x: 0.1, y: 0.2 }, part: 0.6 },
    height: 600,
  },
  'a close-up of a crossing, shimmering': {
    settings: { shape: 'puzzle', across: 40 },
    moment: 0.5,
    idle: 'shimmer',
    camera: { how: 'back', close: 6, spot: { x: 0.5, y: 0.5 }, part: 0.2 },
  },
  'a picture moving under its tiles': {
    settings: { shape: 'hex', across: 40 },
    moment: 0,
    windows: CLOSER,
  },
  'a picture moving, its tiles swelling with the light': {
    settings: { shape: 'circle', across: 30, scaling: 'strong' },
    moment: 0,
    windows: CLOSER,
  },
  'a picture moving, its lines thickening': {
    settings: { shape: 'hilbert', across: 32, scaling: 'strong' },
    moment: 1,
    windows: CLOSER,
  },
  'a crossing between two that move': {
    settings: { shape: 'penrose', across: 24, scaling: 'soft', background: 'none' },
    picture: 'alpha',
    moment: 0.5,
    windows: CLOSER,
  },
  'one that moves going to nothing': {
    settings: { shape: 'circle', across: 24, scaling: 'strong' },
    moment: 2.5,
    builds: true,
    motion: usual('sweep'),
    windows: CLOSER,
  },
  'turning over to another framing': {
    settings: { shape: 'hex', across: 30 },
    moment: 0,
    windows: CLOSER,
    turning: { window: { x: 0.9, y: 0.8, nearer: 6 }, part: 0.5 },
  },
  'fading creatures': {
    settings: { shape: 'creatures', creature: 'cats', across: 16 },
    moment: 0.5,
    motion: usual('fade'),
  },
  'fading squares that are split another way': {
    settings: { shape: 'blocks', across: 24 },
    moment: 0.4,
    motion: usual('fade'),
  },
  'washing over lines that turn': {
    settings: { shape: 'truchet', across: 24, flow: 'contours' },
    moment: 0.5,
    motion: usual('wash'),
  },
  'speckling part clear': {
    settings: { shape: 'penrose', across: 20, background: 'none' },
    picture: 'alpha',
    moment: 0.5,
    motion: usual('speckle'),
  },
  'shrinking small tiles': { settings: { shape: 'hex', across: 50 }, moment: 0.5, motion: usual('shrink') },
  'a line thickening by light': {
    settings: { shape: 'hilbert', across: 20, scaling: 'strong' },
    moment: 0.5,
    motion: usual('light'),
  },
  'fading up from nothing': {
    settings: { shape: 'hex', across: 24 },
    moment: 3.5,
    builds: true,
    motion: usual('fade'),
  },
  'shrinking to nothing': {
    settings: { shape: 'spiral', across: 20 },
    moment: 2.5,
    builds: true,
    motion: usual('shrink'),
  },
  'washing over to another framing': {
    settings: { shape: 'circle', across: 30, scaling: 'soft' },
    moment: 0,
    windows: CLOSER,
    turning: { window: { x: 0.9, y: 0.8, nearer: 6 }, part: 0.5, path: usual('wash') },
  },
  'moving, near': { settings: { shape: 'hex', across: 40, scaling: 'soft' }, zoom: 3, pan: [0.4, 0.6], moment: 0.7 },
})) {
  for (const renderer of RENDERERS) {
    test(`${renderer} draws ${name} as the file is drawn`, async ({ page }) => {
      close(await compare(page, { ...wanted, renderer }), renderer, name);
    });
  }
}

for (const renderer of RENDERERS) {
  test(`${renderer} has letters go smoothly under a camera that moves, and stand as in the file under one that does not`, async ({
    page,
  }) => {
    const sinking = (moving: boolean) =>
      page.evaluate(([kind, how]) => window.harness.sinking(kind, how), [renderer, moving] as const);
    const off = (found: number[]) => Math.max(...found.map((at, i) => Math.abs(at - found[0]! - i / 10)));
    const [moving, standing] = [await sinking(true), await sinking(false)];
    console.log(`${renderer} letters: ${off(moving).toFixed(3)} moving, ${off(standing).toFixed(3)} standing`);
    // The browser's own letters go by quarters of a pixel, which is as fine as it has them.
    expect(off(moving)).toBeLessThan(renderer === 'webgl' ? 0.15 : 0.3);
    expect(off(standing)).toBeGreaterThan(0.5);
  });
}

// The 2D canvas draws every size of tile the same way, so it has no such step to take.
for (const settings of [
  { shape: 'hex', across: 120, gap: 1 },
  { shape: 'square', across: 100, gap: 0, size: 14 },
] as const) {
  test(`webgl pulls back over small tiles without a step in how bright they are: ${settings.shape}`, async ({
    page,
  }) => {
    const reds = await page.evaluate((some) => window.harness.pulling(some, 4, 60), settings);
    const steps = reds.slice(1).map((red, i) => Math.abs(red - reds[i]!));
    console.log(`webgl ${settings.shape} pulling back: ${Math.max(...steps).toFixed(2)} at most, ${reds.map((red) => red.toFixed(1)).join(' ')}`); // prettier-ignore
    expect(Math.max(...steps)).toBeLessThan(1);
  });
}

test('small tiles are still drawn where there is no room to draw them large', async ({ page }) => {
  expect(await page.evaluate(() => window.harness.noRoom())).toBe(0);
});

test('one frame is held to draw large in, and none once zoomed in or done', async ({ page }) => {
  // Held after fitting; still held, and no other made, after dragging; none zoomed in; one again; none once disposed.
  expect(await page.evaluate(() => window.harness.frames())).toEqual([1, 1, 1, 0, 1, 0]);
});

test('a WebGL2 context is what is drawn with, and it is said which', async ({ page }) => {
  const found = await page.evaluate(() => window.harness.card());
  console.log(`WebGL2 renderer: ${found.name}`);
  expect(found.webgl2).toBe(true);
  expect(/swiftshader/i.test(found.name)).toBe(!card);
});

test('a canvas that cannot be WebGL is refused with an Error', async ({ page }) => {
  expect(await page.evaluate(() => window.harness.refused())).toContain('WebGL2');
});

// Only that it is asked for: this headless browser does not count its own software WebGL as a caveat, though the full
// one with its card turned off does.
test('a WebGL done in software can be asked to be refused', async ({ page }) => {
  expect(await page.evaluate(() => window.harness.choosy())).toBe(true);
});

test('the great cases are past what one atlas holds', async ({ page }) => {
  const line = await page.evaluate(() =>
    window.harness.atlas({ shape: 'hilbert', scaling: 'soft', across: 200, size: 60 }, 4),
  );
  expect(line.whole).toBe(false);
  const stroke = await page.evaluate(() => window.harness.atlas({ shape: 'paint', stroke: 8, size: 60 }, 10));
  expect(stroke.resolution).toBeLessThan(stroke.wanted);
});

/** The faults the tolerances must not let through, on cases where each can happen. */
for (const [fault, wanted] of [
  ['shift', { zoom: 1, settings: { shape: 'hex', across: 24 } }],
  ['shift', { zoom: 1, settings: { shape: 'paint', across: 20 } }],
  ['swap', { zoom: 1, settings: { shape: 'hex', across: 24, scaling: 'random' } }],
  ['tint', { zoom: 1, settings: { shape: 'hex', across: 24 } }],
  ['tint', { zoom: 1, settings: { shape: 'paint', across: 20 } }],
] as const) {
  for (const renderer of RENDERERS) {
    test(`${renderer}'s tolerance catches a ${fault} in ${wanted.settings.shape}`, async ({ page }) => {
      close(await compare(page, { ...wanted, renderer }), renderer, `clean ${fault} ${wanted.settings.shape}`);
      const found = await compare(page, { ...wanted, renderer, fault });
      console.log(`${renderer} fault ${fault} ${wanted.settings.shape}: ${JSON.stringify(found)}`);
      expect(past(found, limitsFor(renderer, wanted.settings.shape))).not.toEqual([]);
    });
  }
}

const SHARP: Record<string, Omit<Sharp, 'renderer' | 'part'>> = {
  'of the same proportions': { picture: 'busy' },
  'with more pixels than there is room for': { picture: 'large' },
  'part clear, over a background': { picture: 'alpha' },
  'part clear, over none': { picture: 'alpha', settings: { background: 'none' } },
  'part clear, over tiles drawn large': { picture: 'alpha', settings: { background: 'none', across: 140 } },
  'cropped from a tall one': { picture: 'tall' },
  'whole, and tall': { picture: 'tall', proportions: 'whole' },
  'whole, and square': { picture: 'white', proportions: 'whole', settings: { background: 'black' } },
  'through a window': { picture: 'busy', window: { x: 0.8, y: 0.3, nearer: 3 } },
  'whole, through a window': { picture: 'tall', proportions: 'whole', window: { x: 0.5, y: 0.1, nearer: 2 } },
  'under a camera': { picture: 'busy', camera: { how: 'in', close: 3, spot: { x: 0.2, y: 0.7 }, part: 0.6 } },
  'zoomed in, at a corner': { picture: 'busy', zoom: 3, pan: [0.1, 0.9] },
};
for (const renderer of RENDERERS)
  for (const [name, wanted] of Object.entries(SHARP))
    test(`${renderer} lays a picture over its tiles, some way and all: ${name}`, async ({ page }) => {
      for (const part of [0.35, 1]) {
        const { mean, worst, placed, left } = await page.evaluate((one) => window.harness.sharp(one), { ...wanted, renderer, part }); // prettier-ignore
        console.log(`${renderer} sharp, ${name}, at ${part}: ${mean.toFixed(2)} on average, ${worst.toFixed(1)} at worst, placed ${placed.toFixed(3)}`); // prettier-ignore
        expect(mean).toBeLessThan(1.5);
        // Where it is out by next to nothing, a pixel over can be no worse by chance.
        if (mean > 0.1) expect(placed).toBeLessThan(0.7);
        expect(left).toBe(0);
      }
    });
