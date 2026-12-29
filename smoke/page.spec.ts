/**
 * The built page, worked through its controls. It is run once for each renderer, which the test API says it has, and
 * what is drawn and written is read back through the same.
 */
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { chromium, expect, test as base, type Page } from '@playwright/test';
import { makeMosaic } from '../src/core/mosaic';
import { fromLink } from '../src/core/settings';
import type { Kind } from '../src/draw/engine';

const test = base.extend<{ draw: Kind }>({ draw: ['webgl', { option: true }] });

/** The page with these settings, drawn, by the renderer this run is for. */
async function open(page: Page, draw: Kind, settings = ''): Promise<void> {
  await page.goto(`/?draw=${draw}#${settings}`);
  await drawn(page);
  expect(await renderer(page)).toBe(draw);
}

const drawn = (page: Page) => page.evaluate(() => window.imgsvg.drawn());
const renderer = (page: Page) => page.evaluate(() => window.imgsvg.renderer());

/** A picture made in the page: red on the left, blue on the right, twice as wide as it is tall. */
async function pictureFile(page: Page): Promise<Buffer> {
  const url = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 200;
    canvas.height = 100;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#ff0000';
    context.fillRect(0, 0, 100, 100);
    context.fillStyle = '#0000ff';
    context.fillRect(100, 0, 100, 100);
    return canvas.toDataURL('image/png');
  });
  return Buffer.from(url.split(',')[1]!, 'base64');
}

/** The same picture as the page reads it, for working out here what the file should be. */
function halves() {
  const data = new Uint8ClampedArray(200 * 100 * 4);
  for (let i = 0; i < 200 * 100; i++) data.set(i % 200 < 100 ? [255, 0, 0, 255] : [0, 0, 255, 255], i * 4);
  return { width: 200, height: 100, data };
}

/** What is drawn for the mosaic, at its own size, as the colours at some places in it, 0 to 1 each way. */
const painted = (page: Page, places: [number, number][]) =>
  page.evaluate(async (at) => {
    const { width, height, data } = await window.imgsvg.pixels(1);
    return at.map(([x, y]) => {
      const from = (Math.floor(y * height) * width + Math.floor(x * width)) * 4;
      return [...data.slice(from, from + 4)];
    });
  }, places);

/** The SVG of what is on show, as it is written. */
const source = (page: Page) => page.evaluate(() => window.imgsvg.svg());

const slider = (page: Page, name: string) => page.getByRole('slider', { name, exact: true });
const box = (page: Page, name: string) => page.getByRole('spinbutton', { name });

async function choosePicture(page: Page): Promise<void> {
  await page.getByLabel('Choose a picture or video').setInputFiles({
    name: 'halves.png',
    mimeType: 'image/png',
    buffer: await pictureFile(page),
  });
  await expect(page.locator('#picture-name')).toHaveText('halves.png');
}

const problems: string[] = [];
test.beforeEach(({ page }) => {
  problems.length = 0;
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  page.on('pageerror', (error) => problems.push(error.message));
});
test.afterEach(() => expect(problems).toEqual([]));

test('before a picture the settings are shown in grey, and the picture then takes them', async ({ page, draw }) => {
  await open(page, draw);
  await expect(page.getByRole('status')).toHaveText('Shown in grey until there is a picture');
  await expect(page.getByRole('radio', { name: 'Hexagon' })).toBeChecked();
  await expect(page.getByRole('button', { name: 'Download SVG' })).toBeDisabled();
  for (const [red, green, blue] of await painted(page, [[0.2, 0.2], [0.8, 0.7]])) expect([green, blue]).toEqual([red, red]); // prettier-ignore

  await page.getByRole('radio', { name: 'Heart' }).check();
  await slider(page, 'Across').fill('20');
  await choosePicture(page);
  await expect(page.locator('#mosaic')).toHaveAttribute(
    'aria-label',
    'The picture as a mosaic: Heart, 20 tiles across.',
  );
  await expect(page.getByText('Drop a picture or video here')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Download SVG' })).toBeEnabled();
  await expect(page.locator('#picture-size')).toHaveText('200 × 100 px');
});

test('a chosen picture is tiled, in its own colours and proportions, and downloads', async ({ page, draw }) => {
  await open(page, draw, 'across=20&size=10&gap=0&variance=0&shape=pentagon');
  await page.getByLabel('Choose a picture or video').setInputFiles({
    name: 'halves.png',
    mimeType: 'image/png',
    buffer: await pictureFile(page),
  });
  await expect(page.getByRole('status')).toContainText('200 × 100 px');
  expect(await painted(page, [[0.25, 0.5], [0.75, 0.5]])).toEqual([[255, 0, 0, 255], [0, 0, 255, 255]]); // prettier-ignore

  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download SVG' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('imgsvg-pentagon.svg');
  const svg = await readFile(await download.path(), 'utf8');
  expect(svg).toMatch(/^<svg [^>]*viewBox="0 0 200 100"/);
  expect(svg).toContain('#ff0000');
});

test('every shape can be picked, and a reload keeps what was chosen', async ({ page, draw }) => {
  await open(page, draw);
  const shapes = page.locator('#shapes').getByRole('radio');
  await expect(shapes).toHaveCount(23);
  const seen = new Set<string>();
  for (const label of await page.locator('#shapes label').all()) {
    const name = (await label.evaluate((element) => element.lastChild!.textContent))!.trim();
    await label.getByRole('radio').check();
    await expect(page.locator('#mosaic')).toHaveAttribute('aria-label', `The ${name} pattern in grey.`);
    seen.add(await source(page));
  }
  expect(seen.size).toBe(23);

  await page.getByRole('radio', { name: 'Heart' }).check();
  await slider(page, 'Across').fill('30');
  await slider(page, 'Tile size').fill('6');
  await slider(page, 'Gap').fill('3');
  await slider(page, 'Variance').fill('0');
  await page.getByLabel('Scaling').selectOption('random');
  await page.getByRole('radiogroup', { name: 'Background' }).getByRole('radio', { name: 'White' }).check();
  await page.getByRole('button', { name: 'Shuffle' }).click();
  await expect(page).toHaveURL(/shape=heart&across=30&size=6&gap=3&variance=0&scaling=random&background=white&seed=2/);
  const before = await source(page);
  await page.reload();
  await expect.poll(() => source(page)).toBe(before);
  await expect(slider(page, 'Variance')).toHaveValue('0');
});

test('Shuffle shows another part of a tiling that never repeats, and the link brings it back', async ({
  page,
  draw,
}) => {
  await open(page, draw, 'across=12&variance=0');
  const places = async () => new Set((await source(page)).match(/translate\([^)]*\)/g));
  for (const [i, name] of ['Penrose', 'Eightfold', 'Hat'].entries()) {
    await page.getByRole('radio', { name }).check();
    await expect(page.locator('#mosaic')).toHaveAttribute('aria-label', `The ${name} pattern in grey.`);
    const before = await places();
    expect(before.size).toBeGreaterThan(100);
    await page.getByRole('button', { name: 'Shuffle' }).click();
    const shared = async () => [...(await places())].filter((place) => before.has(place)).length;
    await expect.poll(shared, name).toBeLessThan(10);
    const file = await source(page);
    await expect(page).toHaveURL(new RegExp(`seed=${i + 2}`));
    await page.reload();
    await expect.poll(() => source(page), name).toBe(file);
  }
});

test('no background shows between tiles that touch', async ({ page, draw }) => {
  for (const shape of [
    'hex',
    'triangle',
    'cross',
    'flower',
    'pentagon',
    'bricks',
    'fans',
    'square',
    'puzzle',
    'penrose',
    'octagon',
    'hat',
  ]) {
    await page.goto('about:blank');
    await open(page, draw, `across=12&size=11&gap=0&variance=0&shape=${shape}`);
    await page.getByLabel('Choose a picture or video').setInputFiles({
      name: 'white.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"><rect width="50" height="50" fill="#fff"/></svg>',
      ),
    });
    await expect(page.getByRole('status')).toContainText('132 × 132 px');
    const places = Array.from({ length: 132 * 132 }, (_, i): [number, number] => [
      ((i % 132) + 0.5) / 132,
      (Math.floor(i / 132) + 0.5) / 132,
    ]);
    const darkest = Math.min(...(await painted(page, places)).map(([red]) => red!));
    expect(darkest, shape).toBeGreaterThan(250);
  }
});

test('a puzzle has its own options, shown only for a puzzle', async ({ page, draw }) => {
  await open(page, draw);
  await expect(slider(page, 'Tab size')).toBeHidden();
  await page.getByRole('radio', { name: 'Puzzle' }).check();
  const drawn = [await source(page)];
  await slider(page, 'Tab size').fill('10');
  await expect.poll(() => source(page)).not.toBe(drawn[0]);
  drawn.push(await source(page));
  await page.getByRole('radio', { name: 'Regular' }).check();
  await expect.poll(() => source(page)).not.toBe(drawn[1]);
  await expect(page).toHaveURL(/tabs=regular&tabsize=10/);
  await page.getByRole('radio', { name: 'Words' }).check();
  await expect(slider(page, 'Tab size')).toBeHidden();
  await expect(page.getByLabel('Font')).toBeVisible();
});

