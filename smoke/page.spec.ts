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

/** The SVG on show, as it is written. */
const source = (page: Page) =>
  page.locator('#mosaic').evaluate(async (image: HTMLImageElement) => (await fetch(image.src)).text());

const slider = (page: Page, name: string) => page.getByRole('slider', { name, exact: true });
const box = (page: Page, name: string) => page.getByRole('spinbutton', { name });

async function choosePicture(page: Page): Promise<void> {
  await page.getByLabel('Choose a picture').setInputFiles({
    name: 'halves.png',
    mimeType: 'image/png',
    buffer: await pictureFile(page),
  });
  await expect(page.getByText('halves.png')).toBeVisible();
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

test('before a picture the settings are shown in grey, and the picture then takes them', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('status')).toHaveText('Shown in grey until there is a picture');
  await expect(page.getByRole('radio', { name: 'Hexagon' })).toBeChecked();
  await expect(page.getByRole('button', { name: 'Download SVG' })).toBeDisabled();
  for (const [red, green, blue] of await painted(page, [[0.2, 0.2], [0.8, 0.7]])) expect([green, blue]).toEqual([red, red]); // prettier-ignore

  await page.getByRole('radio', { name: 'Heart' }).check();
  await slider(page, 'Across').fill('20');
  await choosePicture(page);
  await expect(page.locator('#mosaic')).toHaveAttribute('alt', 'The picture as a mosaic: Heart, 20 tiles across.');
  await expect(page.getByText('Drop a picture here')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Download SVG' })).toBeEnabled();
  await expect(page.locator('#picture-size')).toHaveText('200 × 100 px');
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
  const shapes = page.locator('#shapes').getByRole('radio');
  await expect(shapes).toHaveCount(16);
  const seen = new Set<string>();
  for (const label of await page.locator('#shapes label').all()) {
    const name = (await label.evaluate((element) => element.lastChild!.textContent))!.trim();
    await label.getByRole('radio').check();
    await expect(page.locator('#mosaic')).toHaveAttribute('alt', `The ${name} pattern in grey.`);
    seen.add(await source(page));
  }
  expect(seen.size).toBe(16);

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

test('words are set in what is typed, wherever it is typed, and the file is sound', async ({ page }) => {
  await page.goto('/#shape=words&across=10&gap=0');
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

test('Hilbert and paint each show and use their own options', async ({ page }) => {
  await page.goto('/#across=20');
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
  await changes(() => page.getByLabel('Direction').selectOption('random'));
  await changes(() => slider(page, 'Stroke').fill('8'));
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
  await slider(page, 'Tile size').fill('6');
  await expect(slider(page, 'Gap')).toHaveValue('3');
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

test('a number can be typed, and is held to its limits once it is finished', async ({ page }) => {
  await page.goto('/');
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

test('the canvas fits, zooms by button, key and wheel, and is dragged about', async ({ page }) => {
  await page.goto('/');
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

test('the keyboard is not left nowhere when the first picture arrives', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Choose a picture').focus();
  await choosePicture(page);
  await expect(page.getByLabel('Open picture')).toBeFocused();
});

test('the page follows the system theme', async ({ page }) => {
  const ground = () => page.locator('header').evaluate((element) => getComputedStyle(element).backgroundColor);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  expect(await ground()).toBe('rgb(255, 255, 255)');
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await ground()).toBe('rgb(42, 44, 47)');
});

test('a phone shows one panel at a time, with the canvas in sight and room for a finger', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/#shape=puzzle');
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

for (const [name, width, height] of [
  ['a desk', 1280, 800],
  ['a small window', 840, 600],
  ['a desk at 200%', 640, 400],
  ['a phone', 375, 812],
  ['a narrow phone', 320, 640],
] as const) {
  test(`nothing runs off the side at ${name}'s width`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const shape of ['puzzle', 'words', 'hilbert', 'paint']) {
      await page.goto(`/#shape=${shape}`);
      for (const panel of ['Shape', 'Layout', 'Colour']) {
        const button = page.getByRole('button', { name: panel });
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
