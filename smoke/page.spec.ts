import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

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

/** What the browser itself paints for the mosaic on show, as the colours at some places in it, 0 to 1 each way. */
const painted = (page: Page, places: [number, number][]) =>
  page.evaluate(async (at) => {
    const image = document.querySelector<HTMLImageElement>('#mosaic')!;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    return at.map(([x, y]) => [
      ...context.getImageData(Math.floor(x * canvas.width), Math.floor(y * canvas.height), 1, 1).data,
    ]);
  }, places);

const problems: string[] = [];
test.beforeEach(({ page }) => {
  problems.length = 0;
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  page.on('pageerror', (error) => problems.push(error.message));
});
test.afterEach(() => expect(problems).toEqual([]));

test('opens with a mosaic already made', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('status')).toContainText('tiles, 624 × 416 px');
  await expect(page.getByRole('radio', { name: 'Hexagon' })).toBeChecked();
});

test('a chosen picture is tiled, in its own colours and proportions, and downloads', async ({ page }) => {
  await page.goto('/#across=20&size=10&gap=0&variance=0&shape=pentagon');
  await page.getByLabel('Choose a picture').setInputFiles({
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

test('every shape can be picked, and a reload keeps what was chosen', async ({ page }) => {
  await page.goto('/');
  const shapes = page.getByRole('radio');
  await expect(shapes).toHaveCount(16);
  const seen = new Set<string>();
  for (const shape of await shapes.all()) {
    await shape.check();
    await expect(page.locator('#mosaic')).toHaveAttribute('alt', new RegExp(`mosaic: .*`));
    seen.add((await page.locator('#shape-hint').textContent())!);
  }
  expect(seen.size).toBe(16);

  await page.getByRole('radio', { name: 'Heart' }).check();
  await page.getByLabel('Tiles across').fill('30');
  await page.getByLabel('Tile size').fill('6');
  await page.getByLabel('Gap').fill('3');
  await page.getByLabel('Variance').fill('0');
  await page.getByLabel('Scaling').selectOption('random');
  await page.getByLabel('Background').selectOption('white');
  await page.getByRole('button', { name: 'Shuffle' }).click();
  await expect(page).toHaveURL(/shape=heart&across=30&size=6&gap=3&variance=0&scaling=random&background=white&seed=2/);
  const before = await page.getByRole('status').textContent();
  await page.reload();
  await expect(page.getByRole('status')).toHaveText(before!);
  await expect(page.getByLabel('Variance')).toHaveValue('0');
});

test('no background shows between tiles that touch', async ({ page }) => {
  for (const shape of ['hex', 'triangle', 'cross', 'flower', 'pentagon', 'bricks', 'fans', 'square', 'puzzle']) {
    await page.goto('about:blank');
    await page.goto(`/#across=12&size=11&gap=0&variance=0&shape=${shape}`);
    await page.getByLabel('Choose a picture').setInputFiles({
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

test('a puzzle has its own options, shown only for a puzzle', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByLabel('Tab size')).toBeHidden();
  await page.getByRole('radio', { name: 'Puzzle' }).check();
  const mosaic = page.locator('#mosaic');
  const source = () => mosaic.evaluate(async (image: HTMLImageElement) => (await fetch(image.src)).text());
  const drawn = [await source()];
  await page.getByLabel('Tab size').fill('10');
  await expect.poll(source).not.toBe(drawn[0]);
  drawn.push(await source());
  await page.getByLabel('Tabs', { exact: true }).selectOption('regular');
  await expect.poll(source).not.toBe(drawn[1]);
  await expect(page).toHaveURL(/tabs=regular&tabsize=10/);
  await page.getByRole('radio', { name: 'Words' }).check();
  await expect(page.getByLabel('Tab size')).toBeHidden();
  await expect(page.getByLabel('Font')).toBeVisible();
});

test('words are set in what is typed, wherever it is typed, and the file is sound', async ({ page }) => {
  await page.goto('/#shape=words&across=10&gap=0');
  const text = page.getByLabel('Text');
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

test('Hilbert and paint each show and use their own options', async ({ page }) => {
  await page.goto('/#across=20');
  const source = () =>
    page.locator('#mosaic').evaluate(async (image: HTMLImageElement) => (await fetch(image.src)).text());
  const changes = async (act: () => Promise<unknown>) => {
    const before = await source();
    await act();
    await expect.poll(source).not.toBe(before);
  };
  await changes(() => page.getByRole('radio', { name: 'Hilbert' }).check());
  await expect(page.getByLabel('Stroke length')).toBeHidden();
  await changes(() => page.getByLabel('Corners').selectOption('square'));
  await changes(() => page.getByLabel('Thickness').fill('30'));
  await expect(page).toHaveURL(/corners=square&thickness=30/);
  await changes(() => page.getByRole('radio', { name: 'Paint' }).check());
  await expect(page.getByLabel('Thickness')).toBeHidden();
  await changes(() => page.getByLabel('Direction').selectOption('random'));
  await changes(() => page.getByLabel('Stroke length').fill('8'));
  await expect(page).toHaveURL(/direction=random&stroke=8/);
});

test('a brush stroke is laid about its own middle', async ({ page }) => {
  await page.goto('/#shape=paint&across=4&size=20&gap=0&seed=3');
  const off = await page.locator('#mosaic').evaluate(async (image: HTMLImageElement) => {
    const holder = document.createElement('div');
    holder.innerHTML = await (await fetch(image.src)).text();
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

test('making the tiles smaller brings the gap down with them', async ({ page }) => {
  await page.goto('/#size=20&gap=10');
  await page.getByLabel('Tile size').fill('6');
  await expect(page.getByLabel('Gap')).toHaveValue('3');
});

test('a picture can be dropped on the page', async ({ page }) => {
  await page.goto('/#across=20&size=10&gap=0');
  const base64 = (await pictureFile(page)).toString('base64');
  const transfer = await page.evaluateHandle((data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const dropped = new DataTransfer();
    dropped.items.add(new File([bytes], 'halves.png', { type: 'image/png' }));
    return dropped;
  }, base64);
  await page.dispatchEvent('body', 'dragover', { dataTransfer: transfer });
  await expect(page.getByText('Drop the picture to use it')).toBeVisible();
  await page.dispatchEvent('body', 'drop', { dataTransfer: transfer });
  await expect(page.getByText('Drop the picture to use it')).toBeHidden();
  await expect(page.getByRole('status')).toContainText('200 × 100 px');
});

test('a file that is not a picture is refused, and the last mosaic stays', async ({ page }) => {
  await page.goto('/');
  const before = await page.locator('#mosaic').getAttribute('src');
  await page.getByLabel('Choose a picture').setInputFiles({
    name: 'notes.png',
    mimeType: 'image/png',
    buffer: Buffer.from('not a picture'),
  });
  await expect(page.getByRole('status')).toHaveText('notes.png is not a picture this browser can read.');
  expect(await page.locator('#mosaic').getAttribute('src')).toBe(before);
});

for (const [name, width, height] of [
  ['a desk', 1280, 800],
  ['a phone', 375, 812],
  ['a narrow phone', 320, 640],
] as const) {
  test(`nothing runs off the side at ${name}'s width`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await expect(page.getByRole('status')).toContainText('tiles');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({ path: info.outputPath(`${width}.png`) });
  });
}