test('words are set in what is typed, wherever it is typed, and the file is sound', async ({ page, draw }) => {
  await open(page, draw, 'shape=words&across=10&gap=0');
  await choosePicture(page);
  const text = page.getByLabel('Text', { exact: true });
  await text.fill('ad');
  await text.press('ArrowLeft');
  // Typed in the middle: a page that wrote the box again at each key would put the second at the end.
  await page.keyboard.type('<&');
  await expect(text).toHaveValue('a<&d');
  await page.getByLabel('Font').selectOption('typewriter');
  await expect(page).toHaveURL(/text=a%3C%26d&font=typewriter/);
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download SVG' }).click();
  const svg = await readFile(await (await downloading).path(), 'utf8');
  const letters = await page.evaluate((source) => {
    const file = new DOMParser().parseFromString(source, 'image/svg+xml');
    return [...file.querySelectorAll('parsererror, text')].map((element) => element.textContent);
  }, svg);
  expect(letters).toEqual(['A', '<', '&', 'D']);
  await page.reload();
  await expect(text).toHaveValue('a<&d');
});

test('Hilbert and paint each show and use their own options', async ({ page, draw }) => {
  await open(page, draw, 'across=20');
  const changes = async (act: () => Promise<unknown>) => {
    const before = await source(page);
    await act();
    await expect.poll(() => source(page)).not.toBe(before);
  };
  await changes(() => page.getByRole('radio', { name: 'Hilbert' }).check());
  await expect(slider(page, 'Stroke')).toBeHidden();
  await changes(() => page.getByRole('radiogroup', { name: 'Corners' }).getByRole('radio', { name: 'Square' }).check());
  await changes(() => slider(page, 'Thickness').fill('30'));
  await expect(page).toHaveURL(/corners=square&thickness=30/);
  await changes(() => page.getByRole('radio', { name: 'Paint' }).check());
  await expect(slider(page, 'Thickness')).toBeHidden();
  await changes(() => page.getByRole('combobox', { name: 'Direction' }).selectOption('random'));
  await changes(() => slider(page, 'Stroke').fill('8'));
  await expect(page).toHaveURL(/direction=random&stroke=8/);
});

