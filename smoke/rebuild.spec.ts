/** A second picture made from the tiles of the first, worked on the built page: still, moving and as a video. */
import { readFile } from 'node:fs/promises';
import { expect, test as base, type Page } from '@playwright/test';
import type { Kind } from '../src/draw/engine';

const test = base.extend<{ draw: Kind }>({ draw: ['webgl', { option: true }] });

const problems: string[] = [];
test.beforeEach(({ page }) => {
  problems.length = 0;
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  page.on('pageerror', (error) => problems.push(error.message));
});
test.afterEach(() => expect(problems).toEqual([]));

const svg = (width: number, height: number, inside: string) => ({
  mimeType: 'image/svg+xml',
  buffer: Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${inside}</svg>`,
  ),
});
/** From red to green, and from dark to light. */
const FIRST = {
  name: 'first.svg',
  ...svg(
    300,
    200,
    '<defs><linearGradient id="a"><stop stop-color="#f20"/><stop offset="1" stop-color="#1a4"/></linearGradient><linearGradient id="b" x2="0" y2="1"><stop/><stop offset="1" stop-color="#fff"/></linearGradient></defs><rect width="300" height="200" fill="url(#a)"/><rect width="300" height="200" fill="url(#b)" opacity=".6"/>',
  ),
};
/** A pale disc on dark, taller than it is wide. */
const SECOND = {
  name: 'second.svg',
  ...svg(200, 400, '<rect width="200" height="400" fill="#123"/><circle cx="100" cy="200" r="45" fill="#fed"/>'),
};

const drawn = (page: Page) => page.evaluate(() => window.imgsvg.drawn());
const source = (page: Page) => page.evaluate(() => window.imgsvg.svg());
const group = (page: Page) => page.locator('#rebuild');
const word = (page: Page) => page.locator('#rebuild-word');
const button = (page: Page, name: string) => group(page).getByRole('button', { name, exact: true });

const recolour = (page: Page) => group(page).getByRole('slider', { name: 'Recolour', exact: true });

/** How light the drawing is, 0 to 255, at some places in it, each averaged over a small square. */
const lights = (page: Page, places: [number, number][]) =>
  page.evaluate(async (at) => {
    const { width, height, data } = await window.imgsvg.pixels(1);
    return at.map(([x, y]) => {
      let sum = 0;
      for (let dy = -15; dy < 15; dy++)
        for (let dx = -15; dx < 15; dx++) {
          const from = (Math.floor(y * height + dy) * width + Math.floor(x * width + dx)) * 4;
          sum += (data[from]! + data[from + 1]! + data[from + 2]!) / 3;
        }
      return sum / 900;
    });
  }, places);

async function open(page: Page, draw: Kind, settings = 'across=30&variance=0') {
  await page.goto(`/?draw=${draw}#${settings}`);
  await page.locator('#file').setInputFiles(FIRST);
  await expect(page.locator('#picture-name')).toHaveText('first.svg');
  await drawn(page);
}
async function chooseSecond(page: Page) {
  await page.getByLabel('Choose second picture').setInputFiles(SECOND);
  await expect(page.locator('#second-name')).toHaveText('second.svg');
  await expect(page.locator('#second-name')).toBeVisible();
  await drawn(page);
}

test('a second picture is made from the tiles of the first, and taken away again', async ({ page, draw }) => {
  await page.goto(`/?draw=${draw}#across=30`);
  await expect(page.getByLabel('Choose second picture')).toBeDisabled();
  await expect(word(page)).toHaveText('Open a first picture to begin.');
  await open(page, draw);
  await expect(word(page)).toBeHidden();
  await expect(group(page).getByRole('radio', { name: 'Rebuilt' })).toBeHidden();
  const plain = await source(page);
  const address = page.url();

  await chooseSecond(page);
  await expect(group(page).getByRole('radio', { name: 'Rebuilt' })).toBeChecked();
  await expect(page.locator('#mosaic')).toHaveAttribute('aria-label', /^The second picture, made from the first one's/);
  const [middle, corner] = await lights(page, [
    [0.5, 0.5],
    [0.1, 0.15],
  ]);
  expect(middle! - corner!).toBeGreaterThan(60);
  await expect(recolour(page)).toHaveValue('100');
  const second = await source(page);
  await recolour(page).fill('0');
  await drawn(page);
  const rebuilt = await source(page);
  expect(rebuilt).not.toBe(second);
  const fills = (file: string) => [...file.matchAll(/fill="(#\w{6})"\/>\n?(?!<use.*<rect)/g)].map(([, fill]) => fill).sort(); // prettier-ignore
  expect(fills(rebuilt)).toEqual(fills(plain));
  expect(rebuilt).not.toBe(plain);
  await expect(page.locator('#status')).toContainText('KB');

  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download SVG' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('imgsvg-hex-rebuilt.svg');
  expect(await readFile(await download.path(), 'utf8')).toBe(rebuilt);

  await group(page).getByRole('radio', { name: 'First' }).check();
  await drawn(page);
  expect(await source(page)).toBe(plain);
  await group(page).getByRole('radio', { name: 'Rebuilt' }).check();
  await drawn(page);
  expect(await source(page)).toBe(rebuilt);

  await button(page, 'Remove').click();
  await drawn(page);
  expect(await source(page)).toBe(plain);
  await expect(button(page, 'Play')).toBeHidden();
  await expect(page.locator('#second-file')).toBeFocused();
  expect(page.url()).toBe(address);
});

test('settings change what is rebuilt, and end the same however they were come to', async ({ page, draw }) => {
  await open(page, draw);
  await chooseSecond(page);
  await page.getByRole('radio', { name: 'Penrose' }).check();
  const across = page.getByRole('slider', { name: 'Across', exact: true });
  await across.evaluate(async (input: HTMLInputElement) => {
    for (const value of [60, 50, 44, 40]) {
      input.value = String(value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(requestAnimationFrame);
    }
  });
  await drawn(page);
  await expect(page.locator('#mosaic')).toHaveAttribute('aria-label', /second picture.*Penrose, 40 tiles across/);
  const dragged = await source(page);
  await page.goto('about:blank');
  await open(page, draw, 'shape=penrose&across=40&variance=0');
  await chooseSecond(page);
  expect(await source(page)).toBe(dragged);
});

test('the tiles are recoloured as far as is asked, in the drawing and the file, and nothing else is', async ({
  page,
  draw,
}) => {
  await open(page, draw);
  await chooseSecond(page);
  const address = page.url();
  const box = group(page).getByLabel('Recolour, as a number');
  await expect(box).toHaveValue('100');
  /** The mean of each channel in the middle, where the second picture is #fed, and by the edge, where it is #123. */
  const colours = () =>
    page.evaluate(async () => {
      const { width, height, data } = await window.imgsvg.pixels(2);
      return [0.5, 0.1].map((part) => {
        const [x, y] = [Math.floor(width * part), Math.floor(height * part)];
        const sums = [0, 0, 0];
        for (let dy = -10; dy < 10; dy++)
          for (let dx = -10; dx < 10; dx++)
            for (let c = 0; c < 3; c++) sums[c]! += data[((y + dy) * width + x + dx) * 4 + c]! / 400;
        return sums;
      });
    });
  const far = (seen: number[][]) =>
    [[255, 238, 221], [17, 34, 51]].flatMap((want, i) => want.map((value, c) => Math.abs(value - seen[i]![c]!))).reduce((a, b) => a + b); // prettier-ignore
  const off: number[] = [];
  const files = new Set<string>();
  for (const to of ['0', '50', '100']) {
    await box.fill(to);
    await expect(recolour(page)).toHaveValue(to);
    await drawn(page);
    off.push(far(await colours()));
    files.add(await source(page));
  }
  expect(files.size).toBe(3);
  expect(off[1]).toBeLessThan(off[0]! * 0.8);
  expect(off[2]).toBeLessThan(off[1]!);
  // All of the second picture's colours are two, at the last, and those where its edge runs.
  const fills = new Set((await source(page)).match(/#\w{6}/g));
  expect(fills.has('#ffeedd') && fills.has('#112233')).toBe(true);
  await expect(page.locator('#status')).toContainText('KB');

  await box.fill('250');
  await box.press('Enter');
  await expect(box).toHaveValue('100');
  await recolour(page).press('ArrowLeft');
  await expect(box).toHaveValue('99');
  expect(page.url()).toBe(address);

  // The first picture has nothing to do with it.
  await group(page).getByRole('radio', { name: 'First' }).check();
  await drawn(page);
  const first = await source(page);
  await recolour(page).fill('20');
  await drawn(page);
  expect(await source(page)).toBe(first);
});

test('the motion is told how to go, by the keyboard too', async ({ page, draw }) => {
  await open(page, draw);
  await chooseSecond(page);
  const motion = group(page).getByRole('group', { name: 'Motion' });
  const menu = (name: string) => motion.getByRole('combobox', { name, exact: true });
  const slider = (name: string) => motion.getByRole('slider', { name, exact: true });
  const at = (moment: number) =>
    page.evaluate(async (when) => {
      await window.imgsvg.rebuild(when);
      return (await window.imgsvg.pixels(0.5)).data.join();
    }, moment);
  const values = () => Promise.all(['Duration', 'Pause', 'Spread', 'Curve', 'Spin'].map((name) => slider(name).inputValue())); // prettier-ignore
  await expect(menu('Movement')).toHaveValue('sweep');
  await expect(menu('Direction')).toHaveValue('left');
  expect(await values()).toEqual(['3.6', '1.2', '32', '8', '0']);
  const [first, plain, last] = [await at(0), await at(0.4), await at(1)];

  // Each changes the way there, and none the ends.
  const seen = new Set([plain]);
  await menu('Direction').selectOption('From the bottom right');
  seen.add(await at(0.4));
  await slider('Spread').press('End');
  seen.add(await at(0.4));
  await slider('Curve').press('End');
  seen.add(await at(0.4));
  await slider('Spin').press('ArrowRight');
  seen.add(await at(0.4));
  expect(seen.size).toBe(5);
  expect([await at(0), await at(1)]).toEqual([first, last]);

  // Another movement brings its own, and keeps what is not its own.
  await motion.getByLabel('Duration, as a number').fill('2.5');
  await menu('Movement').selectOption('Swirl');
  await expect(menu('Direction')).toHaveValue('out');
  expect(await values()).toEqual(['2.5', '1.2', '43', '45', '1']);
  await menu('Movement').selectOption('Scatter');
  await expect(menu('Direction')).toBeDisabled();
  await expect(page.locator('#scatter-hint')).toBeVisible();
  await menu('Movement').selectOption('Flip');
  await expect(menu('Direction')).toBeEnabled();
  await expect(slider('Curve')).toBeDisabled();
  await expect(page.locator('#flip-hint')).toBeVisible();
  seen.add(await at(0.4));
  expect(seen.size).toBe(6);
  expect([await at(0), await at(1)]).toEqual([first, last]);

  // Numbers are held to their limits and to tenths.
  await expect(page.locator('#film-length')).toHaveText('The video is 7.4 seconds long.');
  const pause = motion.getByLabel('Pause, as a number');
  await pause.fill('0.349');
  await pause.press('Enter');
  await expect(pause).toHaveValue('0.3');
  await pause.fill('99');
  await pause.press('Enter');
  await expect(pause).toHaveValue('5');
  await expect(slider('Pause')).toHaveValue('5');
  await expect(page.locator('#film-length')).toHaveText('The video is 15 seconds long.');
});

test('a change to the motion while it plays lets it go on from where it is', async ({ page, draw }) => {
  await open(page, draw);
  await chooseSecond(page);
  const look = () => page.evaluate(async () => (await window.imgsvg.pixels(0.5)).data.join());
  const ends = [await look()];
  await group(page).getByRole('radio', { name: 'First' }).check();
  await drawn(page);
  ends.push(await look());
  await group(page).getByLabel('Pause, as a number').fill('0');
  await group(page).getByLabel('Duration, as a number').fill('10');
  await button(page, 'Play').click();
  await expect.poll(async () => ends.includes(await look())).toBe(false);
  for (const name of ['Duration', 'Pause', 'Spread', 'Curve', 'Spin']) {
    await group(page).getByRole('slider', { name, exact: true }).press('ArrowRight');
    // It is on its way still, and neither back at an end nor stopped.
    expect(ends).not.toContain(await look());
    await expect(button(page, 'Stop')).toBeVisible();
  }
  const seen = await look();
  await expect.poll(look).not.toBe(seen);
  await button(page, 'Stop').click();
});

test('a video is as long as the motion', async ({ page, draw }) => {
  await open(page, draw, 'across=12&variance=0&shape=square');
  await chooseSecond(page);
  await group(page).getByLabel('Duration, as a number').fill('1');
  await group(page).getByLabel('Pause, as a number').fill('0');
  await group(page).getByRole('combobox', { name: 'Movement' }).selectOption('Flip');
  const downloading = page.waitForEvent('download', { timeout: 30_000 });
  await button(page, 'Save video').click();
  const bytes = await readFile(await (await downloading).path());
  // How many frames there are is said in the table of their sizes, after its name, its version and one size for all.
  expect(bytes.readUInt32BE(bytes.indexOf('stsz') + 12)).toBe(60);
});

test('recolouring what moves lets it go on, and calls off a video', async ({ page, draw }) => {
  await open(page, draw);
  await chooseSecond(page);
  await button(page, 'Play').click();
  await recolour(page).fill('100');
  await expect(button(page, 'Stop')).toBeVisible();
  const look = () => page.evaluate(async () => (await window.imgsvg.pixels(0.5)).data.join());
  const seen = await look();
  await expect.poll(look).not.toBe(seen);
  await button(page, 'Stop').click();
  await button(page, 'Save video').click();
  await expect(button(page, 'Cancel')).toBeVisible();
  await recolour(page).fill('10');
  await expect(button(page, 'Save video')).toBeVisible();
});

test('the ends look like the two pictures that were chosen, with nothing set', async ({ page, draw }) => {
  await open(page, draw);
  const alone = await source(page);
  await chooseSecond(page);
  const rebuilt = await source(page);
  await group(page).getByRole('radio', { name: 'First' }).check();
  await drawn(page);
  expect(await source(page)).toBe(alone);
  // The second by itself, of the proportions it is cropped to. In colours alone, as its edge may be sampled otherwise.
  await page.locator('#second-remove').click();
  const cropped = SECOND.buffer.toString().replace(/width="200" height="400" viewBox="0 0 200 400"/, 'width="300" height="200" viewBox="0 133.333 200 133.333"'); // prettier-ignore
  await page.locator('#file').setInputFiles({ ...SECOND, name: 'cropped.svg', buffer: Buffer.from(cropped) });
  await expect(page.locator('#picture-name')).toHaveText('cropped.svg');
  await drawn(page);
  const count = (file: string, colour: string) => file.split(colour).length;
  const itself = await source(page);
  for (const colour of ['#ffeedd', '#112233']) {
    expect(count(itself, colour)).toBeGreaterThan(20);
    expect(Math.abs(count(rebuilt, colour) - count(itself, colour))).toBeLessThan(count(itself, colour) * 0.05);
  }
});

test('a second file that is not a picture is refused, and the last one stays', async ({ page, draw }) => {
  await open(page, draw);
  await chooseSecond(page);
  const before = await source(page);
  await page.locator('#second-file').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('no') }); // prettier-ignore
  await expect(word(page)).toContainText('notes.txt is not a picture');
  await expect(page.locator('#second-name')).toHaveText('second.svg');
  expect(await source(page)).toBe(before);
});

test('the tiles go there and back until they are stopped, by the keyboard too', async ({ page, draw }) => {
  await open(page, draw);
  await chooseSecond(page);
  const look = () => page.evaluate(async () => (await window.imgsvg.pixels(0.5)).data.join());
  const rebuilt = await look();
  expect(await look()).toBe(rebuilt);
  await button(page, 'Play').press('Enter');
  await expect(button(page, 'Stop')).toBeFocused();
  await expect.poll(look).not.toBe(rebuilt);
  const seen = await look();
  await expect.poll(look).not.toBe(seen);
  await button(page, 'Stop').press('Space');
  await expect(button(page, 'Play')).toBeFocused();
  await drawn(page);
  expect(await look()).toBe(rebuilt);

  // A changed setting stops it as well, and shows what it says.
  await button(page, 'Play').click();
  await expect.poll(look).not.toBe(rebuilt);
  await page.getByRole('slider', { name: 'Gap', exact: true }).fill('3');
  await expect(button(page, 'Play')).toBeVisible();
  await drawn(page);
  const still = await look();
  await page.waitForTimeout(200);
  expect(await look()).toBe(still);
});

test('the ends of the movement are the two pictures', async ({ page, draw }) => {
  await open(page, draw);
  await chooseSecond(page);
  const at = (moment: number) =>
    page.evaluate(async (when) => {
      await window.imgsvg.rebuild(when);
      return (await window.imgsvg.pixels(0.5)).data.join();
    }, moment);
  const [first, last] = [await at(0), await at(1)];
  await group(page).getByRole('radio', { name: 'First' }).check();
  await drawn(page);
  expect(await page.evaluate(async () => (await window.imgsvg.pixels(0.5)).data.join())).toBe(first);
  await group(page).getByRole('radio', { name: 'Rebuilt' }).check();
  await drawn(page);
  expect(await page.evaluate(async () => (await window.imgsvg.pixels(0.5)).data.join())).toBe(last);
});

/**
 * Averages a picture of 1080 by 720 over squares, where the smoothing of edges and the loss in a video tell for little.
 * A browser asked to shrink a video may do it by leaving pixels out.
 */
const averager = () => (data: ArrayLike<number>) => {
  const sums = new Array<number>(30 * 20 * 3).fill(0);
  for (let at = 0; at < 1080 * 720; at++) {
    const square = Math.floor((at % 1080) / 36) + Math.floor(at / 1080 / 36) * 30;
    for (let c = 0; c < 3; c++) sums[square * 3 + c]! += data[at * 4 + c]! / 36 ** 2;
  }
  return sums;
};

test('a video is saved that a browser plays, with the frames of the preview', async ({ page, draw, context }) => {
  test.setTimeout(90_000);
  await open(page, draw, 'across=20&variance=0&shape=square');
  await chooseSecond(page);
  const downloading = page.waitForEvent('download', { timeout: 60_000 });
  await button(page, 'Save video').click();
  await expect(button(page, 'Cancel')).toBeVisible();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('imgsvg-square.mp4');
  await expect(word(page)).toHaveText('The video is saved.');
  await expect(button(page, 'Save video')).toBeEnabled();
  const video = (await readFile(await download.path())).toString('base64');

  // Halfway there is 3 seconds in, and halfway back 7.8.
  const wanted = await page.evaluate(
    async (average) => {
      const found = [];
      for (const moment of [0, 0.5, 1, 0.5]) {
        await window.imgsvg.rebuild(moment);
        // As large as the video is.
        found.push(average((await window.imgsvg.pixels(1080 / (20 * 13))).data));
      }
      return found;
    },
    await page.evaluateHandle(averager),
  );
  // The page's own headers would not have a video on it.
  const player = await context.newPage();
  const found = await player.evaluate(
    async ([base64, averages, average]) => {
      const film = document.createElement('video');
      film.muted = true;
      film.src = `data:video/mp4;base64,${base64}`;
      await new Promise((resolve, reject) => {
        film.onloadeddata = resolve;
        film.onerror = () => reject(new Error(film.error?.message));
      });
      const off = [];
      for (const [i, time] of [0.5, 3.01, 5.4, 7.81].entries()) {
        film.currentTime = time;
        await new Promise((resolve) => (film.onseeked = resolve));
        const canvas = Object.assign(document.createElement('canvas'), { width: 1080, height: 720 });
        const context = canvas.getContext('2d', { willReadFrequently: true })!;
        context.drawImage(film, 0, 0);
        const [a, b] = [average(context.getImageData(0, 0, 1080, 720).data), averages[i]!];
        off.push(a.reduce((sum, value, j) => sum + Math.abs(value - b[j]!), 0) / a.length);
      }
      return { size: [film.videoWidth, film.videoHeight], lasts: film.duration, off };
    },
    [video, wanted, await player.evaluateHandle(averager)] as const,
  );
  console.log(`film: ${JSON.stringify(found)}`);
  expect(found.size).toEqual([1080, 720]);
  expect(found.lasts).toBeCloseTo(9.6, 2);
  for (const off of found.off) expect(off).toBeLessThan(1.5);
});

test('a video is called off, by its button and by a change', async ({ page, draw }) => {
  await open(page, draw, 'across=60');
  await chooseSecond(page);
  let saved = 0;
  page.on('download', () => saved++);
  await button(page, 'Save video').click();
  await button(page, 'Cancel').click();
  await expect(button(page, 'Save video')).toBeVisible();
  await expect(word(page)).toBeHidden();
  await button(page, 'Save video').click();
  await page.getByRole('slider', { name: 'Gap', exact: true }).fill('3');
  await expect(button(page, 'Save video')).toBeVisible();
  await drawn(page);
  await page.waitForTimeout(500);
  expect(saved).toBe(0);
  await expect(word(page)).toBeHidden();
});

test('a browser that makes no video says so, and does the rest', async ({ page, draw }) => {
  await page.addInitScript(() => Reflect.deleteProperty(window, 'VideoEncoder'));
  await open(page, draw);
  await chooseSecond(page);
  await expect(button(page, 'Save video')).toBeDisabled();
  await expect(word(page)).toHaveText('This browser cannot make a video.');
  await expect(button(page, 'Play')).toBeEnabled();
});

test('a clear background is said to be black in a video', async ({ page, draw }) => {
  await open(page, draw, 'across=20&background=none');
  await chooseSecond(page);
  await expect(page.locator('#clear-hint')).toBeVisible();
  await page.getByRole('radio', { name: 'White' }).check();
  await expect(page.locator('#clear-hint')).toBeHidden();
});

test('what moves goes on after the graphics context is lost and given back', async ({ page, draw }) => {
  test.skip(draw === 'canvas', 'It has none to lose.');
  await open(page, draw);
  await chooseSecond(page);
  await button(page, 'Play').click();
  expect(await page.evaluate(() => window.imgsvg.loseContext(200))).toBe(true);
  await expect.poll(() => page.evaluate(() => window.imgsvg.lost())).toBe(false);
  await expect(button(page, 'Stop')).toBeVisible();
  const look = () => page.evaluate(async () => (await window.imgsvg.pixels(0.5)).data.join());
  const seen = await look();
  await expect.poll(look).not.toBe(seen);
  expect(await page.evaluate(() => window.imgsvg.renderer())).toBe('webgl');
});

for (const width of [375, 320]) {
  test(`all of it is worked on a phone ${width} wide`, async ({ page, draw }) => {
    await page.setViewportSize({ width, height: 700 });
    await open(page, draw);
    await page.getByRole('button', { name: 'Rebuild' }).click();
    await chooseSecond(page);
    for (const control of await group(page).locator('button:visible, .button:visible, select, .choice label').all()) {
      const box = (await control.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(42);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await button(page, 'Play').click();
    await button(page, 'Stop').click();
  });
}