test('Truchet shares its line with Hilbert, and is steered by a flow but not moved', async ({ page, draw }) => {
  await open(page, draw, 'shape=hilbert&across=20&corners=square&thickness=30&scatter=50&twist=40');
  await expect(page.getByRole('radiogroup', { name: 'Corners' })).toHaveCount(1);
  await page.getByRole('radio', { name: 'Truchet' }).check();
  await expect(page.locator('#mosaic')).toHaveAttribute('aria-label', 'The Truchet pattern in grey.');
  await expect(slider(page, 'Thickness')).toHaveValue('30');
  await expect(page.getByRole('radio', { name: 'Square', exact: true }).last()).toBeChecked();
  for (const name of ['Position', 'Turn']) await expect(slider(page, name)).toBeDisabled();
  await expect(page.getByText('The lines are joined')).toBeVisible();
  await expect(menu(page, 'Flow')).toBeEnabled();
  await expect(page.getByText('Hilbert is one line')).toBeHidden();

  const changes = async (act: () => Promise<unknown>) => {
    const before = await source(page);
    await act();
    await expect.poll(() => source(page)).not.toBe(before);
  };
  await changes(() => page.getByRole('radiogroup', { name: 'Corners' }).getByRole('radio', { name: 'Round' }).check());
  await changes(() => slider(page, 'Thickness').fill('80'));
  await changes(() => menu(page, 'Flow').selectOption('swirl'));
  await changes(() => page.getByLabel('Scaling').selectOption('soft'));
  const file = await source(page);
  expect(file).not.toMatch(/rotate|scale\(/);
  await expect(page).toHaveURL(/shape=truchet.*scaling=soft.*corners=round&thickness=80.*flow=swirl/);
  await page.reload();
  await expect.poll(() => source(page)).toBe(file);
});

test('Blocks suit the picture, square or round, and are never more than the squares', async ({ page, draw }) => {
  await open(page, draw, 'shape=square&across=40&size=10&gap=0&variance=0');
  await expect(page.getByRole('radiogroup', { name: 'Block' })).toBeHidden();
  await page.getByLabel('Choose a picture or video').setInputFiles({
    name: 'halves.png',
    mimeType: 'image/png',
    buffer: await pictureFile(page),
  });
  const tiles = async () =>
    Number(/([\d,]+) tiles/.exec(await page.getByRole('status').innerText())?.[1]!.replace(',', ''));
  await expect.poll(tiles).toBe(800);
  await page.getByRole('radio', { name: 'Blocks' }).check();
  await expect(page.getByRole('radiogroup', { name: 'Block' })).toBeVisible();
  // Two flat halves, whose edge lies between two of the largest.
  await expect.poll(tiles).toBe(50);
  const square = await source(page);
  expect(square).not.toMatch(/ A|A\d/);

  await chooseBusy(page);
  await expect.poll(tiles).toBeGreaterThan(400);
  expect(await tiles()).toBeLessThanOrEqual(40 * 27);
  const busy = await source(page);
  await page.getByRole('radiogroup', { name: 'Block' }).getByRole('radio', { name: 'Round' }).check();
  await expect.poll(() => source(page)).not.toBe(busy);
  await expect(page).toHaveURL(/shape=blocks.*block=round/);

  await page.reload();
  await expect(page.getByRole('radiogroup', { name: 'Block' }).getByRole('radio', { name: 'Round' })).toBeChecked();
  await expect(page.locator('#mosaic')).toHaveAttribute('aria-label', 'The Blocks pattern in grey.');
});

test('Spiral winds the tiles into where its sliders say, and keeps that while others are chosen', async ({
  page,
  draw,
}) => {
  await open(page, draw, 'shape=square&across=20');
  await expect(page).toHaveURL(/shape=square/);
  expect(page.url()).not.toMatch(/centre|winding/);
  const sliders = ['Centre across', 'Centre down', 'Winding'].map((name) => slider(page, name));
  for (const one of sliders) await expect(one).toBeHidden();
  const square = await source(page);

  await page.getByRole('radio', { name: 'Spiral' }).check();
  await expect.poll(() => source(page)).toMatch(/scale\(/);
  for (const one of sliders) await expect(one).toBeVisible();
  const files = [square, await source(page)];
  for (const [i, value] of ['20', '70', '0'].entries()) {
    await sliders[i]!.fill(value);
    await expect.poll(() => source(page)).not.toBe(files.at(-1));
    files.push(await source(page));
  }
  expect(new Set(files).size).toBe(5);
  await expect(page).toHaveURL(/shape=spiral.*centrex=20&centrey=70&winding=0/);

  await page.getByRole('radio', { name: 'Square', exact: true }).first().check();
  await expect.poll(() => source(page)).toBe(square);
  for (const one of sliders) await expect(one).toBeHidden();
  await page.getByRole('radio', { name: 'Spiral' }).check();
  await expect.poll(() => source(page)).toBe(files.at(-1));

  // The link is written once changes rest, and is all that a reload has to go by.
  await expect(page).toHaveURL(/shape=spiral/);
  await page.reload();
  await expect(sliders[1]!).toHaveValue('70');
  await expect.poll(() => source(page)).toBe(files.at(-1));
  await expect(page.locator('#mosaic')).toHaveAttribute('aria-label', 'The Spiral pattern in grey.');
});

test('Creatures is of seven, and keeps which while others are chosen', async ({ page, draw }) => {
  await open(page, draw, 'shape=square&across=10');
  const creature = page.getByRole('combobox', { name: 'Creature', exact: true });
  await expect(creature).toBeHidden();
  await page.locator('input[name=shape][value=creatures]').check();
  await expect(creature).toHaveValue('fish');
  await expect(page.locator('#mosaic')).toHaveAttribute('aria-label', 'The Creatures pattern in grey.');
  // Marks are holes, each a path of its own within the tile's.
  const holed = /d="M[^"M]*ZM[^"M]*ZM/;
  await expect.poll(() => source(page)).toMatch(holed);
  const files = [await source(page)];
  const names = ['Fish', 'Birds', 'Turtles', 'Manta rays', 'Lizards', 'Beetles', 'Cats'];
  await expect(creature.getByRole('option')).toHaveText(names);
  for (const name of names.slice(1)) {
    await creature.selectOption({ label: name });
    await expect.poll(() => source(page)).not.toBe(files.at(-1));
    files.push(await source(page));
    expect(files.at(-1)).toMatch(holed);
    // Every one the same size, unlike the spiral's.
    expect(files.at(-1)).not.toMatch(/scale\(/);
  }
  expect(new Set(files).size).toBe(7);
  await expect(page).toHaveURL(/creature=cats/);
  // What the spiral winds is chosen apart from this.
  await page.locator('input[name=shape][value=spiral]').check();
  await expect(creature).toBeHidden();
  await expect(page.getByRole('combobox', { name: 'Tile', exact: true })).toHaveValue('square');
  await page.locator('input[name=shape][value=creatures]').check();
  await expect.poll(() => source(page)).toBe(files.at(-1));
  await expect(page).toHaveURL(/shape=creatures/);
  await page.reload();
  await expect(creature).toHaveValue('cats');
  await expect.poll(() => source(page)).toBe(files.at(-1));
});

test('Spiral is of squares or creatures, and keeps which while others are chosen', async ({ page, draw }) => {
  await open(page, draw, 'shape=spiral&across=10');
  const tile = page.getByRole('combobox', { name: 'Tile', exact: true });
  await expect(tile).toHaveValue('square');
  await expect(tile.getByRole('option')).toHaveCount(8);
  await expect.poll(() => source(page)).toMatch(/scale\(/);
  expect(page.url()).not.toContain('motif');
  const files = [await source(page)];
  for (const [name, id] of [
    ['Fish', 'fish'],
    ['Birds', 'birds'],
    ['Turtles', 'turtles'],
    ['Manta rays', 'mantas'],
    ['Lizards', 'lizards'],
    ['Beetles', 'beetles'],
    ['Cats', 'cats'],
  ] as const) {
    await tile.selectOption({ label: name });
    await expect.poll(() => source(page)).not.toBe(files.at(-1));
    await expect(page).toHaveURL(new RegExp(`motif=${id}`));
    files.push(await source(page));
    // Marks are holes, each a path of its own within the tile's.
    expect(files.at(-1)).toMatch(/d="M[^"M]*ZM[^"M]*ZM/);
  }
  await page.locator('input[name=shape][value=square]').check();
  await expect(tile).toBeHidden();
  await page.locator('input[name=shape][value=spiral]').check();
  await expect.poll(() => source(page)).toBe(files.at(-1));
  await expect(page).toHaveURL(/shape=spiral/);
  await page.reload();
  await expect(tile).toHaveValue('cats');
  await expect.poll(() => source(page)).toBe(files.at(-1));
  await tile.selectOption('square');
  await expect.poll(() => source(page)).toBe(files[0]);
  await expect(page).not.toHaveURL(/motif/);
});

test('Softness bends the sides of the shapes that have it, and is kept for the next', async ({ page, draw }) => {
  await open(page, draw, 'shape=square&across=20');
  await expect(page).toHaveURL(/shape=square/);
  expect(page.url()).not.toContain('soft');
  await expect(slider(page, 'Softness')).toHaveValue('0');
  const straight = await source(page);
  expect(straight).not.toMatch(/d="[^"]*C/);

  await slider(page, 'Softness').fill('60');
  await expect.poll(() => source(page)).toMatch(/d="[^"]*C/);
  await expect(page).toHaveURL(/soft=60/);
  const soft = await source(page);
  await slider(page, 'Softness').focus();
  await page.keyboard.press('ArrowRight');
  await expect(box(page, 'Softness, as a number')).toHaveValue('61');
  await box(page, 'Softness, as a number').fill('60');
  await expect.poll(() => source(page)).toBe(soft);

  const having = [];
  for (const shape of await page.locator('input[name=shape]').all()) {
    await shape.check();
    if (await slider(page, 'Softness').isVisible()) having.push(await shape.getAttribute('value'));
  }
  expect(having.sort()).toEqual(['bricks', 'octagon', 'penrose', 'pentagon', 'square', 'triangle']);
  await page.getByRole('radio', { name: 'Square', exact: true }).first().check();
  await expect(slider(page, 'Softness')).toHaveValue('60');
  await expect.poll(() => source(page)).toBe(soft);
  await expect(page).toHaveURL(/shape=square/);
  await page.reload();
  await expect(slider(page, 'Softness')).toHaveValue('60');
  await expect.poll(() => source(page)).toBe(soft);

  await slider(page, 'Softness').fill('0');
  await expect.poll(() => source(page)).toBe(straight);
  await expect(page).not.toHaveURL(/soft/);
});

const menu = (page: Page, name: string) => page.getByRole('combobox', { name, exact: true });

test('tiles are loosened with their sliders, boxes and the keyboard, and a reload keeps it', async ({ page, draw }) => {
  await open(page, draw, 'shape=square&across=20');
  await choosePicture(page);
  let before = await source(page);
  const changed = async () => {
    await expect.poll(() => source(page)).not.toBe(before);
    before = await source(page);
  };
  expect(before).not.toContain('rotate');
  await slider(page, 'Position').fill('30');
  await changed();
  await box(page, 'Turn, as a number').fill('45');
  await changed();
  expect(before).toContain('rotate(');
  await slider(page, 'Shrink').focus();
  await page.keyboard.press('ArrowRight');
  await changed();
  expect(before).toContain('scale(');
  await menu(page, 'Flow').selectOption('Contours');
  await changed();
  await expect(page).toHaveURL(/scatter=30&twist=45&shrink=1&flow=contours/);
  // What the controls say, the core itself makes of the same link and picture.
  const link = new URL(page.url()).hash;
  expect(makeMosaic(halves(), fromLink(link)).svg).toBe(before);
  await page.getByRole('button', { name: 'Shuffle' }).click();
  await changed();
  await page.reload();
  await expect(slider(page, 'Position')).toHaveValue('30');
  await expect(slider(page, 'Turn')).toHaveValue('45');
  await expect(menu(page, 'Flow')).toHaveValue('contours');
  await box(page, 'Shrink, as a number').fill('99');
  await expect(slider(page, 'Shrink')).toHaveValue('70');
});

test('a joined line cannot be loosened but for its thickness, and says why', async ({ page, draw }) => {
  await open(page, draw, 'shape=square&across=20&scatter=30&twist=40&flow=waves');
  const held = [slider(page, 'Position'), box(page, 'Position'), slider(page, 'Turn'), box(page, 'Turn'), menu(page, 'Flow')]; // prettier-ignore
  const hints = page.getByText(/Hilbert is one line|The lines are joined/);
  for (const control of held) await expect(control).toBeEnabled();
  await expect(hints).toHaveCount(2);
  for (const hint of await hints.all()) await expect(hint).toBeHidden();
  await page.getByRole('radio', { name: 'Hilbert' }).check();
  for (const control of held) await expect(control).toBeDisabled();
  for (const hint of await hints.all()) await expect(hint).toBeVisible();
  await drawn(page);
  const before = await source(page);
  expect(before).not.toContain('rotate');
  await slider(page, 'Shrink').fill('60');
  await expect.poll(() => source(page)).not.toBe(before);
  // They are only set aside.
  await page.locator('#shapes').getByRole('radio', { name: 'Square' }).check();
  for (const control of held) await expect(control).toBeEnabled();
  await expect(slider(page, 'Position')).toHaveValue('30');
  await expect.poll(() => source(page)).toContain('rotate');
});

test('a flow takes the place of the direction of the paint', async ({ page, draw }) => {
  await open(page, draw, 'shape=paint&across=20&direction=slant');
  await expect(menu(page, 'Direction')).toBeEnabled();
  await expect(page.getByText('The flow sets the direction')).toBeHidden();
  const before = await source(page);
  await menu(page, 'Flow').selectOption('Swirl');
  await expect.poll(() => source(page)).not.toBe(before);
  await expect(menu(page, 'Direction')).toBeDisabled();
  await expect(page.getByText('The flow sets the direction')).toBeVisible();
  await menu(page, 'Flow').selectOption('None');
  await expect(menu(page, 'Direction')).toBeEnabled();
  await expect(menu(page, 'Direction')).toHaveValue('slant');
  await expect.poll(() => source(page)).toBe(before);
});

test('strokes in a flow leave no slits of bare canvas between them', async ({ page, draw }) => {
  for (const flow of ['contours', 'waves']) {
    // On the grey picture, no part of which is near to the black behind it.
    await open(page, draw, `shape=paint&across=60&flow=${flow}&background=black`);
    const bare = await page.evaluate(async () => {
      const { data } = await window.imgsvg.pixels(1);
      let dark = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i]! < 30) dark++;
      return dark / (data.length / 4);
    });
    // As loosely placed as strokes are without a flow, some 0.00015 of it is.
    expect(bare, flow).toBeLessThan(0.00006);
  }
});

for (const width of [375, 320]) {
  test(`tiles are loosened on a phone ${width} wide`, async ({ page, draw }) => {
    await page.setViewportSize({ width, height: 740 });
    await open(page, draw, 'shape=hilbert&across=20');
    await page.getByRole('button', { name: 'Layout' }).click();
    await slider(page, 'Shrink').scrollIntoViewIfNeeded();
    await slider(page, 'Shrink').fill('50');
    await menu(page, 'Flow').scrollIntoViewIfNeeded();
    await expect(menu(page, 'Flow')).toBeInViewport({ ratio: 1 });
    await expect(menu(page, 'Flow')).toBeDisabled();
    for (const name of ['Position', 'Turn', 'Shrink']) {
      const { height } = (await box(page, name).locator('..').boundingBox())!;
      expect(height).toBeGreaterThanOrEqual(44);
    }
    await expect(page).toHaveURL(/shrink=50/);
  });
}

test('a brush stroke is laid about its own middle', async ({ page, draw }) => {
  await open(page, draw, 'shape=paint&across=4&size=20&gap=0&seed=3');
  const off = await page.evaluate(async () => {
    const holder = document.createElement('div');
    holder.innerHTML = await window.imgsvg.svg();
    document.body.append(holder);
    // The browser's own measure of the stroke, which is drawn from a path nothing here can read.
    const box = holder.querySelector<SVGGElement>('#t0')!.getBBox();
    holder.remove();
    return [box.x + box.width / 2, box.y + box.height / 2, box.width];
  });
  expect(off[0]).toBeCloseTo(0, 1);
  expect(off[1]).toBeCloseTo(0, 1);
  expect(off[2]).toBeCloseTo(120, 0);
});

test('making the tiles smaller brings the gap down with them', async ({ page, draw }) => {
  await open(page, draw, 'size=20&gap=10');
  await slider(page, 'Tile size').fill('6');
  await expect(slider(page, 'Gap')).toHaveValue('3');
});

test('a picture can be dropped on the page', async ({ page, draw }) => {
  await open(page, draw, 'across=20&size=10&gap=0');
  const base64 = (await pictureFile(page)).toString('base64');
  const transfer = await page.evaluateHandle((data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const dropped = new DataTransfer();
    dropped.items.add(new File([bytes], 'halves.png', { type: 'image/png' }));
    return dropped;
  }, base64);
  await page.dispatchEvent('body', 'dragover', { dataTransfer: transfer });
  await expect(page.getByText('Drop the file to use it')).toBeVisible();
  await page.dispatchEvent('body', 'drop', { dataTransfer: transfer });
  await expect(page.getByText('Drop the file to use it')).toBeHidden();
  await expect(page.getByRole('status')).toContainText('200 × 100 px');
});

test('a file that is not a picture is refused, and the last mosaic stays', async ({ page, draw }) => {
  await open(page, draw);
  const shown = async () => [await source(page), await page.locator('#mosaic').getAttribute('aria-label')];
  const before = await shown();
  await page.getByLabel('Choose a picture or video').setInputFiles({
    name: 'notes.png',
    mimeType: 'image/png',
    buffer: Buffer.from('not a picture'),
  });
  await expect(page.getByRole('status')).toHaveText('notes.png is not a picture this browser can read.');
  expect(await shown()).toEqual(before);
});

test('a number can be typed, and is held to its limits once it is finished', async ({ page, draw }) => {
  await open(page, draw);
  const across = box(page, 'Across');
  await across.fill('');
  // One key at a time: the 1 on the way to 120 is under the least, and must be left alone.
  await across.pressSequentially('120');
  await expect(across).toHaveValue('120');
  await expect(slider(page, 'Across')).toHaveValue('120');
  await across.fill('9999');
  await across.press('Enter');
  await expect(across).toHaveValue('200');
  await across.fill('');
  await across.blur();
  await expect(across).toHaveValue('200');
  await box(page, 'Seed').fill('7');
  await expect(page).toHaveURL(/across=200.*seed=7/);
});

test('the canvas fits, zooms by button, key and wheel, and is dragged about', async ({ page, draw }) => {
  await open(page, draw);
  const image = page.locator('#mosaic');
  const view = page.locator('#view');
  const width = async () => (await image.boundingBox())!.width;
  const frame = (await view.boundingBox())!;
  expect(await width()).toBeCloseTo(frame.width - 64, 0);
  const fitted = await width();

  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect(page.locator('#zoom-level')).toHaveText('400%');
  await expect(page.getByRole('button', { name: 'Fit' })).toHaveAttribute('aria-pressed', 'false');
  expect(await width()).toBeGreaterThan(fitted * 2);
  // Zoomed about the middle, and every part of it can be scrolled to.
  const offCentre = async () => {
    const at = (await image.boundingBox())!;
    return at.x + at.width / 2 - (frame.x + frame.width / 2);
  };
  expect(Math.abs(await offCentre())).toBeLessThan(2);
  await view.evaluate((element) => element.scrollTo(0, 0));
  expect((await image.boundingBox())!.x).toBeCloseTo(frame.x + 32, 0);

  await page.mouse.move(frame.x + 300, frame.y + 200);
  await page.mouse.down();
  await page.mouse.move(frame.x + 200, frame.y + 150, { steps: 4 });
  await page.mouse.up();
  expect(await view.evaluate((element) => [element.scrollLeft, element.scrollTop])).toEqual([100, 50]);
  await page.mouse.move(frame.x + 100, frame.y + 100);
  expect(await view.evaluate((element) => element.scrollLeft)).toBe(100);

  // What is under the pointer stays under it.
  const under = async () => {
    const at = (await image.boundingBox())!;
    return (frame.x + 100 - at.x) / at.width;
  };
  const [place, was] = [await under(), await width()];
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -30);
  await page.keyboard.up('Control');
  await expect.poll(width).toBeGreaterThan(was);
  expect(await under()).toBeCloseTo(place, 2);

  await view.focus();
  await page.keyboard.press('0');
  expect(await width()).toBeCloseTo(fitted, 0);
  await page.keyboard.press('-');
  expect(await width()).toBeLessThan(fitted);
});

test('the keyboard is not left nowhere when the first picture arrives', async ({ page, draw }) => {
  await open(page, draw);
  await page.getByLabel('Choose a picture or video').focus();
  await choosePicture(page);
  await expect(page.getByLabel('Open file')).toBeFocused();
});

test('the page follows the system theme', async ({ page, draw }) => {
  const ground = () => page.locator('header').evaluate((element) => getComputedStyle(element).backgroundColor);
  await page.emulateMedia({ colorScheme: 'light' });
  await open(page, draw);
  expect(await ground()).toBe('rgb(255, 255, 255)');
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await ground()).toBe('rgb(42, 44, 47)');
});

test('a phone shows one panel at a time, with the canvas in sight and room for a finger', async ({ page, draw }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await open(page, draw, 'shape=puzzle');
  const hexagon = page.getByRole('radio', { name: 'Hexagon' });
  await expect(hexagon).toBeVisible();
  await expect(slider(page, 'Across')).toBeHidden();
  await page.getByRole('button', { name: 'Layout' }).click();
  await expect(hexagon).toBeHidden();
  await expect(slider(page, 'Tab size')).toBeVisible();
  await page.mouse.wheel(0, 2000);
  await expect(page.locator('#mosaic')).toBeInViewport({ ratio: 1 });
  const heights = await page
    .locator('button:visible, .button:visible, select:visible, input:visible')
    .evaluateAll((all) => all.map((element) => element.getBoundingClientRect().height));
  expect(Math.min(...heights)).toBeGreaterThanOrEqual(42);
  await page.getByRole('button', { name: 'Colour' }).click();
  await expect(slider(page, 'Variance')).toBeVisible();
  await expect(slider(page, 'Across')).toBeHidden();
});

test.describe('with a finger', () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 812 } });
  test('a phone zooms with buttons under the canvas, and a finger moves it about', async ({ page, draw }) => {
    await open(page, draw);
    await choosePicture(page);
    const view = page.locator('#view');
    const place = () => view.evaluate((element) => [element.scrollLeft, element.scrollTop]);
    const width = async () => (await page.locator('#mosaic').boundingBox())!.width;
    const fitted = await width();
    const zoom = page.getByRole('group', { name: 'Zoom' });
    await expect(zoom).toHaveCount(1);
    for (const button of await zoom.getByRole('button').all()) {
      const box = (await button.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    }
    for (let i = 0; i < 3; i++) await zoom.getByRole('button', { name: 'Zoom in' }).tap();
    await expect(page.locator('#zoom-level')).toHaveText('150%');
    await expect(zoom.getByRole('button', { name: 'Fit' })).toHaveAttribute('aria-pressed', 'false');
    expect(await width()).toBeGreaterThan(fitted * 2);

    const [left, top] = await place();
    const at = (await view.boundingBox())!;
    const devtools = await page.context().newCDPSession(page);
    await devtools.send('Input.synthesizeScrollGesture', {
      x: at.x + 200,
      y: at.y + 140,
      xDistance: -60,
      yDistance: -40,
      gestureSourceType: 'touch',
    });
    const [nowLeft, nowTop] = await place();
    expect(nowLeft! + nowTop!).toBeGreaterThan(left! + top! + 30);
    expect(await page.evaluate(() => scrollY)).toBe(0);

    await zoom.getByRole('button', { name: 'Zoom out' }).tap();
    await expect(page.locator('#zoom-level')).toHaveText('100%');
    await zoom.getByRole('button', { name: 'Fit' }).tap();
    expect(await width()).toBeCloseTo(fitted, 0);
  });
});

test.describe('with two fingers', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 812 } });
  test('a pinch zooms the picture where the fingers are, and not the page', async ({ page, draw }) => {
    await open(page, draw);
    await choosePicture(page);
    const image = page.locator('#mosaic');
    const at = (await page.locator('#view').boundingBox())!;
    const devtools = await page.context().newCDPSession(page);
    type Finger = [x: number, y: number];
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...fingers: Finger[]) =>
      devtools.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: fingers.map(([x, y], id) => ({ x: at.x + x, y: at.y + y, id })),
      });
    /** Two fingers put down and moved, in steps, to somewhere else. */
    const pinch = async (from: [Finger, Finger], to: [Finger, Finger]) => {
      await touch('touchStart', from[0]);
      await touch('touchStart', ...from);
      for (let step = 1; step <= 8; step++) {
        const [a, b] = from.map((f, i) => f.map((v, axis) => v + ((to[i]![axis]! - v) * step) / 8) as Finger);
        await touch('touchMove', a!, b!);
      }
    };
    /** Where in the picture a place on the canvas is, 0 to 1 each way. */
    const under = async ([x, y]: Finger) => {
      const box = (await image.boundingBox())!;
      return [(at.x + x - box.x) / box.width, (at.y + y - box.y) / box.height] as const;
    };
    const width = async () => (await image.boundingBox())!.width;

    const fitted = await width();
    await pinch([[160, 140], [210, 140]], [[85, 140], [285, 140]]); // prettier-ignore
    await touch('touchEnd');
    expect((await width()) / fitted).toBeCloseTo(4, 1);
    await expect(page.locator('footer').getByRole('button', { name: 'Fit' })).toHaveAttribute('aria-pressed', 'false');

    // Moved as well as spread: what was between the fingers is still between them.
    const [u, v] = await under([150, 120]);
    await pinch([[100, 120], [200, 120]], [[110, 160], [230, 160]]); // prettier-ignore
    const [nowU, nowV] = await under([170, 160]);
    expect(nowU).toBeCloseTo(u, 2);
    expect(nowV).toBeCloseTo(v, 2);
    expect((await width()) / fitted).toBeCloseTo(4.8, 1);

    // One finger lifted: the other goes on moving the picture, which does not jump.
    const before = (await image.boundingBox())!;
    await devtools.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      // The one that is lifted, not those still down.
      touchPoints: [{ x: at.x + 230, y: at.y + 160, id: 1 }],
    });
    await touch('touchMove', [100, 150]);
    await touch('touchMove', [90, 140]);
    const after = (await image.boundingBox())!;
    expect([after.x - before.x, after.y - before.y, after.width - before.width].map(Math.round)).toEqual([-20, -20, 0]);
    await touch('touchEnd');

    // Closed up as far as it goes, it stops at the least, and the page itself never moved.
    for (let i = 0; i < 2; i++) {
      await pinch([[20, 140], [350, 140]], [[180, 140], [184, 140]]); // prettier-ignore
      await touch('touchEnd');
    }
    await expect(page.locator('#zoom-level')).toHaveText('5%');
    expect(await page.evaluate(() => [visualViewport!.scale, scrollX, scrollY])).toEqual([1, 0, 0]);
  });
});

for (const [name, width, height] of [
  ['a desk', 1280, 800],
  ['a small window', 840, 600],
  ['a desk at 200%', 640, 400],
  ['a phone', 375, 812],
  ['a narrow phone', 320, 640],
] as const) {
  test(`nothing runs off the side at ${name}'s width`, async ({ page, draw }) => {
    await page.setViewportSize({ width, height });
    for (const shape of ['puzzle', 'words', 'hilbert', 'paint', 'blocks', 'spiral']) {
      await open(page, draw, `shape=${shape}`);
      for (const panel of ['Shape', 'Layout', 'Colour', 'Video']) {
        const button = page.getByRole('button', { name: panel, exact: true });
        if (await button.isVisible()) await button.click();
        const over = await page.evaluate(() =>
          [
            document.documentElement,
            ...document.querySelectorAll('header, fieldset, .row, .inspector, .shapes, footer'),
          ]
            .filter((element) => element.scrollWidth > element.clientWidth)
            .map((element) => element.className || element.tagName),
        );
        expect(over, `${shape}, ${panel}`).toEqual([]);
      }
    }
  });
}

/** Blocks of hard contrast over slow gradients, so that neighbouring tiles differ and a drawing out of place shows. */
async function chooseBusy(page: Page): Promise<void> {
  const url = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 240, height: 160 });
    const context = canvas.getContext('2d')!;
    for (let y = 0; y < 160; y += 4) {
      for (let x = 0; x < 240; x += 4) {
        const checked = (Math.floor(x / 20) + Math.floor(y / 16)) % 2;
        const [r, g, b] = [checked ? 235 - x : 20 + y, (x + (checked ? 0 : 90)) % 256, checked ? 40 + y : 250 - x];
        context.fillStyle = `rgb(${r} ${g} ${b})`;
        context.fillRect(x, y, 4, 4);
      }
    }
    return canvas.toDataURL('image/png');
  });
  await page.getByLabel('Choose a picture or video').setInputFiles({
    name: 'busy.png',
    mimeType: 'image/png',
    buffer: Buffer.from(url.split(',')[1]!, 'base64'),
  });
  await expect(page.locator('#picture-name')).toHaveText('busy.png');
}

interface Apart {
  /** The average of how far out the squares are, over those with anything in them, 0 to 255. */
  mean: number;
  /** The part of those squares out by more than 24. */
  over: number;
  squares: number;
  /**
   * How badly the drawing fits where it lies, against how badly it fits moved one or two device pixels whichever way
   * fits best. Under 1 it is in its place, however its edges are smoothed; over 1 it is out. It is taken inside the
   * mosaic's own edge, which does not move when the tiles do, and which the browser takes to a whole pixel its own way.
   */
  placed: number;
}

/**
 * How far what is on screen is from the browser's own drawing of the file, put in the very place of the mosaic. Both
 * are screenshots of the frame, compared over squares of 4 by 4 device pixels, so that softer edges count for little
 * and anything out of place for much.
 */
async function againstFile(page: Page): Promise<Apart> {
  await drawn(page);
  const view = page.locator('#view');
  const ours = await view.screenshot();
  // Where the mosaic is in the screenshot, and a little in from its edge.
  const inside = await view.evaluate((frame) => {
    const at = document.querySelector('#mosaic')!.getBoundingClientRect();
    const box = frame.getBoundingClientRect();
    const near = (from: number, by: number) => Math.round((from - by) * devicePixelRatio);
    return {
      left: Math.max(2, near(at.left, box.left) + 3),
      top: Math.max(2, near(at.top, box.top) + 3),
      right: Math.min(near(box.right, box.left) - 2, near(at.right, box.left) - 3),
      bottom: Math.min(near(box.bottom, box.top) - 2, near(at.bottom, box.top) - 3),
    };
  });
  await page.evaluate(async () => {
    const image = new Image();
    image.src = URL.createObjectURL(new Blob([await window.imgsvg.svg()], { type: 'image/svg+xml' }));
    image.style.cssText = 'display:block;width:100%;height:100%';
    await image.decode();
    document.querySelector('#mosaic')!.append(image);
    document.querySelector<HTMLElement>('#preview')!.style.visibility = 'hidden';
  });
  const theirs = await view.screenshot();
  await page.evaluate(() => {
    document.querySelector('#mosaic')!.replaceChildren();
    document.querySelector<HTMLElement>('#preview')!.style.visibility = '';
  });
  return page.evaluate(
    async ([shots, inner]) => {
      const [a, b] = await Promise.all(
        shots.map(async (shot) => {
          const image = new Image();
          // A blob, since the page's own headers let in no data: address.
          image.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(shot), (c) => c.charCodeAt(0))]));
          await image.decode();
          const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
          const context = canvas.getContext('2d', { willReadFrequently: true })!;
          context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, image.width, image.height);
        }),
      );
      const { width, height } = a!;
      // The frame's own colour, which fills its corner.
      const ground = [...a!.data.slice(0, 3)];
      let [sum, over, squares] = [0, 0, 0];
      for (let top = 0; top + 4 <= height; top += 4) {
        for (let left = 0; left + 4 <= width; left += 4) {
          const apart = [0, 0, 0];
          let inked = false;
          for (let y = top; y < top + 4; y++) {
            for (let x = left; x < left + 4; x++) {
              const at = (y * width + x) * 4;
              for (let c = 0; c < 3; c++) {
                apart[c]! += a!.data[at + c]! - b!.data[at + c]!;
                inked ||= a!.data[at + c] !== ground[c] || b!.data[at + c] !== ground[c];
              }
            }
          }
          if (!inked) continue;
          const out = Math.max(...apart.map(Math.abs)) / 16;
          sum += out;
          if (out > 24) over++;
          squares++;
        }
      }
      // The squared differences with the drawing moved by (dx, dy).
      const misfit = (dx: number, dy: number) => {
        let total = 0;
        for (let y = inner.top; y < inner.bottom; y++) {
          for (let x = inner.left; x < inner.right; x++) {
            const from = ((y + dy) * width + x + dx) * 4;
            const to = (y * width + x) * 4;
            for (let c = 0; c < 3; c++) total += (a!.data[from + c]! - b!.data[to + c]!) ** 2;
          }
        }
        return total;
      };
      const moved = [-2, -1, 1, 2].flatMap((by) => [misfit(by, 0), misfit(0, by)]);
      const here = misfit(0, 0);
      const placed = here === 0 ? 0 : here / Math.min(...moved);
      return { mean: sum / squares, over: over / squares, squares, placed };
    },
    [[ours.toString('base64'), theirs.toString('base64')], inside] as const,
  );
}

/**
 * Limits over the largest measured here, with either renderer, and under what a drawing 2 device pixels out gives, which
 * a test also asks for. Tiles are kept at 12 device pixels or more: under that the browser's own drawing of the file
 * has a moiré of its own, and draw.spec.ts holds those to how bright they are instead. WebGL's letters have softer
 * edges than the file's, so words are held loosely by colour and closely by place.
 *
 * The largest measured, and the smallest with the fault put there:
 * - tiles: mean 3.2 (16), over 0.027 (0.25), placed 0.50 (11);
 * - words: mean 7.9 (24), over 0.083 (0.40), placed 0.82 (5.7).
 */
const ON_SCREEN = { mean: 5, over: 0.05, placed: 1 };
const ON_SCREEN_LETTERS = { mean: 12, over: 0.15, placed: 1 };

async function matchesFile(page: Page, what: string): Promise<void> {
  const found = await againstFile(page);
  console.log(`${test.info().project.name} on screen, ${what}: ${JSON.stringify(found)}`);
  const limits = what.startsWith('words') ? ON_SCREEN_LETTERS : ON_SCREEN;
  expect.soft(found.squares, `${what} has something to compare`).toBeGreaterThan(500);
  expect.soft(found.mean, `${what}, mean`).toBeLessThan(limits.mean);
  expect.soft(found.over, `${what}, squares far out`).toBeLessThan(limits.over);
  expect.soft(found.placed, `${what}, in its place`).toBeLessThan(limits.placed);
}

const zoomIn = async (page: Page, times: number) => {
  for (let i = 0; i < times; i++) await page.getByRole('button', { name: 'Zoom in' }).click();
};

const scrollTo = (page: Page, x: number, y: number) =>
  page.locator('#view').evaluate((view, [left, top]) => view.scrollTo(left!, top!), [x, y]);

/** The pixels of the canvas the worker draws on, which the page can still read the size of. */
const surfaceSize = (page: Page) =>
  page.locator('#preview').evaluate((canvas: HTMLCanvasElement) => [canvas.width, canvas.height]);

const screenSize = (page: Page) =>
  page.locator('#preview').evaluate((canvas) => {
    const { width, height } = canvas.getBoundingClientRect();
    return [Math.round(width * devicePixelRatio), Math.round(height * devicePixelRatio)];
  });

for (const deviceScaleFactor of [1, 2]) {
  test.describe(`on screen at ${deviceScaleFactor} device pixels to one`, () => {
    test.use({ deviceScaleFactor });

    for (const [shape, settings] of [
      ['hexagons', 'across=40&size=12&gap=1'],
      // Fifteen across makes a mosaic of whole pixels each way. The browser stretches a picture of any other size by
      // some part of a pixel to fill it, which in the great flat strokes near to is all there is to tell apart.
      ['paint', 'shape=paint&across=15'],
      ['words', 'shape=words&across=24&size=24&text=imgsvg&background=none'],
    ] as const) {
      test(`${shape} are where and what the file has them, fitted, zoomed and scrolled`, async ({ page, draw }) => {
        // Several screenshots of a large frame, with WebGL done in software.
        test.slow();
        await open(page, draw, settings);
        await chooseBusy(page);
        await matchesFile(page, `${shape} fitted at ${deviceScaleFactor}`);
        await zoomIn(page, 3);
        await matchesFile(page, `${shape} zoomed at ${deviceScaleFactor}`);
        await scrollTo(page, 137, 93);
        await matchesFile(page, `${shape} scrolled at ${deviceScaleFactor}`);
        await scrollTo(page, 100_000, 100_000);
        await matchesFile(page, `${shape} scrolled to the end at ${deviceScaleFactor}`);
      });
    }

    for (const [what, settings, limits] of [
      ['hexagons', 'across=40&size=12&gap=1', ON_SCREEN],
      ['words', 'shape=words&across=24&size=24&text=imgsvg&background=none', ON_SCREEN_LETTERS],
    ] as const) {
      test(`a drawing of ${what} 2 device pixels out is caught`, async ({ page, draw }) => {
        await open(page, draw, settings);
        await chooseBusy(page);
        await drawn(page);
        await page.locator('#preview').evaluate((canvas) => (canvas.style.translate = `${2 / devicePixelRatio}px 0`));
        const found = await againstFile(page);
        console.log(`${test.info().project.name} ${what} 2 px out at ${deviceScaleFactor}: ${JSON.stringify(found)}`);
        expect(found.placed).toBeGreaterThan(limits.placed);
        // By colour as well, for all but the letters, whose limits are too loose to promise it.
        if (limits === ON_SCREEN) expect(found.mean).toBeGreaterThan(limits.mean);
      });
    }

    test('the canvas has a pixel for each of the screen, and takes no pointer', async ({ page, draw }) => {
      await open(page, draw);
      const found = await page.evaluate(() => {
        const canvas = document.querySelector<HTMLCanvasElement>('#preview')!;
        const box = canvas.getBoundingClientRect();
        const frame = document.querySelector('#view')!.getBoundingClientRect();
        return {
          canvas: [box.x, box.y, box.width, box.height],
          frame: [frame.x, frame.y, frame.width, frame.height],
          hit: document.elementFromPoint(box.x + 8, box.y + 8)?.id,
          hidden: canvas.ariaHidden,
        };
      });
      expect(found.canvas).toEqual(found.frame);
      expect(found.hit).toBe('view');
      expect(found.hidden).toBe('true');
      expect(await surfaceSize(page)).toEqual(await screenSize(page));
    });
  });
}

test('the drawing follows the window as it is resized, fitted and zoomed', async ({ page, draw }) => {
  test.slow();
  await open(page, draw, 'across=24');
  await chooseBusy(page);
  await page.setViewportSize({ width: 1000, height: 640 });
  await matchesFile(page, 'resized while fitted');
  expect(await surfaceSize(page)).toEqual(await screenSize(page));
  await zoomIn(page, 3);
  await scrollTo(page, 200, 150);
  await page.setViewportSize({ width: 1400, height: 900 });
  await matchesFile(page, 'resized while zoomed');
  expect(await surfaceSize(page)).toEqual(await screenSize(page));
});

test('the drawing follows a change of the pixels to one', async ({ page, draw }) => {
  // On a phone the canvas keeps its size in CSS whatever the height, so that only the ratio changes for it. The height
  // is changed too because an emulated screen says nothing of a change of ratio alone.
  await page.setViewportSize({ width: 375, height: 812 });
  await open(page, draw, 'across=12');
  await chooseBusy(page);
  await drawn(page);
  const before = await surfaceSize(page);
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setDeviceMetricsOverride', { width: 375, height: 813, deviceScaleFactor: 2, mobile: false }); // prettier-ignore
  await expect.poll(() => surfaceSize(page)).toEqual(before.map((side) => side * 2));
  expect(await page.evaluate(() => devicePixelRatio)).toBe(2);
  await drawn(page);
});

for (const width of [375, 320]) {
  test(`a phone ${width} wide sees the mosaic as the file has it`, async ({ page, draw }) => {
    await page.setViewportSize({ width, height: 812 });
    await open(page, draw, 'across=12');
    await chooseBusy(page);
    await matchesFile(page, `a phone ${width} wide`);
  });
}

/** Moves a slider as dragging it does, a frame between each place. */
const drag = (page: Page, name: string, values: number[]) =>
  slider(page, name).evaluate(async (input: HTMLInputElement, to) => {
    for (const value of to) {
      input.value = String(value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(requestAnimationFrame);
    }
  }, values);

const kilobytes = (svg: string) => `${Math.round(new Blob([svg]).size / 1e3)} KB`;

test('many moves of a slider in a row end on the last one', async ({ page, draw }) => {
  await open(page, draw, 'across=20');
  await choosePicture(page);
  await drag(
    page,
    'Across',
    Array.from({ length: 60 }, (_, i) => 100 - i),
  );
  await drawn(page);
  const wanted = makeMosaic(halves(), fromLink('across=41'));
  const status = page.locator('#status');
  await expect(status).toContainText(`${wanted.tiles.toLocaleString('en')} tiles`);
  await expect(status).toContainText(`${Math.round(wanted.width)} × ${Math.round(wanted.height)} px`);
  await expect(status).toContainText(kilobytes(wanted.svg));
  expect(await source(page)).toBe(wanted.svg);
  await matchesFile(page, 'after a drag');
});

test('the size of the file is never that of another, and comes once changes rest', async ({ page, draw }) => {
  await open(page, draw, 'across=40');
  await choosePicture(page);
  const size = (across: number) => kilobytes(makeMosaic(halves(), fromLink(`across=${across}`)).svg);
  const status = page.locator('#status');
  await expect(status).toContainText(size(40));
  const just = await slider(page, 'Across').evaluate(async (input: HTMLInputElement) => {
    input.value = '120';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    // Asked for after the page's own frame, so it runs just after the change is drawn from, before anything can answer.
    await new Promise(requestAnimationFrame);
    return document.querySelector('#status')!.textContent;
  });
  expect(just).not.toContain('KB');
  expect(just).toContain('tiles');
  await expect(status).toContainText(size(120));
});

test('a tall picture is said to be held to fewer across', async ({ page, draw }) => {
  await open(page, draw, 'across=200');
  await page.getByLabel('Choose a picture or video').setInputFiles({
    name: 'tall.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="400"><rect width="10" height="400" fill="#fff"/></svg>',
    ),
  });
  await expect(page.locator('#status')).toContainText('across, because the picture is tall');
});

test('the download straight after a change is the file of that change, to the byte', async ({ page, draw }) => {
  await open(page, draw, 'across=60&scaling=random');
  await choosePicture(page);
  await drawn(page);
  const downloading = page.waitForEvent('download');
  // Changed and asked for in one turn, before anything could be drawn.
  await page.evaluate(() => {
    document.querySelector<HTMLInputElement>('input[name="shape"][value="heart"]')!.click();
    document.querySelector<HTMLButtonElement>('#download')!.click();
  });
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('imgsvg-heart.svg');
  const wanted = makeMosaic(halves(), fromLink('shape=heart&across=60&scaling=random'));
  expect(await readFile(await download.path())).toEqual(Buffer.from(wanted.svg));
});

test('the page leaves the drawing and the writing to the worker', async ({ page, draw }) => {
  const scripts = new Map<string, Promise<string>>();
  page.on('response', (response) => {
    const { pathname } = new URL(response.url());
    if (pathname.endsWith('.js')) scripts.set(pathname, response.text());
  });
  await open(page, draw);
  const names = [...scripts.keys()];
  const worker = names.filter((name) => name.includes('draw.worker'));
  const own = names.filter((name) => !name.includes('draw.worker'));
  expect([worker.length, own.length]).toEqual([1, 1]);
  // What only writeSvg says: that the worker has it shows that this would be found.
  for (const mark of ['<use href="#t', '<defs>', 'fill-opacity']) {
    expect(await scripts.get(worker[0]!), mark).toContain(mark);
    expect(await scripts.get(own[0]!), mark).not.toContain(mark);
  }
});

test('the built page draws from any folder it is served from', async ({ page, draw }) => {
  const types: Record<string, string> = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
  // Nothing may be fetched from the root, which the server here would answer and a real one in a folder would not.
  await page.route(
    (url) => url.pathname.startsWith('/assets/'),
    (route) => route.abort(),
  );
  await page.route('**/some/folder/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/some/folder/', '') || 'index.html';
    await route.fulfill({
      body: await readFile(join('dist', path)),
      contentType: types[extname(path)] ?? 'application/octet-stream',
    });
  });
  await page.goto(`/some/folder/?draw=${draw}`);
  await drawn(page);
  expect(await renderer(page)).toBe(draw);
});

test('with nothing asked for, or nonsense, the card draws, and a changed link keeps the question', async ({ page }) => {
  for (const asked of ['', '?draw=paper']) {
    await page.goto(`/${asked}`);
    await drawn(page);
    expect(await renderer(page), asked).toBe('webgl');
  }
  await page.goto('/?draw=canvas');
  await slider(page, 'Across').fill('30');
  await expect(page).toHaveURL(/\?draw=canvas#.*across=30/);
  await page.reload();
  await drawn(page);
  expect(await renderer(page)).toBe('canvas');
});

const CANNOT = 'This browser cannot draw the preview, so there is nothing to download.';

async function saysItCannot(page: Page, words: string, choose = true): Promise<void> {
  const status = page.getByRole('status');
  await expect(status).toHaveText(words);
  await expect(status).toHaveClass('problem');
  if (choose) await choosePicture(page);
  await slider(page, 'Across').fill('30');
  await expect(status).toHaveText(words);
  await expect(page.getByRole('button', { name: 'Download SVG' })).toBeDisabled();
}

for (const [name, take] of [
  ['workers', () => Reflect.deleteProperty(window, 'Worker')],
  ['canvases away from the page', () => Reflect.deleteProperty(window, 'OffscreenCanvas')],
  ['a canvas to hand over', () => Reflect.deleteProperty(HTMLCanvasElement.prototype, 'transferControlToOffscreen')],
] as const) {
  test(`a browser with no ${name} is told so in words`, async ({ page }) => {
    await page.addInitScript(take);
    await page.goto('/');
    await saysItCannot(page, CANNOT);
    // There is nothing to draw with, but room is still made for the mosaic.
    expect((await page.locator('#mosaic').boundingBox())!.width).toBeGreaterThan(100);
  });
}

const FAILED = 'The preview could not be drawn. Reload the page to try again.';

test('a worker that cannot be fetched is said to have failed', async ({ page }) => {
  await page.route('**/draw.worker*', (route) => route.abort());
  await page.goto('/');
  await saysItCannot(page, FAILED);
  // The browser's own report of what could not be fetched.
  problems.length = 0;
});

test('a worker that reports a failure is said to have failed', async ({ page }) => {
  await page.route('**/draw.worker*', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: "onmessage = (e) => { if (e.data.type === 'show') postMessage({ type: 'failed', message: 'put there' }) }",
    }),
  );
  await page.goto('/');
  await saysItCannot(page, FAILED);
  expect(problems.splice(0).join()).toContain('put there');
});

// A sliver of a mosaic is a few pixels wide, and a scale taken from that width would be far out down its length.
for (const [name, width, height] of [
  ['tall', 10, 400],
  ['wide', 400, 10],
] as const) {
  test(`a very ${name} mosaic is drawn from one end of its place to the other`, async ({ page, draw }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await open(page, draw, 'across=40&gap=0');
    await page.getByLabel('Choose a picture or video').setInputFiles({
      name: 'sliver.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#f00"/></svg>`,
      ),
    });
    await expect(page.locator('#picture-name')).toHaveText('sliver.svg');
    await drawn(page);
    const shot = (await page.locator('#view').screenshot()).toString('base64');
    const found = await page.evaluate(async (data) => {
      const image = new Image();
      // A blob, since the page's own headers let in no data: address.
      image.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))]));
      await image.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
      const context = canvas.getContext('2d', { willReadFrequently: true })!;
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, image.width, image.height).data;
      // How far the red reaches each way.
      let [left, top, right, bottom] = [image.width, image.height, 0, 0];
      for (let y = 0; y < image.height; y++) {
        for (let x = 0; x < image.width; x++) {
          const at = (y * image.width + x) * 4;
          if (pixels[at]! - pixels[at + 2]! < 60) continue;
          [left, top] = [Math.min(left, x), Math.min(top, y)];
          [right, bottom] = [Math.max(right, x + 1), Math.max(bottom, y + 1)];
        }
      }
      const box = document.querySelector('#mosaic')!.getBoundingClientRect();
      return { drawn: [right - left, bottom - top], place: [box.width, box.height] };
    }, shot);
    const long = name === 'tall' ? 1 : 0;
    expect(found.place[long]).toBeGreaterThan(200);
    expect(Math.abs(found.drawn[long]! - found.place[long]!)).toBeLessThanOrEqual(2);
  });
}

/** The pixels `chooseBusy` draws, for working out here what the file of them should be. */
function busy() {
  const data = new Uint8ClampedArray(240 * 160 * 4);
  for (let y = 0; y < 160; y++) {
    for (let x = 0; x < 240; x++) {
      const [left, top] = [x - (x % 4), y - (y % 4)];
      const checked = (Math.floor(left / 20) + Math.floor(top / 16)) % 2;
      const [r, g, b] = [
        checked ? 235 - left : 20 + top,
        (left + (checked ? 0 : 90)) % 256,
        checked ? 40 + top : 250 - left,
      ];
      data.set([r, g, b, 255], (y * 240 + x) * 4);
    }
  }
  return { width: 240, height: 160, data };
}

/** What the page warns of, which is where it says why it has given WebGL up. */
function warningsOf(page: Page): string[] {
  const warnings: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'warning' && message.text().startsWith('The preview is now drawn in 2D')) {
      warnings.push(message.text());
    }
  });
  return warnings;
}

const lose = (page: Page, restoreAfter?: number) =>
  page.evaluate((after) => window.imgsvg.loseContext(after), restoreAfter);
const isLost = (page: Page) => page.evaluate(() => window.imgsvg.lost());

/** Puts a mark on the canvas there is, which a canvas that has taken its place will not have. */
const markCanvas = (page: Page) =>
  page.locator('#preview').evaluate((canvas) => Object.assign(canvas, { marked: true }));
const sameCanvas = (page: Page) => page.locator('#preview').evaluate((canvas) => 'marked' in canvas);

async function downloaded(page: Page): Promise<Buffer> {
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download SVG' }).click();
  return readFile(await (await downloading).path());
}

const fileOf = (settings: string) => Buffer.from(makeMosaic(busy(), fromLink(settings)).svg);

/** Waits out the swap, and holds that there is one canvas, a new one, and that the 2D canvas draws on it. */
async function swapped(page: Page): Promise<void> {
  await expect.poll(() => renderer(page)).toBe('canvas');
  await drawn(page);
  expect(await isLost(page)).toBe(false);
  await expect(page.locator('canvas')).toHaveCount(1);
  await expect(page.locator('#preview')).toHaveAttribute('aria-hidden', 'true');
  expect(await sameCanvas(page)).toBe(false);
  expect(await surfaceSize(page)).toEqual(await screenSize(page));
}

/** The settings still work on the new canvas, and what is downloaded is right to the byte. */
async function stillWorks(page: Page, what: string): Promise<void> {
  await slider(page, 'Across').fill('32');
  await matchesFile(page, `${what}, after a change`);
  expect(await downloaded(page)).toEqual(fileOf('across=32&size=12&gap=1'));
}

const LOSS = 'across=40&size=12&gap=1';

test.describe('when WebGL goes', () => {
  test.skip(({ draw }) => draw !== 'webgl', 'Only WebGL has a context to lose.');
  // Several screenshots of a large frame, with WebGL done in software.
  test.slow();

  for (const [where, zoomed] of [
    ['fitted', false],
    ['zoomed and scrolled', true],
  ] as const) {
    test(`a context lost ${where} and not given back is drawn in 2D, as the file has it`, async ({ page, draw }) => {
      const warnings = warningsOf(page);
      await open(page, draw, LOSS);
      await chooseBusy(page);
      if (zoomed) {
        await zoomIn(page, 3);
        await scrollTo(page, 137, 93);
      }
      await drawn(page);
      await markCanvas(page);
      expect(await lose(page)).toBe(true);
      expect(await isLost(page)).toBe(true);
      expect(await renderer(page)).toBe('webgl');
      await swapped(page);
      expect(warnings).toEqual([expect.stringContaining('did not come back')]);
      await matchesFile(page, `lost ${where} and swapped`);
      await page.setViewportSize({ width: 1000, height: 640 });
      await matchesFile(page, `lost ${where}, swapped and resized`);
      expect(await surfaceSize(page)).toEqual(await screenSize(page));
      await stillWorks(page, `lost ${where}`);
    });
  }

  test('a context given back in time draws on as before, however often it is lost', async ({ page, draw }) => {
    const warnings = warningsOf(page);
    await open(page, draw, LOSS);
    await chooseBusy(page);
    await drawn(page);
    await markCanvas(page);
    for (const where of ['fitted', 'zoomed']) {
      if (where === 'zoomed') await zoomIn(page, 3);
      await drawn(page);
      expect(await lose(page, 300)).toBe(true);
      await expect.poll(() => isLost(page)).toBe(false);
      expect(await renderer(page)).toBe('webgl');
      expect(await sameCanvas(page)).toBe(true);
      await matchesFile(page, `lost ${where} and given back`);
    }
    expect(warnings).toEqual([]);
  });

  test('changes made while it is lost are all there when it is given back', async ({ page, draw }) => {
    await open(page, draw, LOSS);
    await chooseBusy(page);
    await drawn(page);
    await markCanvas(page);
    expect(await lose(page, 1500)).toBe(true);
    await slider(page, 'Across').fill('24');
    await page.setViewportSize({ width: 1000, height: 640 });
    await drawn(page);
    // Both were asked for, and answered, with nothing to draw on.
    expect(await isLost(page)).toBe(true);
    await expect.poll(() => isLost(page)).toBe(false);
    expect(await renderer(page)).toBe('webgl');
    expect(await sameCanvas(page)).toBe(true);
    await matchesFile(page, 'changed while lost and given back');
    expect(await surfaceSize(page)).toEqual(await screenSize(page));
    expect(await source(page)).toBe(fileOf('across=24&size=12&gap=1').toString());
  });

  test('changes and the download while it is lost end on the newest picture in 2D', async ({ page, draw }) => {
    await open(page, draw, LOSS);
    await chooseBusy(page);
    await drawn(page);
    await markCanvas(page);
    expect(await lose(page)).toBe(true);
    await slider(page, 'Across').fill('24');
    expect(await downloaded(page)).toEqual(fileOf('across=24&size=12&gap=1'));
    await drawn(page);
    expect(await isLost(page)).toBe(true);
    await swapped(page);
    await matchesFile(page, 'changed while lost and swapped');
  });

  /** Adds to the worker's own script as it is served: the worker has a scope of its own, which nothing else reaches. */
  async function inWorker(page: Page, script: string): Promise<void> {
    await page.route('**/draw.worker*', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: `${script}\n${await response.text()}` });
    });
  }

  const NO_SHADER = 'WebGL2RenderingContext.prototype.getShaderParameter = () => false;';
  for (const [name, script, reason] of [
    ['a shader that will not compile', NO_SHADER, 'A shader would not compile'],
    [
      'a texture that cannot be made',
      'WebGL2RenderingContext.prototype.getError = () => 1285;',
      'could not make the textures: error 1285',
    ],
  ] as const) {
    test(`${name} leaves the 2D canvas drawing what the file has`, async ({ page }) => {
      const warnings = warningsOf(page);
      await inWorker(page, script);
      await page.goto(`/?draw=webgl#${LOSS}`);
      await chooseBusy(page);
      await expect.poll(() => renderer(page)).toBe('canvas');
      // The reason shows that it was the fault put there that was met.
      expect(warnings).toEqual([expect.stringContaining(reason)]);
      await expect(page.locator('canvas')).toHaveCount(1);
      await matchesFile(page, name);
      await expect(page.getByRole('status')).toContainText('tiles');
      await expect(page.getByRole('status')).toContainText('KB');
      await stillWorks(page, name);
    });
  }

  test('where 2D will not draw either it is said to have failed', async ({ page }) => {
    const warnings = warningsOf(page);
    // Heard before the worker's own listener, which was added after.
    await inWorker(
      page,
      `${NO_SHADER}
      addEventListener('message', ({ data }) => { if (data.type === 'canvas') data.canvas.getContext = () => null; });`,
    );
    await page.goto('/?draw=webgl');
    await saysItCannot(page, FAILED);
    expect(warnings).toHaveLength(1);
    expect(problems.splice(0).join()).toContain('A shader would not compile');
  });

  test('a worker that dies as the canvas is swapped is said to have failed', async ({ page }) => {
    const warnings = warningsOf(page);
    await inWorker(
      page,
      `${NO_SHADER}
      addEventListener('message', ({ data }) => { if (data.type === 'canvas') throw new Error('died in the swap'); });`,
    );
    await page.goto('/?draw=webgl');
    await saysItCannot(page, FAILED);
    expect(warnings).toHaveLength(1);
    expect(problems.splice(0).join()).toContain('died in the swap');
  });

  test('a worker that dies after the swap is said to have failed', async ({ page }) => {
    await inWorker(
      page,
      `${NO_SHADER}
      let swapped = false;
      addEventListener('message', ({ data }) => {
        if (data.type === 'canvas') swapped = true;
        else if (swapped && data.type === 'show') throw new Error('died after the swap');
      });`,
    );
    await page.goto('/?draw=webgl');
    await expect.poll(() => renderer(page)).toBe('canvas');
    await drawn(page);
    await slider(page, 'Across').fill('30');
    await saysItCannot(page, FAILED);
    expect(problems.splice(0).join()).toContain('died after the swap');
  });
});

/** Full Chromium, which is not the suite's own browser, or a skip that says so where it is not installed. */
async function fullChromium(args: string[]) {
  try {
    return await chromium.launch({ channel: 'chromium', args });
  } catch (error) {
    if (!String(error).includes("Executable doesn't exist")) throw error;
    console.warn('SKIPPED: full Chromium is not installed, so the choosing of a renderer was not checked.');
    test.skip(true, 'Full Chromium is not installed.');
    throw error;
  }
}

for (const [name, args, wanted, card] of [
  ['WebGL done in software is passed over', ['--disable-gpu'], 'canvas', false],
  ['the card is taken for WebGL', ['--use-angle=metal', '--enable-gpu'], 'webgl', true],
] as const) {
  test(`with nothing asked for, ${name}`, async ({ draw, baseURL }) => {
    test.skip(draw !== 'webgl', 'Nothing is asked for, so once is enough.');
    test.skip(card && process.env.DRAW_GPU !== '1', 'Run with DRAW_GPU=1 on a machine with a card.');
    const browser = await fullChromium([...args]);
    try {
      const page = await browser.newPage({ baseURL });
      await page.goto('/');
      await drawn(page);
      expect(await renderer(page)).toBe(wanted);
    } finally {
      await browser.close();
    }
  });
}

test("the live site's own headers are the ones tested under, and nothing outside is asked for", async ({ page }) => {
  const outside: string[] = [];
  page.on('request', (request) => {
    if (/^http/.test(request.url()) && new URL(request.url()).hostname !== 'localhost') outside.push(request.url());
  });
  const response = await page.goto('/');
  expect(response!.headers()['content-security-policy']).toContain("default-src 'none'; script-src 'self';");
  await choosePicture(page);
  const refused = await page.evaluate(() => fetch('/favicon.svg').then(() => false, () => true)); // prettier-ignore
  expect(refused).toBe(true);
  expect(outside).toEqual([]);
  // The browser says so when it refuses, which is what was wanted here and nowhere else.
  expect(problems.every((problem) => problem.includes('Content Security Policy') || problem.includes('Fetch API'))).toBe(true); // prettier-ignore
  problems.length = 0;
});

test('an address with nothing at it says so, however deep, and leads back', async ({ page }) => {
  const missing = await (await page.request.get('/404.html')).text();
  await page.route('**/some/where/deep', (route) => route.fulfill({ contentType: 'text/html', body: missing }));
  await page.goto('/some/where/deep');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  expect(await page.evaluate(() => document.fonts.ready.then((fonts) => [...fonts].some((f) => f.status === 'loaded')))).toBe(true); // prettier-ignore
  const link = page.getByRole('link', { name: 'Open imgsvg' });
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(32);
  await link.click();
  await expect(page.getByRole('radio', { name: 'Hexagon' })).toBeVisible();
});

test('what a shared link shows is there', async ({ page }) => {
  await page.goto('/');
  const image = await page.locator('meta[property="og:image"]').getAttribute('content');
  const touch = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
  for (const path of [new URL(image!).pathname, touch!, '/robots.txt', '/favicon.svg']) {
    const response = await page.request.get(path);
    expect(response.headers()['content-type'], path).toMatch(/^(image|text\/plain)/);
  }
});

test('an SVG with styles and a picture inside it is read whole, for all that the headers refuse', async ({ page }) => {
  await page.goto('/#across=20&size=10&gap=0&variance=0&shape=square');
  const inner = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 10, height: 10 });
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#ff0000';
    context.fillRect(0, 0, 10, 10);
    return canvas.toDataURL('image/png');
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><style>rect{fill:#0000ff}</style>
    <rect width="200" height="100"/><image href="${inner}" width="100" height="100" preserveAspectRatio="none"/></svg>`;
  await page
    .getByLabel('Choose a picture or video')
    .setInputFiles({ name: 'whole.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
  await expect(page.getByText('whole.svg', { exact: true })).toBeVisible();
  await expect.poll(() => painted(page, [[0.25, 0.5], [0.75, 0.5]])).toEqual([[255, 0, 0, 255], [0, 0, 255, 255]]); // prettier-ignore
});

for (const label of ['Choose a picture or video', 'Open file']) {
  test(`a picture chosen with "${label}" before the page's script has come is used once it has`, async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/assets/index-*.js', async (route) => {
      await held;
      await route.continue();
    });
    await page.goto('/', { waitUntil: 'commit' });
    await page
      .getByLabel(label)
      .setInputFiles({ name: 'halves.png', mimeType: 'image/png', buffer: await pictureFile(page) });
    await expect(page.locator('#shapes input')).toHaveCount(0);
    release();
    await expect(page.locator('#picture-name')).toHaveText('halves.png');
    await expect(page.getByRole('button', { name: 'Download SVG' })).toBeEnabled();
    // Let go of, as any other is, so that choosing the same file again is still a change.
    expect(await page.getByLabel('Open file').inputValue()).toBe('');
  });
}
