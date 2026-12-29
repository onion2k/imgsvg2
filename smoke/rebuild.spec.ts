/** The Video panel, worked on the built page: one picture that moves, others made from its tiles, and the video of either. */
import { readFile } from 'node:fs/promises';
import { expect, test as base, type Page } from '@playwright/test';
import type { Kind } from '../src/draw/engine';

declare global {
  interface Window {
    /** The pause in each entry written to the shelf. */
    puts: (number | undefined)[];
  }
}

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
/** The panel, and the strip under the canvas, which belongs with it. */
const both = (page: Page) => page.locator('#rebuild, #pictures');
const button = (page: Page, name: string) => both(page).getByRole('button', { name, exact: true });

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
const add = (page: Page) => page.getByLabel('Add pictures');
const row = (page: Page, name: string) => both(page).getByRole('radio', { name, exact: true });
async function chooseSecond(page: Page) {
  await add(page).setInputFiles(SECOND);
  await expect(row(page, '2 second.svg')).toBeChecked();
  await expect(row(page, '2 second.svg')).toBeVisible();
  await drawn(page);
}

test('a second picture is made from the tiles of the first, and taken away again', async ({ page, draw }) => {
  await page.goto(`/?draw=${draw}#across=30`);
  await expect(add(page)).toBeDisabled();
  for (const name of ['Play', 'Save video']) await expect(button(page, name)).toBeDisabled();
  await expect(word(page)).toHaveText('Open a first picture to begin.');
  await open(page, draw);
  await expect(word(page)).toBeHidden();
  await expect(row(page, '2 second.svg')).toBeHidden();
  await expect(recolour(page)).toBeHidden();
  const plain = await source(page);
  const address = page.url();

  await chooseSecond(page);
  await expect(row(page, '2 second.svg')).toBeChecked();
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

  await row(page, '1 first.svg').check();
  await drawn(page);
  expect(await source(page)).toBe(plain);
  await row(page, '2 second.svg').check();
  await drawn(page);
  expect(await source(page)).toBe(rebuilt);

  await button(page, 'Remove second.svg').click();
  await drawn(page);
  expect(await source(page)).toBe(plain);
  await expect(recolour(page)).toBeHidden();
  await expect(button(page, 'Play')).toBeEnabled();
  await expect(add(page)).toBeFocused();
  expect(page.url()).toBe(address);
});

test('a picture after the first is cropped or whole, each for itself', async ({ page, draw }) => {
  const proportions = (name: string) =>
    group(page).getByRole('radiogroup', { name: 'Proportions' }).getByRole('radio', { name, exact: true });
  const part = page.locator('#proportions-row');
  // White, with a blue edge all round, and much wider than the first: cropped, its two ends are cut off.
  const inside =
    '<rect width="800" height="200" fill="#15c"/><rect x="40" y="20" width="720" height="160" fill="#fff"/>';
  const title = { name: 'title.svg', ...svg(800, 200, inside) };
  // In turn, from the left: its end, its middle, and the space over it.
  const places: [number, number][] = [[0.02, 0.5], [0.5, 0.5], [0.5, 0.1]]; // prettier-ignore
  await open(page, draw, 'across=60&variance=0&shape=square');
  await expect(part).toBeHidden();
  await add(page).setInputFiles(title);
  await expect(row(page, '2 title.svg')).toBeChecked();
  await expect(proportions('Crop')).toBeChecked();
  await expect(page.locator('#whole-hint')).toBeHidden();
  await drawn(page);
  const cropped = await source(page);
  const [end, middle, over] = await lights(page, places);
  expect(Math.min(end!, middle!)).toBeGreaterThan(200);
  expect(over!).toBeLessThan(200);

  // By the keyboard.
  await proportions('Crop').focus();
  await page.keyboard.press('ArrowRight');
  await expect(proportions('Whole')).toBeChecked();
  await expect(proportions('Whole')).toBeFocused();
  await expect(page.locator('#whole-hint')).toBeVisible();
  await drawn(page);
  const whole = await source(page);
  expect(whole).not.toBe(cropped);
  const now = await lights(page, places);
  expect(now[1]!).toBeGreaterThan(200);
  for (const light of [now[0]!, now[2]!]) expect(light).toBeLessThan(140);
  // The space is of the colour of its edge.
  expect(whole.match(/#1155cc/g)!.length).toBeGreaterThan(500);

  // It is only this one's, and the first, which the rest are fitted to, has no such choice.
  await add(page).setInputFiles(SECOND);
  await expect(row(page, '3 second.svg')).toBeChecked();
  await expect(proportions('Crop')).toBeChecked();
  await row(page, '1 first.svg').check();
  await expect(part).toBeHidden();
  await row(page, '3 second.svg').check();
  await button(page, 'Move second.svg earlier').click();
  await row(page, '3 title.svg').check();
  await expect(proportions('Whole')).toBeChecked();
  await drawn(page);
  expect(await source(page)).toBe(whole);

  await proportions('Crop').check();
  await drawn(page);
  expect(await source(page)).toBe(cropped);
});

test('proportions changed while it plays or films stop it, and it can be begun again', async ({ page, draw }) => {
  await open(page, draw);
  await chooseSecond(page);
  const proportions = (name: string) =>
    group(page).getByRole('radiogroup', { name: 'Proportions' }).getByRole('radio', { name, exact: true });
  await button(page, 'Play').click();
  await proportions('Whole').check();
  await expect(button(page, 'Play')).toBeVisible();
  await button(page, 'Save video').click();
  await proportions('Crop').check();
  await expect(button(page, 'Save video')).toBeVisible();
  await expect(word(page)).toBeHidden();
  await button(page, 'Play').click();
  await expect(button(page, 'Stop')).toBeVisible();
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
  await row(page, '1 first.svg').check();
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
  await expect(menu('Movement')).toHaveValue('fade');
  await menu('Movement').selectOption('Sweep');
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
  await expect(page.locator('#way-hint')).toHaveText('Scatter goes all over, so it has no direction.');
  await menu('Movement').selectOption('Flip');
  await expect(menu('Direction')).toBeEnabled();
  await expect(slider('Curve')).toBeDisabled();
  await expect(page.locator('#place-hint')).toHaveText(/^Tiles that flip/);
  seen.add(await at(0.4));
  expect(seen.size).toBe(6);
  expect([await at(0), await at(1)]).toEqual([first, last]);

  // Numbers are held to their limits and to tenths.
  await expect(page.locator('#film-length')).toHaveText('The video is 7.4 seconds long, 1080 × 720.');
  const pause = motion.getByLabel('Pause, as a number');
  await pause.fill('0.349');
  await pause.press('Enter');
  await expect(pause).toHaveValue('0.3');
  await pause.fill('99');
  await pause.press('Enter');
  await expect(pause).toHaveValue('5');
  await expect(slider('Pause')).toHaveValue('5');
  await expect(page.locator('#film-length')).toHaveText('The video is 15 seconds long, 1080 × 720.');
});

test('a video starts with a fade, and the calm movements are chosen as any other, by the keyboard too', async ({
  page,
  draw,
}) => {
  await open(page, draw);
  await chooseSecond(page);
  const movement = menu(page, 'Movement');
  await expect(movement.locator('optgroup')).toHaveCount(2);
  const names = (label: string) => movement.locator(`optgroup[label="${label}"] option`).allTextContents();
  expect(await names('Tiles stay')).toEqual(['Fade', 'Wash', 'Speckle', 'Shrink', 'By light']);
  expect(await names('Tiles move')).toEqual(['Sweep', 'Swirl', 'Scatter', 'Flip']);
  await expect(movement).toHaveValue('fade');
  const [wayHint, placeHint] = [page.locator('#way-hint'), page.locator('#place-hint')];
  await expect(wayHint).toHaveText('Fade is all at once, so it has no direction.');
  await expect(placeHint).toHaveText(/no spread, curve or spin/);
  for (const name of ['Spread', 'Curve', 'Spin']) await expect(slide(page, name)).toBeDisabled();
  await expect(slide(page, 'Duration')).toBeEnabled();

  const ends = [await seenAt(page, 0), await seenAt(page, 1)];
  const seen = new Set([await seenAt(page, 0.4)]);
  const usually: [string, string, boolean][] = [
    ['Wash', '45', true],
    ['Speckle', '22', false],
    ['Shrink', '30', true],
    ['By light', '40', true],
    ['Wash', '45', true],
  ];
  for (const [name, spread, goes] of usually) {
    await movement.selectOption(name);
    await expect(slide(page, 'Spread')).toHaveValue(spread);
    await expect(slide(page, 'Spread')).toBeEnabled();
    for (const other of ['Curve', 'Spin']) await expect(slide(page, other)).toBeDisabled();
    await expect(placeHint).toHaveText('Tiles stay where they are, so there is no curve or spin.');
    if (goes) await expect(wayHint).toBeHidden();
    else await expect(wayHint).toHaveText('Speckle goes all over, so it has no direction.');
    await expect(menu(page, 'Direction')).toBeEnabled({ enabled: goes });
    seen.add(await seenAt(page, 0.4));
    expect([await seenAt(page, 0), await seenAt(page, 1)]).toEqual(ends);
  }
  expect(seen.size).toBe(5);
  await movement.focus();
  await page.keyboard.type('By');
  await expect(movement).toHaveValue('light');
  await expect(menu(page, 'Direction').locator('option')).toHaveText(['Dark first', 'Bright first']);
  await menu(page, 'Direction').selectOption('Bright first');
  seen.add(await seenAt(page, 0.4));
  expect(seen.size).toBe(6);
  await movement.selectOption('Sweep');
  await expect(placeHint).toBeHidden();
  for (const name of ['Spread', 'Curve', 'Spin']) await expect(slide(page, name)).toBeEnabled();
});

test('framings change as the picture is come to, in place or by turning over', async ({ page, draw }) => {
  await open(page, draw, 'across=20&variance=0&shape=square');
  await answer(page, 'Build', 'None').check();
  const [movement, whose] = [menu(page, 'Movement'), menu(page, 'For')];
  const length = page.locator('#film-length');
  await expect(movement).toBeDisabled();
  await camera(page).selectOption('Framings');
  // What nothing else would use is there for the framings.
  await expect(movement).toBeEnabled();
  await expect(length).toContainText('10 seconds');
  const seen = [await held(page, 4)];
  await movement.selectOption('Wash');
  await expect(length).toContainText('10 seconds');
  seen.push(await held(page, 4));
  await movement.selectOption('Sweep');
  await expect(length).toContainText('8.6 seconds');
  seen.push(await held(page, 3.65));
  expect(new Set(seen).size).toBe(3);
  // The camera of the first is not that of the second, and so nor is the way.
  await chooseSecond(page);
  await expect(whose.locator('option')).toHaveText(['All pictures', '1 first.svg', '2 second.svg']);
  await row(page, '1 first.svg').check();
  await camera(page).selectOption('Still');
  // Nothing comes to it now, though it stands for a time that can be its own.
  await whose.selectOption('1 first.svg');
  await expect(movement).toBeDisabled();
  await expect(slide(page, 'Duration')).toBeDisabled();
  await expect(slide(page, 'Pause')).toBeEnabled();
  await whose.selectOption('All pictures');
  await expect(movement).toBeEnabled();
  await expect(slide(page, 'Duration')).toBeEnabled();
  await camera(page).selectOption('Framings');
  // The first goes somewhere now, but all of them still have a Duration.
  await expect(whose).toHaveValue('all');
  await expect(slide(page, 'Duration')).toBeEnabled();
  await whose.selectOption('1 first.svg');
  await movement.selectOption('By light');
  await whose.selectOption('2 second.svg');
  await expect(movement).toHaveValue('sweep');
});

test('what plays keeps its place as its movement is changed', async ({ page, draw }) => {
  await open(page, draw, 'across=20&variance=0');
  await camera(page).selectOption('Framings');
  await chooseSecond(page);
  await button(page, 'Play').click();
  for (const name of ['Sweep', 'By light', 'Flip', 'Shrink', 'Fade']) {
    await menu(page, 'Movement').selectOption(name);
    await expect(button(page, 'Stop')).toBeVisible();
  }
  const seen = await lookNow(page);
  await expect.poll(() => lookNow(page)).not.toBe(seen);
});

test('a fade saved as a video is what the preview showed', async ({ page, draw }) => {
  test.setTimeout(90_000);
  await open(page, draw, 'across=20&variance=0&shape=square&gap=0');
  await chooseSecond(page);
  await group(page).getByLabel('Pause, as a number').fill('0.5');
  await group(page).getByLabel('Duration, as a number').fill('2');
  const downloading = page.waitForEvent('download', { timeout: 60_000 });
  await button(page, 'Save video').click();
  const bytes = await readFile(await (await downloading).path());
  const places: [number, number][] = [[0.2, 0.2], [0.5, 0.5], [0.8, 0.8]]; // prettier-ignore
  const times = [0.2, 1.3, 1.6, 2.7, 4];
  const film = await played(page, bytes, times, places);
  for (const [i, time] of times.entries()) {
    await page.evaluate((when) => window.imgsvg.hold(when), time);
    const seen = await lights(page, places);
    film.seen[i]!.forEach((colour, j) => {
      expect(Math.abs((colour[0]! + colour[1]! + colour[2]!) / 3 - seen[j]!)).toBeLessThan(9);
    });
  }
});

test('a change to the motion while it plays lets it go on from where it is', async ({ page, draw }) => {
  await open(page, draw);
  await chooseSecond(page);
  const look = () => page.evaluate(async () => (await window.imgsvg.pixels(0.5)).data.join());
  const ends = [await look()];
  await row(page, '1 first.svg').check();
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
  await row(page, '1 first.svg').check();
  await drawn(page);
  expect(await source(page)).toBe(alone);
  await row(page, '2 second.svg').check();
  // The second by itself, of the proportions it is cropped to. In colours alone, as its edge may be sampled otherwise.
  await button(page, 'Remove second.svg').click();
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
  await add(page).setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('no') }); // prettier-ignore
  await expect(word(page)).toContainText('notes.txt is not a picture');
  await expect(row(page, '2 second.svg')).toBeChecked();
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
  await row(page, '1 first.svg').check();
  await drawn(page);
  expect(await page.evaluate(async () => (await window.imgsvg.pixels(0.5)).data.join())).toBe(first);
  await row(page, '2 second.svg').check();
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
  // One in which tiles go from place to place.
  await group(page).getByRole('combobox', { name: 'Movement', exact: true }).selectOption('Sweep');
  const downloading = page.waitForEvent('download', { timeout: 60_000 });
  await button(page, 'Save video').click();
  await expect(button(page, 'Cancel')).toBeVisible();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('imgsvg-square.mp4');
  await expect(word(page)).toHaveText('The video is saved.');
  await expect(button(page, 'Save video')).toBeEnabled();
  const video = (await readFile(await download.path())).toString('base64');

  // Halfway there is 3 seconds in, and halfway home 7.8.
  const wanted = await page.evaluate(
    async (average) => {
      const found = [];
      for (const moment of [0, 0.5, 1, 1.5]) {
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
    await page.getByRole('button', { name: 'Video', exact: true }).click();
    await add(page).setInputFiles([SECOND, { ...THIRD, name: `${'a very long name '.repeat(5)}.svg` }]);
    await expect(page.locator('#whose')).toBeVisible();
    const controls = 'button:visible, .button:visible, select:visible, .choice label:visible';
    for (const control of await group(page).locator(controls).all()) {
      const box = (await control.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(42);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await menu(page, 'Camera').selectOption('Drift');
    const spot = (await marker(page).boundingBox())!;
    expect(Math.min(spot.width, spot.height)).toBeGreaterThanOrEqual(44);
    // All five framings there can be, each of them to be chosen with a thumb.
    await menu(page, 'Camera').selectOption('Framings');
    for (let i = 0; i < 3; i++) await button(page, 'Add framing').click();
    for (const control of await page.locator('#filming').locator(controls).all()) {
      const box = (await control.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(31);
      expect(box.height).toBeGreaterThanOrEqual(42);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    const last = (await framed(page, 'Framing 5 of 5').boundingBox())!;
    expect(Math.min(last.width, last.height)).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await button(page, 'Play').click();
    await button(page, 'Stop').click();
  });
}

/** Three more, each unlike the others, and one of them clear about its middle. */
const THIRD = { name: 'third.svg', ...svg(300, 200, '<rect width="300" height="200" fill="#ff8"/><rect width="150" height="200" fill="#026"/>') }; // prettier-ignore
const FOURTH = { name: 'fourth.svg', ...svg(300, 200, '<rect width="300" height="200" fill="#a0c"/><rect width="300" height="90" fill="#cfc"/>') }; // prettier-ignore
const RING = { name: 'ring.svg', ...svg(200, 200, '<circle cx="100" cy="100" r="70" fill="none" stroke="#e40" stroke-width="40"/>') }; // prettier-ignore

const rows = (page: Page) =>
  page.locator('#pictures .picture input').evaluateAll((all) => all.map((one) => one.ariaLabel));
const seenAt = (page: Page, moment: number) =>
  page.evaluate(async (when) => {
    await window.imgsvg.rebuild(when);
    return (await window.imgsvg.pixels(0.5)).data.join();
  }, moment);

test('several pictures are added, moved and taken away, by the keyboard too', async ({ page, draw }) => {
  await open(page, draw);
  await expect.poll(() => rows(page)).toEqual(['1 first.svg']);
  await add(page).setInputFiles([SECOND, THIRD, FOURTH]);
  await expect.poll(() => rows(page)).toEqual(['1 first.svg', '2 second.svg', '3 third.svg', '4 fourth.svg']);
  await expect(row(page, '2 second.svg')).toBeChecked();
  await drawn(page);
  const files = new Map<string, string>();
  for (const name of await rows(page)) {
    await row(page, name!).check();
    await drawn(page);
    files.set(name!.slice(2), await source(page));
  }
  expect(new Set(files.values()).size).toBe(4);
  await expect(page.locator('#mosaic')).toHaveAttribute('aria-label', /^The fourth picture, made from the first one's/);
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download SVG' }).click();
  expect((await downloading).suggestedFilename()).toBe('imgsvg-hex-rebuilt-4.svg');

  // Earlier twice, the keyboard going with it to where it can go no further.
  await expect(button(page, 'Move fourth.svg later')).toBeDisabled();
  await button(page, 'Move fourth.svg earlier').press('Enter');
  await expect(button(page, 'Move fourth.svg earlier')).toBeFocused();
  await expect.poll(() => rows(page)).toEqual(['1 first.svg', '2 second.svg', '3 fourth.svg', '4 third.svg']);
  await button(page, 'Move fourth.svg earlier').press('Enter');
  await expect(button(page, 'Move fourth.svg earlier')).toBeDisabled();
  await expect(row(page, '2 fourth.svg')).toBeFocused();
  await expect(row(page, '2 fourth.svg')).toBeChecked();
  await drawn(page);
  expect(await source(page)).toBe(files.get('fourth.svg'));

  // The one on show gives way to the next, and then to the one before.
  await button(page, 'Remove fourth.svg').press('Enter');
  await expect(row(page, '2 second.svg')).toBeChecked();
  await expect(button(page, 'Remove second.svg')).toBeFocused();
  await row(page, '3 third.svg').check();
  await drawn(page);
  expect(await source(page)).toBe(files.get('third.svg'));
  await button(page, 'Remove third.svg').click();
  await expect(row(page, '2 second.svg')).toBeChecked();
  await expect(button(page, 'Remove second.svg')).toBeFocused();
  await drawn(page);
  expect(await source(page)).toBe(files.get('second.svg'));

  // Another first picture leaves the rest as they are.
  await page.locator('#file').setInputFiles({ ...THIRD, name: 'other.svg' });
  await expect.poll(() => rows(page)).toEqual(['1 other.svg', '2 second.svg']);
  await drawn(page);
  // All the way to its own colours, with no shades to them, it is the same whatever it is made from.
  expect(await source(page)).toBe(files.get('second.svg'));
  await row(page, '1 other.svg').check();
  await drawn(page);
  expect([...files.values()]).not.toContain(await source(page));
});

test('the list can be changed while more pictures are being read', async ({ page, draw }) => {
  const errors: string[] = [];
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  page.on('pageerror', (error) => errors.push(error.message));
  // Each picture after the third there is takes a while to be read.
  await page.addInitScript(() => {
    const decode = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'decode')!.value as () => Promise<void>;
    HTMLImageElement.prototype.decode = async function (this: HTMLImageElement) {
      if (document.querySelectorAll('.picture').length > 2) await new Promise((done) => setTimeout(done, 700));
      return decode.call(this);
    };
  });
  await open(page, draw, 'across=12');
  await add(page).setInputFiles([SECOND, THIRD]);
  await expect(row(page, '3 third.svg')).toBeVisible();
  await add(page).setInputFiles([FOURTH, RING]);
  // Long enough for one of the two to have been read.
  await page.waitForTimeout(1000);
  expect(await rows(page)).toHaveLength(3);
  await row(page, '2 second.svg').check();
  await button(page, 'Remove second.svg').click();
  await drawn(page);
  await expect.poll(() => rows(page)).toEqual(['1 first.svg', '2 third.svg', '3 fourth.svg', '4 ring.svg']);
  await expect(row(page, '3 fourth.svg')).toBeChecked();
  await drawn(page);
  expect(errors).toEqual([]);
});

test('there can be six pictures, and what is left out is said', async ({ page, draw }) => {
  await open(page, draw, 'across=12');
  const text = { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('no') };
  await add(page).setInputFiles([SECOND, text, THIRD, SECOND, FOURTH, RING, THIRD, FOURTH]);
  await expect(word(page)).toContainText('notes.txt is not a picture');
  await expect(word(page)).toContainText('2 more would be past the 6 there can be, so they were left out.');
  expect(await rows(page)).toHaveLength(6);
  await expect(add(page)).toBeDisabled();
  await expect(page.locator('#full-hint')).toBeVisible();
  await row(page, '6 ring.svg').check();
  await button(page, 'Remove ring.svg').click();
  await expect(add(page)).toBeEnabled();
  await expect(page.locator('#full-hint')).toBeHidden();
  await add(page).setInputFiles(RING);
  await expect(row(page, '6 ring.svg')).toBeChecked();
});

test('the tiles go from picture to picture and home, and end at the last where told to', async ({ page, draw }) => {
  await open(page, draw, 'across=20&variance=0');
  await add(page).setInputFiles([SECOND, THIRD]);
  await expect(row(page, '3 third.svg')).toBeVisible();
  await drawn(page);
  const stands: string[] = [];
  for (const name of await rows(page)) {
    await row(page, name!).check();
    await drawn(page);
    stands.push(await page.evaluate(async () => (await window.imgsvg.pixels(0.5)).data.join()));
  }
  for (const moment of [0, 1, 2]) expect(await seenAt(page, moment)).toBe(stands[moment]);
  expect(await seenAt(page, 3)).toBe(stands[0]);
  for (const moment of [0.5, 1.5, 2.5]) expect(stands).not.toContain(await seenAt(page, moment));

  await expect(page.locator('#film-length')).toHaveText('The video is 14.4 seconds long, 1080 × 720.');
  await group(page).getByLabel('Duration, as a number').fill('1');
  await group(page).getByLabel('Pause, as a number').fill('0.2');
  await group(page).getByRole('radio', { name: 'Once' }).check();
  await expect(page.locator('#film-length')).toHaveText('The video is 2.6 seconds long, 1080 × 720.');
  await row(page, '1 first.svg').check();
  await drawn(page);
  await button(page, 'Play').click();
  await expect(button(page, 'Stop')).toBeVisible();
  await expect(button(page, 'Play')).toBeVisible();
  await expect(row(page, '3 third.svg')).toBeChecked();
  await drawn(page);
  const now = () => page.evaluate(async () => (await window.imgsvg.pixels(0.5)).data.join());
  expect(await now()).toBe(stands[2]);
  // Begun again, it sets off from the first.
  await group(page).getByLabel('Duration, as a number').fill('10');
  await group(page).getByLabel('Pause, as a number').fill('5');
  await button(page, 'Play').click();
  await expect.poll(now).not.toBe(stands[2]);
  const unlike = (one: string, other: string) => {
    const others = other.split(',');
    return one.split(',').reduce((sum, value, i) => sum + Math.abs(Number(value) - Number(others[i])), 0);
  };
  const begun = await now();
  expect(unlike(begun, stands[0]!)).toBeLessThan(unlike(begun, stands[2]!) / 2);
  await button(page, 'Stop').click();
});

test('each picture has a motion of its own, or all have the one', async ({ page, draw }) => {
  await open(page, draw, 'across=20&variance=0');
  await chooseSecond(page);
  const whose = page.getByRole('combobox', { name: 'For' });
  const movement = page.getByRole('combobox', { name: 'Movement' });
  const spread = group(page).getByRole('slider', { name: 'Spread', exact: true });
  await expect(whose.locator('option')).toHaveText(['All pictures', '1 first.svg', '2 second.svg']);
  await movement.selectOption('Swirl');
  await add(page).setInputFiles([THIRD, FOURTH]);
  await expect(whose).toBeVisible();
  await drawn(page);
  await expect(whose).toHaveValue('all');
  const moments = [0.4, 1.4, 2.4, 3.4];
  const look = async () => {
    const seen: string[] = [];
    for (const moment of moments) seen.push(await seenAt(page, moment));
    return seen;
  };
  const changed = async (was: string[]) => {
    const now = await look();
    return { now, which: now.map((one, i) => one !== was[i]) };
  };
  const plain = await look();
  await whose.selectOption('3 third.svg');
  await expect(movement).toHaveValue('swirl');
  await movement.selectOption('Flip');
  const second = await changed(plain);
  expect(second.which).toEqual([false, true, false, false]);
  // The last is the way home as well.
  await whose.selectOption('4 fourth.svg');
  await expect(movement).toHaveValue('swirl');
  await spread.press('End');
  const third = await changed(second.now);
  expect(third.which).toEqual([false, false, true, true]);
  // For all, only what is moved is changed.
  await whose.selectOption('All pictures');
  await expect(movement).toHaveValue('swirl');
  await expect(spread).toHaveValue('43');
  await group(page).getByRole('slider', { name: 'Spin', exact: true }).press('ArrowRight');
  expect((await changed(third.now)).which).toEqual([true, true, true, true]);
  await whose.selectOption('3 third.svg');
  await expect(movement).toHaveValue('flip');
  await whose.selectOption('4 fourth.svg');
  await expect(spread).toHaveValue('100');
  // It goes with its picture, and what it is for is forgotten with it.
  await row(page, '4 fourth.svg').check();
  await button(page, 'Move fourth.svg earlier').click();
  await expect(whose.locator('option:checked')).toHaveText('3 fourth.svg');
  await expect(spread).toHaveValue('100');
  await button(page, 'Remove fourth.svg').click();
  await expect(whose).toHaveValue('all');
  await button(page, 'Remove third.svg').click();
  await expect(whose).toBeVisible();
  await button(page, 'Remove second.svg').click();
  await expect(whose).toBeHidden();
});

/** Each piece of the strip: what it is, how long it says it is, and how wide it is. */
const strip = (page: Page) =>
  page.locator('#pictures').evaluate((place) =>
    [...place.querySelectorAll<HTMLElement>('.picture, .crossing, .nothing')].map((piece) => {
      const { left, width } = piece.getBoundingClientRect();
      const words = piece.ariaLabel ?? piece.querySelector('input')?.ariaLabel ?? 'nothing';
      return { words, time: /[\d.]+ s/.exec(piece.textContent)?.[0], left, width };
    }),
  );
const said = async (page: Page) => (await strip(page)).map(({ words, time }) => `${words}: ${time}`);
/** Where the line is, from the left of the first piece. */
const line = (page: Page) =>
  page.evaluate(() => {
    const [mark, piece] = ['.strip-line', '.strip-run > :first-child'].map((what) => document.querySelector(what)!);
    return mark!.getBoundingClientRect().left + 1 - piece!.getBoundingClientRect().left;
  });

test('the strip shows the video in its order, each piece as wide as it is long', async ({ page, draw }) => {
  await open(page, draw, 'across=12');
  await expect(page.locator('#pictures')).toBeHidden();
  await add(page).setInputFiles([SECOND, THIRD]);
  await expect(page.locator('#pictures')).toBeVisible();
  const loop = [
    '1 first.svg: 1.2 s',
    'Fade to 2 second.svg: 3.6 s',
    '2 second.svg: 1.2 s',
    'Fade to 3 third.svg: 3.6 s',
    '3 third.svg: 1.2 s',
  ];
  await expect.poll(() => said(page)).toEqual([...loop, 'Fade home to 1 first.svg: 3.6 s']);
  // The small pictures are let through by the page's own rules, and are there.
  const wide = () =>
    page.locator('.picture img').evaluateAll((all) => all.map((one) => (one as HTMLImageElement).naturalWidth > 100));
  await expect.poll(wide).toEqual([true, true, true]);

  const pieces = await strip(page);
  for (const [i, { left }] of pieces.entries())
    if (i) expect(left).toBeCloseTo(pieces[i - 1]!.left + pieces[i - 1]!.width, 0);
  // 2.4 seconds between them, but for what is fixed: 44 pixels of a picture, and 20 of a crossing.
  const scale = (pieces[1]!.width - 20 - (pieces[0]!.width - 44)) / 2.4;
  expect(scale).toBeGreaterThanOrEqual(23.9);
  await group(page).getByLabel('Pause, as a number').fill('0');
  await expect.poll(async () => (await strip(page))[0]).toMatchObject({ time: '0 s', width: 44 });

  await group(page).getByLabel('Pause, as a number').fill('1.2');
  await answer(page, 'Ending', 'Once').check();
  await expect.poll(() => said(page)).toEqual(loop);
  await answer(page, 'Build', 'In and out').check();
  await expect.poll(() => said(page)).toEqual(['nothing: undefined', 'Fade from nothing to 1 first.svg: 3.6 s', ...loop]); // prettier-ignore
  await answer(page, 'Ending', 'Loop').check();
  await expect.poll(() => said(page)).toEqual([...loop, 'Fade to nothing: 3.6 s', 'nothing: undefined', 'Fade from nothing to 1 first.svg: 3.6 s']); // prettier-ignore
  await menu(page, 'Movement').selectOption('Swirl');
  await expect.poll(async () => (await said(page))[1]).toBe('Swirl to 2 second.svg: 3.6 s');
  // One left is a video of itself, with no order to show.
  for (const name of ['second.svg', 'third.svg']) await button(page, `Remove ${name}`).click();
  await expect(page.locator('#pictures')).toBeHidden();
});

test('a crossing in the strip has the controls be for its motion', async ({ page, draw }) => {
  await open(page, draw, 'across=12');
  await add(page).setInputFiles([SECOND, THIRD]);
  await expect(row(page, '2 second.svg')).toBeChecked();
  await drawn(page);
  const address = page.url();
  const whose = menu(page, 'For');
  await button(page, 'Fade to 2 second.svg').click();
  await expect(whose.locator('option:checked')).toHaveText('2 second.svg');
  await expect(menu(page, 'Movement')).toBeInViewport();
  await menu(page, 'Movement').selectOption('Flip');
  await expect(button(page, 'Flip to 2 second.svg')).toHaveAttribute('aria-pressed', 'true');
  // The last is the way home as well, and both say so.
  await button(page, 'Fade home to 1 first.svg').press('Enter');
  await expect(whose.locator('option:checked')).toHaveText('3 third.svg');
  await expect(button(page, 'Fade home to 1 first.svg')).toBeFocused();
  for (const [name, is] of [
    ['Fade home to 1 first.svg', true],
    ['Fade to 3 third.svg', true],
    ['Flip to 2 second.svg', false],
  ] as const)
    // prettier-ignore
    await expect(button(page, name)).toHaveAttribute('aria-pressed', String(is));
  // By the menu it is the same, and pressed again it is for all.
  await whose.selectOption('2 second.svg');
  await expect(button(page, 'Flip to 2 second.svg')).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Flip to 2 second.svg').click();
  await expect(whose).toHaveValue('all');
  // Nothing in the strip is a setting, or on show for being pressed.
  await expect(row(page, '2 second.svg')).toBeChecked();
  await row(page, '2 second.svg').press('ArrowRight');
  await expect(row(page, '3 third.svg')).toBeChecked();
  await drawn(page);
  await expect(page.locator('#mosaic')).toHaveAttribute('aria-label', /^The third picture/);
  await page.waitForTimeout(300);
  expect(page.url()).toBe(address);
});

test('a line goes along the strip as it plays, which goes on with it until it is scrolled away', async ({
  page,
  draw,
}) => {
  await page.setViewportSize({ width: 375, height: 760 });
  await open(page, draw, 'across=12');
  await page.getByRole('button', { name: 'Video', exact: true }).click();
  await add(page).setInputFiles([SECOND, THIRD, FOURTH]);
  await expect(row(page, '4 fourth.svg')).toBeVisible();
  await group(page).getByLabel('Duration, as a number').fill('2');
  await group(page).getByLabel('Pause, as a number').fill('0.5');
  await row(page, '1 first.svg').check();
  await drawn(page);
  await expect(page.locator('.strip-line')).toBeHidden();
  await button(page, 'Play').click();
  await expect(page.locator('.strip-line')).toBeVisible();
  const along = () => page.locator('.strip-view').evaluate((view) => view.scrollLeft);
  const inSight = async () => {
    const box = (await page.locator('.strip-line').boundingBox())!;
    return box.x >= 0 && box.x <= 375;
  };
  // It sets off from the first, whose crossing begins where its piece ends.
  const [first] = await strip(page);
  expect(await line(page)).toBeGreaterThanOrEqual(first!.width - 1);
  await expect.poll(along, { timeout: 10_000 }).toBeGreaterThan(100);
  expect(await inSight()).toBe(true);
  // Taken back by hand, it is left where it was put.
  await page.locator('.strip-view').evaluate((view) => (view.scrollLeft = 0));
  await page.waitForTimeout(500);
  expect(await inSight()).toBe(false);
  expect(await along()).toBe(0);
  await button(page, 'Stop').click();
  await expect(page.locator('.strip-line')).toBeHidden();
});

const box = async (page: Page, what: string) => (await page.locator(what).boundingBox())!;
/** Takes hold of something in the strip and moves it so far, letting go of it unless told otherwise. */
async function drag(page: Page, what: string, by: number, then: 'up' | 'hold' = 'up') {
  const { x, y, width, height } = await box(page, what);
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width / 2 + by / 2, y + height / 2, { steps: 4 });
  await page.mouse.move(x + width / 2 + by, y + height / 2, { steps: 4 });
  if (then === 'up') await page.mouse.up();
}
const edge = (which: string) => `[data-edge="${which}"]`;
const times = async (page: Page) => (await strip(page)).map(({ time }) => time);

test('a picture has times of its own, by the panel, until all are given one', async ({ page, draw }) => {
  await open(page, draw, 'across=12&variance=0');
  await add(page).setInputFiles([SECOND, THIRD]);
  await expect(row(page, '2 second.svg')).toBeChecked();
  const [whose, pause, duration] = [menu(page, 'For'), slide(page, 'Pause'), slide(page, 'Duration')];
  const length = page.locator('#film-length');
  await expect(length).toContainText('14.4 seconds');
  await whose.selectOption('1 first.svg');
  await expect(duration).toBeDisabled();
  await group(page).getByLabel('Pause, as a number').fill('3');
  await whose.selectOption('3 third.svg');
  await expect(pause).toHaveValue('1.2');
  await group(page).getByLabel('Duration, as a number').fill('1');
  // The way home has the time of the last, as it has its motion.
  await expect.poll(() => times(page)).toEqual(['3 s', '3.6 s', '1.2 s', '1 s', '1.2 s', '1 s']);
  await expect(length).toContainText('11 seconds');
  // It goes with its picture.
  await row(page, '3 third.svg').check();
  await button(page, 'Move third.svg earlier').click();
  await expect.poll(() => times(page)).toEqual(['3 s', '1 s', '1.2 s', '3.6 s', '1.2 s', '3.6 s']);
  await expect(whose.locator('option:checked')).toHaveText('2 third.svg');
  await expect(duration).toHaveValue('1');
  // What nothing was said of follows the rest, and another picture has none of its own.
  await add(page).setInputFiles(FOURTH);
  await expect.poll(() => times(page)).toEqual(['3 s', '1 s', '1.2 s', '3.6 s', '1.2 s', '3.6 s', '1.2 s', '3.6 s']);
  await whose.selectOption('All pictures');
  await group(page).getByLabel('Pause, as a number').fill('2');
  await expect.poll(() => times(page)).toEqual(['2 s', '1 s', '2 s', '3.6 s', '2 s', '3.6 s', '2 s', '3.6 s']);
  await group(page).getByLabel('Duration, as a number').fill('2');
  await expect.poll(async () => new Set(await times(page))).toEqual(new Set(['2 s']));
  // Another first picture begins with none, and the rest keep theirs.
  await whose.selectOption('1 first.svg');
  await group(page).getByLabel('Pause, as a number').fill('5');
  await whose.selectOption('4 fourth.svg');
  await group(page).getByLabel('Pause, as a number').fill('0');
  await page.locator('#file').setInputFiles({ ...RING, name: 'other.svg' });
  await expect(row(page, '1 other.svg')).toBeVisible();
  await expect.poll(() => times(page)).toEqual(['2 s', '2 s', '2 s', '2 s', '2 s', '2 s', '0 s', '2 s']);
});

test('an edge is dragged to change a time, and stays under the pointer', async ({ page, draw }) => {
  await open(page, draw, 'across=12&variance=0');
  await add(page).setInputFiles([SECOND, THIRD]);
  await expect(row(page, '2 second.svg')).toBeChecked();
  await drawn(page);
  const address = page.url();
  const pieces = await strip(page);
  const scale = (pieces[1]!.width - 20) / 3.6;
  // One edge to each time: the way home follows the way to the last.
  await expect(page.locator('.edge')).toHaveCount(5);
  const was = await box(page, edge('pause-0'));
  await drag(page, edge('pause-0'), 60, 'hold');
  const to = Number((1.2 + 60 / scale).toFixed(1));
  await expect.poll(async () => (await times(page))[0]).toBe(`${to} s`);
  // To half a tenth of a second.
  expect(Math.abs((await box(page, edge('pause-0'))).x - was.x - 60)).toBeLessThanOrEqual(0.05 * scale + 0.6);
  // Past the limit it stops, and comes back with the pointer.
  await page.mouse.move(5, was.y + 24);
  await expect.poll(async () => (await times(page))[0]).toBe('0 s');
  await page.mouse.move(was.x + 6 + 60, was.y + 24);
  await expect.poll(async () => (await times(page))[0]).toBe(`${to} s`);
  await page.mouse.up();
  expect((await times(page)).slice(1)).toEqual(['3.6 s', '1.2 s', '3.6 s', '1.2 s', '3.6 s']);
  await menu(page, 'For').selectOption('1 first.svg');
  await expect(slide(page, 'Pause')).toHaveValue(String(to));

  // Escape has it as it was, which for this one is as the rest are.
  await drag(page, edge('duration-1'), -30, 'hold');
  await expect.poll(async () => (await times(page))[1]).not.toBe('3.6 s');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await times(page))[1]).toBe('3.6 s');
  await page.mouse.move(400, 300);
  await page.mouse.up();
  await menu(page, 'For').selectOption('All pictures');
  await group(page).getByLabel('Duration, as a number').fill('2');
  await expect.poll(() => times(page)).toEqual([`${to} s`, '2 s', '1.2 s', '2 s', '1.2 s', '2 s']);
  // Nothing was chosen by it, and it is no setting.
  await expect(row(page, '2 second.svg')).toBeChecked();
  await expect(menu(page, 'For')).toHaveValue('all');
  await page.waitForTimeout(300);
  expect(page.url()).toBe(address);
});

test('what plays is at the same moment as an edge is dragged, and a video is called off', async ({ page, draw }) => {
  await open(page, draw, 'across=12&variance=0');
  await add(page).setInputFiles([SECOND, THIRD]);
  await group(page).getByLabel('Duration, as a number').fill('10');
  await drawn(page);
  await row(page, '1 first.svg').check();
  await drawn(page);
  await button(page, 'Play').click();
  await expect(page.locator('.strip-line')).toBeVisible();
  /** How far along the crossing the line is, which is how far the tiles are. */
  const part = async () => {
    const [first, crossing] = await strip(page);
    return ((await line(page)) - first!.width) / crossing!.width;
  };
  await expect.poll(part).toBeGreaterThan(0.1);
  const before = await part();
  await drag(page, edge('pause-0'), 80);
  const after = await part();
  expect(after).toBeGreaterThanOrEqual(before - 0.01);
  // No more than some two seconds can have gone by, of ten.
  expect(after - before).toBeLessThan(0.3);
  // The line goes with its piece at once, and not a frame after it.
  const moved = await page.evaluate(() => {
    const left = (what: string) => document.querySelector(what)!.getBoundingClientRect().left;
    const along = () => left('.strip-line') - left('.crossing');
    const before = along();
    const pause = document.querySelector<HTMLInputElement>('#pause')!;
    pause.value = '5';
    pause.dispatchEvent(new Event('input', { bubbles: true }));
    return along() - before;
  });
  expect(Math.abs(moved)).toBeLessThan(8);
  await expect(button(page, 'Stop')).toBeVisible();
  await button(page, 'Stop').click();
  await button(page, 'Save video').click();
  await expect(button(page, 'Cancel')).toBeVisible();
  await drag(page, edge('pause-1'), -30);
  await expect(button(page, 'Save video')).toBeVisible();
  // It is called off, and not made before the edge was moved.
  await expect(word(page)).toBeHidden();
});

test('a thumbnail is dragged to another place, but not the first, or before it', async ({ page, draw }) => {
  await open(page, draw, 'across=12&variance=0');
  await add(page).setInputFiles([SECOND, THIRD, FOURTH]);
  await expect(row(page, '4 fourth.svg')).toBeVisible();
  await group(page).getByLabel('Duration, as a number').fill('1');
  await drawn(page);
  const at = (i: number) => `.strip-run > :nth-child(${2 * i - 1})`;
  const middle = async (i: number) => {
    const { x, width } = await box(page, at(i));
    return x + width / 2;
  };
  const order = async () => (await rows(page)).map((name) => name!.slice(2, -4));
  // To the end, with a mark where it would go.
  await drag(page, at(2), (await middle(4)) - (await middle(2)) + 8, 'hold');
  await expect(page.locator('.strip-gap')).toBeVisible();
  await page.mouse.up();
  await expect.poll(order).toEqual(['first', 'third', 'fourth', 'second']);
  await expect(page.locator('.strip-gap')).toBeHidden();
  // It is still what is on show, and one that is not is not chosen by being dragged.
  await expect(row(page, '4 second.svg')).toBeChecked();
  await drag(page, at(3), (await middle(1)) - (await middle(3)) - 20);
  await expect.poll(order).toEqual(['first', 'fourth', 'third', 'second']);
  await expect(row(page, '4 second.svg')).toBeChecked();
  // The first stays, a little way is a press, and Escape leaves all as it was.
  await drag(page, at(1), 300, 'hold');
  await expect(page.locator('.picture.held')).toHaveCount(0);
  await page.mouse.up();
  await drag(page, at(3), (await middle(2)) - (await middle(3)) - 8, 'hold');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(page.locator('.strip-gap')).toBeHidden();
  expect(await order()).toEqual(['first', 'fourth', 'third', 'second']);
  await expect(row(page, '4 second.svg')).toBeChecked();
  await drag(page, at(2), 3);
  await expect(row(page, '2 fourth.svg')).toBeChecked();
  // Taken away while it is dragged, there is nothing to be moved.
  await drag(page, at(2), 200, 'hold');
  await button(page, 'Remove fourth.svg').press('Enter');
  await page.mouse.up();
  await expect.poll(order).toEqual(['first', 'third', 'second']);
});

test('a drag goes on as the strip changes under it, and ends with its picture', async ({ page, draw }) => {
  await open(page, draw, 'across=12&variance=0');
  await add(page).setInputFiles([SECOND, THIRD]);
  await expect(row(page, '3 third.svg')).toBeVisible();
  await group(page).getByLabel('Duration, as a number').fill('1');
  const order = async () => (await rows(page)).map((name) => name!.slice(2, -4));
  const at = (i: number) => `.strip-run > :nth-child(${2 * i - 1})`;
  // Held within its own place as another comes, it stays there.
  await drag(page, at(2), 10, 'hold');
  await add(page).setInputFiles(FOURTH);
  await expect(row(page, '4 fourth.svg')).toBeVisible();
  const held = await box(page, at(2));
  await page.mouse.move(held.x + held.width / 2 + 2, held.y + 24);
  await expect(page.locator('.strip-gap')).toBeHidden();
  // To the end, which is not where it was when it was taken hold of.
  const last = await box(page, at(4));
  await page.mouse.move(last.x + last.width / 2 + 8, held.y + 24, { steps: 4 });
  await page.mouse.up();
  await expect.poll(order).toEqual(['first', 'third', 'fourth', 'second']);

  // Moved by the keyboard as it is held, it is where that put it, and is held no longer.
  await row(page, '2 third.svg').check();
  await drag(page, at(2), 12, 'hold');
  await button(page, 'Move third.svg later').press('Enter');
  await page.mouse.up();
  await expect(page.locator('.picture.held')).toHaveCount(0);
  await expect.poll(order).toEqual(['first', 'fourth', 'third', 'second']);

  // Taken away, there is nothing left to say where it would go, and Escape is free for whatever else has a use for it.
  await drag(page, at(3), 200, 'hold');
  await expect(page.locator('.strip-gap')).toBeVisible();
  await button(page, 'Remove third.svg').press('Enter');
  await expect(page.locator('.strip-gap')).toBeHidden();
  const free = page.evaluate(
    () => new Promise((resolve) => window.addEventListener('keydown', (event) => setTimeout(() => resolve(!event.defaultPrevented)), { once: true })), // prettier-ignore
  );
  await page.keyboard.press('Escape');
  expect(await free).toBe(true);
  await page.mouse.up();
  await expect.poll(order).toEqual(['first', 'fourth', 'second']);
});

test('an edge brought back to where it was is put back by Escape too', async ({ page, draw }) => {
  await open(page, draw, 'across=12&variance=0');
  await add(page).setInputFiles(SECOND);
  await expect(row(page, '2 second.svg')).toBeVisible();
  await button(page, 'Keep second.svg').click();
  await expect(page.locator('#kept-list .name')).toHaveCount(1);
  await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/unbound-method -- It is called on the store it is asked of.
    const put = IDBObjectStore.prototype.put;
    window.puts = [];
    IDBObjectStore.prototype.put = function (value: { pause?: number }) {
      window.puts.push(value.pause);
      return put.call(this, value);
    };
  });
  const { x, y } = await box(page, edge('pause-1'));
  await page.mouse.move(x + 6, y + 24);
  await page.mouse.down();
  await page.mouse.move(x + 46, y + 24, { steps: 20 });
  await expect.poll(async () => (await times(page))[2]).not.toBe('1.2 s');
  await page.mouse.move(x + 6, y + 24, { steps: 20 });
  await expect.poll(async () => (await times(page))[2]).toBe('1.2 s');
  // Every one is the whole file written again, so it is not at every step.
  expect((await page.evaluate(() => window.puts)).length).toBeLessThan(5);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.puts.at(-1) ?? 'none')).toBe('none');
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.puts.at(-1) ?? 'none')).toBe('none');
});

test('a video has each picture for its own time, as the preview does', async ({ page, draw }) => {
  test.setTimeout(90_000);
  await open(page, draw, 'across=40&variance=0&shape=square&gap=0');
  await add(page).setInputFiles([THIRD, FOURTH]);
  await expect(row(page, '3 fourth.svg')).toBeVisible();
  await group(page).getByLabel('Duration, as a number').fill('1');
  await group(page).getByLabel('Pause, as a number').fill('0');
  for (const [name, pause, duration] of [['1 first.svg', '1.5', undefined], ['3 fourth.svg', '0.5', '2']] as const) {
    await menu(page, 'For').selectOption(name);
    await group(page).getByLabel('Pause, as a number').fill(pause);
    if (duration) await group(page).getByLabel('Duration, as a number').fill(duration);
  } // prettier-ignore
  // 1.5 and 1, 0 and 2, 0.5 and 2 home.
  await expect(page.locator('#film-length')).toContainText('7 seconds');
  const bytes = Buffer.from(await page.evaluate(async () => [...(await window.imgsvg.film())]));
  const places: [number, number][] = [[0.25, 0.25], [0.75, 0.75]]; // prettier-ignore
  const when = [0.75, 1.4, 2, 2.5, 3.5, 4.75, 6];
  const { seen, lasts } = await played(page, bytes, when.map((time) => time + 0.01), places); // prettier-ignore
  expect(lasts).toBeCloseTo(7, 1);
  for (const [i, time] of when.entries()) {
    await page.evaluate((seconds) => window.imgsvg.hold(seconds), time);
    const wanted = await page.evaluate(async (at) => {
      const { width, height, data } = await window.imgsvg.pixels(1);
      return at.map(([x, y]) => {
        const sums = [0, 0, 0];
        for (let dy = -10; dy < 10; dy++)
          for (let dx = -10; dx < 10; dx++)
            for (const c of [0, 1, 2]) sums[c]! += data[(Math.floor(y * height + dy) * width + Math.floor(x * width + dx)) * 4 + c]! / 400; // prettier-ignore
        return sums;
      });
    }, places);
    seen[i]!.forEach((colour, j) => near(colour, wanted[j]!));
  }
});

test('one picture with nothing to do but one framing, and no pause, still has a video', async ({ page, draw }) => {
  await open(page, draw, 'across=12&variance=0');
  await answer(page, 'Build', 'None').check();
  await camera(page).selectOption('Framings');
  await button(page, 'Take away').click();
  await group(page).getByLabel('Pause, as a number').fill('0');
  await expect(page.locator('#film-length')).toContainText('3.6 seconds');
  await button(page, 'Play').click();
  await expect(button(page, 'Stop')).toBeVisible();
  await page.waitForTimeout(300);
  await button(page, 'Stop').click();
});

for (const width of [375, 320])
  test(`the strip is worked by a thumb ${width} wide, and only with the video`, async ({ page, draw }) => {
    await page.setViewportSize({ width, height: 700 });
    await open(page, draw, 'across=12');
    const place = page.locator('#pictures');
    await page.getByRole('button', { name: 'Video', exact: true }).click();
    await add(page).setInputFiles([SECOND, THIRD]);
    await expect(place).toBeVisible();
    // As narrow as any can be: no pause, and the shortest crossing.
    await group(page).getByLabel('Duration, as a number').fill('1');
    await group(page).getByLabel('Pause, as a number').fill('0');
    for (const one of await place.locator('button, label').all()) {
      const box = (await one.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    }
    for (const one of await place.locator('.strip-tools button').all()) {
      const box = (await one.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    expect((await page.locator('.canvas').boundingBox())!.height).toBeGreaterThanOrEqual(190);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    // What is come to by the keyboard is not under what is stuck to the top.
    await menu(page, 'Movement').focus();
    const [stuck, menu_] = [await page.locator('.stage').boundingBox(), await menu(page, 'Movement').boundingBox()];
    expect(menu_!.y).toBeGreaterThanOrEqual(stuck!.y + stuck!.height);
    await page.getByRole('button', { name: 'Shape', exact: true }).click();
    await expect(place).toBeHidden();
  });

test('the frame is shown on the preview where it cuts, at every zoom', async ({ page, draw }) => {
  await open(page, draw, 'across=20');
  const cut = page.locator('#cut');
  await chooseSecond(page);
  const frame = page.getByRole('combobox', { name: 'Frame' });
  const fit = (name: string) => group(page).getByRole('radiogroup', { name: 'Fit' }).getByRole('radio', { name });
  await expect(cut).toBeHidden();
  await expect(fit('Whole')).toBeDisabled();
  await frame.selectOption('Tall');
  await expect(page.locator('#film-length')).toContainText('1080 × 1920.');
  for (const zoom of ['fit', 'in', 'in']) {
    if (zoom === 'in') await page.locator('[data-zoom="in"]:visible').click();
    await expect(cut).toBeVisible();
    const [outer, inner] = [(await page.locator('#mosaic').boundingBox())!, (await cut.boundingBox())!];
    const wide = (outer.height * 1080) / 1920;
    expect(Math.abs(inner.width - wide)).toBeLessThan(1);
    expect(Math.abs(inner.x - outer.x - (outer.width - wide) / 2)).toBeLessThan(1);
    expect(Math.abs(inner.height - outer.height)).toBeLessThan(1);
  }
  await fit('Whole').check();
  await expect(cut).toBeHidden();
  await fit('Fill').check();
  await frame.selectOption('Wide');
  await expect(cut).toBeVisible();
  await expect(page.locator('#film-length')).toContainText('1920 × 1080.');
  // One picture has a video too.
  await button(page, 'Remove second.svg').click();
  await expect(cut).toBeVisible();
});

/** Plays a video elsewhere, as the page's own headers would not have one on it, and gives colours at some times. */
async function played(page: Page, bytes: Buffer, times: number[], places: [number, number][]) {
  const player = await page.context().newPage();
  return player.evaluate(
    async ([base64, when, where]) => {
      const film = document.createElement('video');
      film.muted = true;
      film.src = `data:video/mp4;base64,${base64}`;
      await new Promise((resolve, reject) => {
        film.onloadeddata = resolve;
        film.onerror = () => reject(new Error(film.error?.message));
      });
      const [width, height] = [film.videoWidth, film.videoHeight];
      const seen: number[][][] = [];
      for (const time of when) {
        film.currentTime = time;
        await new Promise((resolve) => (film.onseeked = resolve));
        const context = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d')!;
        context.drawImage(film, 0, 0);
        // Averaged over a square larger than any tile here.
        seen.push(
          where.map(([x, y]) => {
            const { data } = context.getImageData(Math.floor(x * width) - 30, Math.floor(y * height) - 30, 60, 60);
            return [0, 1, 2].map((c) => data.reduce((sum, v, i) => (i % 4 === c ? sum + v : sum), 0) / 3600);
          }),
        );
      }
      return { width, height, lasts: film.duration, seen };
    },
    [bytes.toString('base64'), times, places] as const,
  );
}
const near = (seen: number[], wanted: number[], within = 12) =>
  seen.forEach((value, c) =>
    expect(Math.abs(value - wanted[c]!), `${seen.join()} for ${wanted.join()}`).toBeLessThan(within),
  );

for (const [frame, fit, width, height] of [
  ['Square', 'Fill', 1080, 1080],
  ['Tall', 'Whole', 1080, 1920],
  ['Wide', 'Fill', 1920, 1080],
] as const) {
  test(`a video goes through every picture, ending with the last, in its frame: ${frame}, ${fit}`, async ({
    page,
    draw,
  }) => {
    test.setTimeout(90_000);
    // With tiles that stray, which must not be seen past the edge.
    const strays = fit === 'Whole' ? '&scatter=100' : '';
    await open(page, draw, `across=40&variance=0&shape=square&gap=0&background=white${strays}`);
    await add(page).setInputFiles([THIRD, FOURTH]);
    await expect(row(page, '3 fourth.svg')).toBeVisible();
    await group(page).getByLabel('Duration, as a number').fill('1');
    await group(page).getByLabel('Pause, as a number').fill('0.5');
    await group(page).getByRole('radio', { name: 'Once' }).check();
    await page.getByRole('combobox', { name: 'Frame' }).selectOption(frame);
    await group(page).getByRole('radiogroup', { name: 'Fit' }).getByRole('radio', { name: fit }).check();
    const downloading = page.waitForEvent('download', { timeout: 60_000 });
    await button(page, 'Save video').click();
    const bytes = await readFile(await (await downloading).path());
    const film = await played(page, bytes, [0.2, 1.7, 3.45], [[0.15, 0.5], [0.85, 0.5], [0.5, 0.04], [0.5, 0.96]]); // prettier-ignore
    expect([film.width, film.height]).toEqual([width, height]);
    expect(film.lasts).toBeCloseTo(3.5, 2);
    const [, third, fourth] = film.seen as [number[][], number[][], number[][]];
    if (fit === 'Whole') for (const seen of film.seen) for (const bar of seen.slice(2)) near(bar, [255, 255, 255], 2);
    else {
      near(third[0]!, [0, 34, 102]);
      near(third[1]!, [255, 255, 136]);
      near(fourth[2]!, [204, 255, 204]);
      near(fourth[3]!, [170, 0, 204]);
    }
  });
}

test('a video that is still finding where the tiles go says so, and is called off', async ({ page, draw }) => {
  test.setTimeout(90_000);
  await open(page, draw, 'across=130&shape=square');
  await add(page).setInputFiles([SECOND, THIRD, FOURTH, RING]);
  await expect(row(page, '5 ring.svg')).toBeVisible();
  await button(page, 'Save video').click();
  await expect(word(page)).toContainText('Working out where the tiles go');
  await button(page, 'Cancel').click();
  await expect(button(page, 'Save video')).toBeVisible();
  await expect(word(page)).toBeHidden();
  await button(page, 'Play').click();
  await button(page, 'Stop').click();
  await expect(word(page)).toBeHidden();
});

test('a video called off before it is begun is never made', async ({ page, draw }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    const post = Object.getOwnPropertyDescriptor(Worker.prototype, 'postMessage')!.value as (...all: unknown[]) => void;
    const asked = { films: 0 };
    Object.assign(window, { asked });
    Worker.prototype.postMessage = function (this: Worker, ...all: unknown[]) {
      if ((all[0] as { type?: string }).type === 'film') asked.films++;
      post.apply(this, all);
    };
  });
  await open(page, draw, 'across=30');
  await add(page).setInputFiles([SECOND, THIRD]);
  await expect(row(page, '3 third.svg')).toBeVisible();
  await group(page).getByLabel('Duration, as a number').fill('1');
  await group(page).getByLabel('Pause, as a number').fill('0');
  const downloading = page.waitForEvent('download');
  // Begun, called off and begun again, before any tile can have been found a place.
  await page.evaluate(() => {
    const film = document.querySelector<HTMLButtonElement>('#film')!;
    for (let i = 0; i < 3; i++) film.click();
  });
  await downloading;
  expect(await page.evaluate(() => (window as unknown as { asked: { films: number } }).asked.films)).toBe(1);
});

test('Play and Save video hold, pressed before a change has been drawn', async ({ page, draw }) => {
  test.setTimeout(90_000);
  await open(page, draw, 'across=30');
  await chooseSecond(page);
  await group(page).getByLabel('Duration, as a number').fill('1');
  await group(page).getByLabel('Pause, as a number').fill('0');
  /** Shows a picture and presses a button with no frame between. */
  const press = (picture: number, id: string) =>
    page.evaluate(
      ([which, name]) => {
        document.querySelectorAll<HTMLInputElement>('[name="show"]')[which]!.click();
        document.querySelector<HTMLButtonElement>(name)!.click();
      },
      [picture, id] as const,
    );
  await press(0, '#play');
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await expect(button(page, 'Stop')).toBeVisible({ timeout: 1 });
  // It stops, too, where that is what it said.
  await press(1, '#play');
  await expect(button(page, 'Play')).toBeVisible({ timeout: 1 });
  const downloading = page.waitForEvent('download', { timeout: 20_000 });
  await press(0, '#film');
  await downloading;
});

const menu = (page: Page, name: string) => group(page).getByRole('combobox', { name, exact: true });
const slide = (page: Page, name: string) => group(page).getByRole('slider', { name, exact: true });
const answer = (page: Page, of: string, name: string) =>
  group(page).getByRole('radiogroup', { name: of }).getByRole('radio', { name, exact: true });
const marker = (page: Page) => page.getByRole('slider', { name: 'Close-up spot' });
const lookNow = (page: Page) => page.evaluate(async () => (await window.imgsvg.pixels(0.5)).data.join());
/** Whether there is anything to see but a black background. */
const coloured = (seen: string) => seen.split(',').some((value, i) => i % 4 < 3 && value !== '0');
const held = (page: Page, seconds: number) =>
  page.evaluate(async (when) => {
    await window.imgsvg.hold(when);
    return (await window.imgsvg.pixels(0.5)).data.join();
  }, seconds);

test('one picture is played and saved as it is opened, building itself from nothing', async ({ page, draw }) => {
  await open(page, draw, 'across=20&variance=0');
  const plain = await lookNow(page);
  const file = await source(page);
  await expect(answer(page, 'Build', 'In and out')).toBeChecked();
  await expect(slide(page, 'Pause')).toHaveValue('3');
  await expect(page.locator('#film-length')).toHaveText('The video is 10.45 seconds long, 1080 × 720.');
  expect(await seenAt(page, 0)).toBe(plain);
  const none = await seenAt(page, 1);
  expect(coloured(none)).toBe(false);
  expect(coloured(plain)).toBe(true);
  // Not halfway, where a fade is as far gone as it is come.
  const [going, coming] = [await seenAt(page, 0.4), await seenAt(page, 1.4)];
  expect(new Set([plain, none, going, coming]).size).toBe(4);
  expect(await held(page, 0)).toBe(plain);
  expect(await held(page, 10.45)).toBe(plain);
  await drawn(page);

  await button(page, 'Play').press('Enter');
  await expect.poll(() => lookNow(page)).not.toBe(plain);
  await button(page, 'Stop').press('Enter');
  await drawn(page);
  expect(await lookNow(page)).toBe(plain);

  // Once, it starts with nothing there and ends as the picture, at which it stops by itself.
  await slide(page, 'Duration').press('Home');
  await slide(page, 'Pause').press('Home');
  await answer(page, 'Ending', 'Once').check();
  await expect(page.locator('#film-length')).toHaveText('The video is 1.25 seconds long, 1080 × 720.');
  expect(await held(page, 0)).toBe(none);
  expect(await held(page, 1.25)).toBe(plain);
  await button(page, 'Play').click();
  await expect(button(page, 'Stop')).toBeVisible();
  await expect(button(page, 'Play')).toBeVisible();
  await drawn(page);
  expect(await lookNow(page)).toBe(plain);
  expect(await source(page)).toBe(file);
  expect(page.url()).toMatch(/#across=20&variance=0$/);
});

test('one picture that is not built stands, and says that nothing moves', async ({ page, draw }) => {
  await open(page, draw, 'across=20&variance=0');
  const hint = page.locator('#still-hint');
  await expect(hint).toBeHidden();
  await answer(page, 'Build', 'None').check();
  await expect(hint).toBeVisible();
  for (const name of ['Movement', 'Direction']) await expect(menu(page, name)).toBeDisabled();
  for (const name of ['Spread', 'Curve', 'Spin']) await expect(slide(page, name)).toBeDisabled();
  await menu(page, 'Camera').selectOption('Drift');
  await expect(hint).toBeHidden();
  await answer(page, 'Build', 'In and out').check();
  await expect(menu(page, 'Movement')).toBeEnabled();
});

test('what the panel starts at suits how many pictures there are, until it is touched', async ({ page, draw }) => {
  await open(page, draw, 'across=20');
  const [built, pause] = [answer(page, 'Build', 'In and out'), slide(page, 'Pause')];
  await chooseSecond(page);
  await expect(built).not.toBeChecked();
  await expect(pause).toHaveValue('1.2');
  await expect(page.locator('#film-length')).toHaveText('The video is 9.6 seconds long, 1080 × 720.');
  await button(page, 'Remove second.svg').click();
  await expect(built).toBeChecked();
  await expect(pause).toHaveValue('3');
  await pause.press('ArrowRight');
  await built.click();
  await answer(page, 'Build', 'None').check();
  await built.check();
  await chooseSecond(page);
  await expect(built).toBeChecked();
  await expect(pause).toHaveValue('3.1');
});

test('several pictures are built too, the first coming its own way', async ({ page, draw }) => {
  await open(page, draw, 'across=20&variance=0');
  await add(page).setInputFiles([SECOND, THIRD]);
  await expect(row(page, '3 third.svg')).toBeVisible();
  await drawn(page);
  const whose = menu(page, 'For');
  await expect(whose.locator('option')).toHaveText(['All pictures', '1 first.svg', '2 second.svg', '3 third.svg']);
  const plain = [await seenAt(page, 0), await seenAt(page, 1.4)];
  await answer(page, 'Build', 'In and out').check();
  await expect(whose.locator('option')).toHaveText(['All pictures', '1 first.svg', '2 second.svg', '3 third.svg']);
  await expect(page.locator('#film-length')).toHaveText('The video is 18.25 seconds long, 1080 × 720.');
  expect([await seenAt(page, 0), await seenAt(page, 1.4)]).toEqual(plain);
  expect(coloured(await seenAt(page, 3))).toBe(false);
  const moments = [1.4, 2.4, 3.4];
  const look = async () => {
    const seen: string[] = [];
    for (const moment of moments) seen.push(await seenAt(page, moment));
    return seen;
  };
  const before = await look();
  await whose.selectOption('1 first.svg');
  await menu(page, 'Movement').selectOption('Flip');
  const after = await look();
  // How the last goes, and how the first comes, and nothing between.
  expect(after.map((one, i) => one !== before[i])).toEqual([false, true, true]);
  // It plays on through any change, and through nothing.
  await slide(page, 'Pause').press('Home');
  await slide(page, 'Duration').press('Home');
  await button(page, 'Play').click();
  await answer(page, 'Build', 'None').check();
  await answer(page, 'Build', 'In and out').check();
  await expect(button(page, 'Stop')).toBeVisible();
  const seen = await lookNow(page);
  await expect.poll(() => lookNow(page)).not.toBe(seen);
});

test('the tiles move as they stand, as strongly as is asked, where their shape lets them', async ({ page, draw }) => {
  await open(page, draw, 'across=20&variance=0');
  const plain = await lookNow(page);
  const [idle, strength] = [menu(page, 'While still'), slide(page, 'Strength')];
  await expect(idle).toHaveValue('none');
  await expect(strength).toBeDisabled();
  await expect(strength).toHaveValue('40');
  const seen = new Set([plain]);
  for (const name of ['Ripple', 'Breathe', 'Shimmer']) {
    await idle.selectOption(name);
    seen.add(await held(page, 1));
  }
  await strength.press('End');
  seen.add(await held(page, 1));
  expect(seen.size).toBe(5);
  // The loop closes.
  expect(await held(page, 10.45)).toBe(await held(page, 0));
  await drawn(page);
  await idle.selectOption('Ripple');
  await button(page, 'Play').click();
  await expect.poll(() => lookNow(page)).not.toBe(plain);
  await button(page, 'Stop').click();
  await drawn(page);
  expect(await lookNow(page)).toBe(plain);

  await page.getByRole('radio', { name: 'Truchet' }).check();
  await expect(idle.getByRole('option', { name: 'Ripple' })).toBeDisabled();
  await expect(idle).toHaveValue('none');
  await expect(page.locator('#lines-hint')).toBeVisible();
  // It is taken up again by a shape that can.
  await page.getByRole('radio', { name: 'Hexagon' }).check();
  await expect(idle).toHaveValue('ripple');
  await expect(page.locator('#lines-hint')).toBeHidden();
});

test('the camera goes to where the marker is put, by the keyboard, the mouse and a click', async ({ page, draw }) => {
  await open(page, draw, 'across=20&variance=0');
  const [plain, spot, close] = [await lookNow(page), marker(page), slide(page, 'Close-up')];
  await expect(spot).toBeHidden();
  await expect(close).toBeDisabled();
  await menu(page, 'Camera').selectOption('Pull back');
  await expect(close).toBeEnabled();
  await expect(spot).toBeVisible();
  await expect(spot).toHaveAttribute('aria-valuetext', '50% across, 50% down');
  // Nothing is nearer until it is played.
  await drawn(page);
  expect(await lookNow(page)).toBe(plain);
  const middle = await held(page, 0);
  expect(middle).not.toBe(plain);
  await drawn(page);

  await spot.press('ArrowRight');
  await spot.press('Shift+ArrowUp');
  await expect(spot).toHaveAttribute('aria-valuetext', '51% across, 40% down');
  expect(await held(page, 0)).not.toBe(middle);
  await drawn(page);
  const outer = (await page.locator('#mosaic').boundingBox())!;
  const at = (x: number, y: number) => [outer.x + outer.width * x, outer.y + outer.height * y] as const;
  const from = (await spot.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(...at(0.3, 0.3), { steps: 3 });
  await page.mouse.move(...at(0.2, 0.75), { steps: 3 });
  await page.mouse.up();
  await expect(spot).toHaveAttribute('aria-valuetext', '20% across, 75% down');
  // It goes no further than the edge.
  const again = (await spot.boundingBox())!;
  await page.mouse.move(again.x + again.width / 2, again.y + again.height / 2);
  await page.mouse.down();
  await page.mouse.move(outer.x - 20, outer.y - 20, { steps: 3 });
  await page.mouse.up();
  await expect(spot).toHaveAttribute('aria-valuetext', '0% across, 0% down');
  await page.mouse.click(...at(0.6, 0.5));
  await expect(spot).toHaveAttribute('aria-valuetext', '60% across, 50% down');

  // Out of the way while it plays, and back after.
  await button(page, 'Play').click();
  await expect(spot).toBeHidden();
  await expect.poll(() => lookNow(page)).not.toBe(plain);
  await button(page, 'Stop').click();
  await expect(spot).toBeVisible();
  await drawn(page);
  expect(await lookNow(page)).toBe(plain);

  // Zoomed in, the canvas is still dragged from anywhere else, which does not move it.
  await page.locator('[data-zoom="in"]:visible').click();
  await page.locator('[data-zoom="in"]:visible').click();
  const frame = (await page.locator('#view').boundingBox())!;
  const scrolled = () => page.locator('#view').evaluate(({ scrollLeft }) => scrollLeft);
  const was = await scrolled();
  await page.mouse.move(frame.x + 40, frame.y + 40);
  await page.mouse.down();
  await page.mouse.move(frame.x + 10, frame.y + 30, { steps: 3 });
  await page.mouse.up();
  expect(await scrolled()).toBeGreaterThan(was);
  await expect(spot).toHaveAttribute('aria-valuetext', '60% across, 50% down');

  // Another picture has another middle, and with no camera there is nothing to mark.
  await page.locator('#file').setInputFiles({ ...THIRD, name: 'other.svg' });
  await expect(page.locator('#picture-name')).toHaveText('other.svg');
  await expect(spot).toHaveAttribute('aria-valuetext', '50% across, 50% down');
  await menu(page, 'Camera').selectOption('Still');
  await expect(spot).toBeHidden();
});

test('a close-up saved as a video is what the preview showed', async ({ page, draw }) => {
  test.setTimeout(90_000);
  await open(page, draw, 'across=20&variance=0&shape=square&gap=0');
  await menu(page, 'Camera').selectOption('Pull back');
  await menu(page, 'While still').selectOption('Shimmer');
  await marker(page).press('Shift+ArrowLeft');
  await marker(page).press('Shift+ArrowUp');
  await slide(page, 'Duration').press('Home');
  await group(page).getByLabel('Pause, as a number').fill('2');
  const downloading = page.waitForEvent('download', { timeout: 60_000 });
  await button(page, 'Save video').click();
  const bytes = await readFile(await (await downloading).path());
  // The close-up at the start, and standing again at the end, almost as near.
  const times = [0, 1, 4];
  const places: [number, number][] = [[0.2, 0.2], [0.8, 0.3], [0.5, 0.8]]; // prettier-ignore
  const film = await played(page, bytes, times, places);
  expect(film.lasts).toBeCloseTo(4.25, 1);
  for (const [i, time] of times.entries()) {
    const wanted = await page.evaluate(
      async ([when, where]) => {
        await window.imgsvg.hold(when);
        const { width, height, data } = await window.imgsvg.pixels(1080 / (20 * 12));
        return where.map(([x, y]) => {
          const sums = [0, 0, 0];
          for (let dy = -30; dy < 30; dy++)
            for (let dx = -30; dx < 30; dx++)
              for (let c = 0; c < 3; c++)
                sums[c]! += data[((Math.floor(y * height) + dy) * width + Math.floor(x * width) + dx) * 4 + c]! / 3600;
          return sums;
        });
      },
      [time, places] as const,
    );
    film.seen[i]!.forEach((seen, j) => near(seen, wanted[j]!, 8));
  }
});

test('the first picture alone can be put away and another chosen while it plays', async ({ page, draw }) => {
  await open(page, draw, 'across=20');
  await menu(page, 'Camera').selectOption('Push in');
  await button(page, 'Play').click();
  await expect(button(page, 'Stop')).toBeVisible();
  await chooseSecond(page);
  await expect(button(page, 'Play')).toBeVisible();
  await button(page, 'Play').click();
  await page.locator('#file').setInputFiles({ ...THIRD, name: 'other.svg' });
  await expect(button(page, 'Play')).toBeVisible();
  await drawn(page);
});

/** One with a small bright square near a corner, to go close to: a tile of the whole is far larger. */
const CORNER = { name: 'corner.svg', ...svg(300, 200, '<rect width="300" height="200" fill="#124"/><rect x="40" y="30" width="12" height="12" fill="#fd4"/>') }; // prettier-ignore
const camera = (page: Page) => menu(page, 'Camera');
const framing = (page: Page, name: string) => answer(page, 'Framing', name);
const framed = (page: Page, name: string) => page.getByRole('slider', { name, exact: true });

test('the camera moves the picture under its tiles, or goes closer on them', async ({ page, draw }) => {
  await page.goto(`/?draw=${draw}#across=20&variance=0&shape=square&gap=0`);
  await page.locator('#file').setInputFiles(CORNER);
  await expect(page.locator('#picture-name')).toHaveText('corner.svg');
  await drawn(page);
  const file = await source(page);
  await camera(page).selectOption('Pull back');
  await expect(answer(page, 'Moves', 'The picture')).toBeChecked();
  await page.mouse.click(...(await placeIn(page, 0.15, 0.18)));
  /** How many colours there are in it, and how wide its first tile is. */
  const colours = async (seconds: number) => {
    const seen = await held(page, seconds);
    const data = seen.split(',').map(Number);
    return new Set(Array.from({ length: data.length / 4 }, (_, i) => data.slice(i * 4, i * 4 + 3).join())).size;
  };
  const picture = await held(page, 1.5);
  expect(await colours(1.5)).toBeGreaterThan(1);
  await answer(page, 'Moves', 'The tiles').check();
  // It is the same camera, but what is nearer now is the tiles.
  await expect(camera(page)).toHaveValue('back');
  await expect(marker(page)).toHaveAttribute('aria-valuetext', '15% across, 18% down');
  expect(await held(page, 1.5)).not.toBe(picture);
  await answer(page, 'Moves', 'The picture').check();
  expect(await held(page, 1.5)).toBe(picture);
  await drawn(page);
  expect(await source(page)).toBe(file);

  // Blocks are laid out by the picture, so only they can go closer, and it says so.
  await expect(page.locator('#blocks-hint')).toBeHidden();
  await page.getByRole('radio', { name: 'Blocks', exact: true }).check({ force: true });
  await drawn(page);
  await expect(page.locator('#blocks-hint')).toBeVisible();
  await expect(answer(page, 'Moves', 'The tiles')).toBeChecked();
  await expect(answer(page, 'Moves', 'The picture')).toBeDisabled();
  await expect(camera(page)).toHaveValue('back');
  await page.locator('[name="shape"][value="square"]').check({ force: true });
  await drawn(page);
  await expect(answer(page, 'Moves', 'The picture')).toBeChecked();
  expect(await held(page, 1.5)).toBe(picture);
});

/** A place in the mosaic, from 0 to 1 each way, on the page. */
async function placeIn(page: Page, x: number, y: number): Promise<[number, number]> {
  const { x: left, y: top, width, height } = (await page.locator('#mosaic').boundingBox())!;
  return [left + width * x, top + height * y];
}

test('each picture has a camera of its own, and one that is added begins with the last one’s', async ({
  page,
  draw,
}) => {
  await open(page, draw, 'across=20&variance=0&shape=square');
  await expect(page.locator('#filming-name')).toHaveText('Camera');
  await camera(page).selectOption('Push in');
  await group(page).getByLabel('Close-up, as a number').fill('6');
  await marker(page).press('Shift+ArrowLeft');
  await add(page).setInputFiles([SECOND, THIRD]);
  await expect(row(page, '2 second.svg')).toBeChecked();
  await drawn(page);
  await expect(page.locator('#filming-name')).toHaveText('Camera for 2 second.svg');
  await expect(camera(page)).toHaveValue('in');
  await expect(slide(page, 'Close-up')).toHaveValue('6');
  await expect(marker(page)).toHaveAttribute('aria-valuetext', '50% across, 50% down');
  await camera(page).selectOption('Still');
  await row(page, '1 first.svg').check();
  await expect(page.locator('#filming-name')).toHaveText('Camera for 1 first.svg');
  await expect(camera(page)).toHaveValue('in');
  await expect(marker(page)).toHaveAttribute('aria-valuetext', '40% across, 50% down');
  // It goes with its picture as they change places.
  await row(page, '3 third.svg').check();
  await button(page, 'Move third.svg earlier').click();
  await row(page, '3 second.svg').check();
  await expect(camera(page)).toHaveValue('still');
  await row(page, '2 third.svg').check();
  await expect(camera(page)).toHaveValue('in');
  // The tiles have one camera for all the video.
  await answer(page, 'Moves', 'The tiles').check();
  await expect(page.locator('#filming-name')).toHaveText('Camera');
  await row(page, '3 second.svg').check();
  await expect(camera(page)).toHaveValue('in');
  await answer(page, 'Moves', 'The picture').check();
  await expect(camera(page)).toHaveValue('still');

  // With none of its own colours, a picture has nothing to show passing by.
  await row(page, '2 third.svg').check();
  await expect(page.locator('#colours-hint')).toBeHidden();
  await recolour(page).press('Home');
  await expect(page.locator('#colours-hint')).toBeVisible();
  await row(page, '1 first.svg').check();
  await expect(page.locator('#colours-hint')).toBeHidden();
});

test('framings are added, marked and taken away, by the keyboard too', async ({ page, draw }) => {
  await open(page, draw, 'across=20&variance=0&shape=square');
  // By a movement whose framings turn over.
  await menu(page, 'Movement').selectOption('Sweep');
  await answer(page, 'Build', 'None').check();
  const length = page.locator('#film-length');
  await expect(length).toContainText('6.6 seconds');
  await expect(page.locator('#framing-row')).toBeHidden();
  await camera(page).selectOption('Drift');
  await marker(page).press('Shift+ArrowRight');
  await camera(page).selectOption('Framings');
  // The whole, and then what the camera was close to.
  await expect(framing(page, '2')).toBeChecked();
  await expect(slide(page, 'Close-up')).toHaveValue('4');
  await expect(framed(page, 'Framing 2 of 2')).toHaveAttribute('aria-valuetext', '60% across, 50% down');
  // Two times 3 seconds, and there and back.
  await expect(length).toContainText('8.6 seconds');
  const box = page.locator('#taken');
  await expect(box).toBeVisible();
  const sized = async () => {
    const [inner, outer] = [(await box.boundingBox())!, (await page.locator('#mosaic').boundingBox())!];
    return [(inner.x - outer.x) / outer.width, (inner.y - outer.y) / outer.height, inner.width / outer.width];
  };
  for (const [i, wanted] of [0.475, 0.375, 0.25].entries()) expect((await sized())[i]).toBeCloseTo(wanted, 1);

  await framing(page, '1').check();
  await expect(slide(page, 'Close-up')).toHaveValue('1');
  await group(page).getByLabel('Close-up, as a number').fill('2');
  await framed(page, 'Framing 1 of 2').press('Shift+ArrowLeft');
  await button(page, 'Add framing').click();
  await expect(framing(page, '3')).toBeChecked();
  await page.mouse.click(...(await placeIn(page, 0.2, 0.8)));
  await expect(framed(page, 'Framing 3 of 3')).toHaveAttribute('aria-valuetext', '20% across, 80% down');
  await expect(framed(page, 'Framing 1 of 3')).toHaveAttribute('aria-valuetext', '40% across, 50% down');
  // Taking hold of another chooses it.
  await framed(page, 'Framing 1 of 3').focus();
  await expect(framing(page, '1')).toBeChecked();
  await expect(slide(page, 'Close-up')).toHaveValue('2');

  // Each is shown in its turn, for the pause.
  const looks = [];
  for (const seconds of [1, 5.3, 9.6]) looks.push(await held(page, seconds));
  expect(new Set(looks).size).toBe(3);
  expect(await held(page, 2.9)).toBe(looks[0]);
  await drawn(page);

  await button(page, 'Add framing').click();
  await button(page, 'Add framing').click();
  await expect(button(page, 'Add framing')).toBeDisabled();
  await expect(page.locator('#framings-hint')).toBeVisible();
  await framing(page, '2').check();
  await button(page, 'Take away').click();
  await expect(framed(page, 'Framing 2 of 4')).toHaveAttribute('aria-valuetext', '20% across, 80% down');
  for (let i = 0; i < 3; i++) await button(page, 'Take away').click();
  await expect(button(page, 'Take away')).toBeDisabled();
  await expect(framing(page, '1')).toBeChecked();
  // The keyboard is not lost with the button.
  await expect(framing(page, '1')).toBeFocused();

  // They are not for the tiles, which have one camera for all the video.
  await answer(page, 'Moves', 'The tiles').check();
  await expect(camera(page)).toHaveValue('in');
  await expect(camera(page).locator('option', { hasText: 'Framings' })).toBeDisabled();
  await expect(box).toBeHidden();
});

test('no more framings are to be had than a video can hold', async ({ page, draw }) => {
  await open(page, draw, 'across=12&shape=square');
  await camera(page).selectOption('Framings');
  for (let i = 0; i < 3; i++) await button(page, 'Add framing').click();
  await add(page).setInputFiles([SECOND, THIRD, FOURTH]);
  await drawn(page);
  let more = 4;
  for (const name of ['2 second.svg', '3 third.svg', '4 fourth.svg']) {
    await row(page, name).check();
    more += (await group(page).getByRole('radiogroup', { name: 'Framing' }).getByRole('radio').count()) - 1;
    while (await button(page, 'Add framing').isEnabled()) {
      await button(page, 'Add framing').click();
      more++;
    }
  }
  expect(more).toBe(12);
  await expect(page.locator('#framings-hint')).toBeVisible();
});

test('framings saved as a video are what the preview showed', async ({ page, draw }) => {
  test.setTimeout(90_000);
  await open(page, draw, 'across=20&variance=0&shape=square&gap=0');
  await menu(page, 'Movement').selectOption('Sweep');
  await answer(page, 'Build', 'None').check();
  await camera(page).selectOption('Framings');
  await page.mouse.click(...(await placeIn(page, 0.85, 0.15)));
  await group(page).getByLabel('Pause, as a number').fill('1');
  const downloading = page.waitForEvent('download', { timeout: 60_000 });
  await button(page, 'Save video').click();
  const bytes = await readFile(await (await downloading).path());
  const places: [number, number][] = [[0.2, 0.2], [0.8, 0.3], [0.5, 0.8]]; // prettier-ignore
  const film = await played(page, bytes, [0.5, 2.8], places);
  expect(film.lasts).toBeCloseTo(4.6, 1);
  const wanted: number[][] = [];
  for (const [i, time] of [0.5, 2.8].entries()) {
    await page.evaluate((when) => window.imgsvg.hold(when), time);
    const seen = await lights(page, places);
    wanted.push(seen);
    film.seen[i]!.forEach((colour, j) => {
      expect(Math.abs((colour[0]! + colour[1]! + colour[2]!) / 3 - seen[j]!)).toBeLessThan(9);
    });
  }
  // They are two views, and not one.
  expect(Math.max(...wanted[0]!.map((light, i) => Math.abs(light - wanted[1]![i]!)))).toBeGreaterThan(15);
});

test('what plays goes on as its cameras change, and a picture is taken away', async ({ page, draw }) => {
  await open(page, draw, 'across=20');
  await camera(page).selectOption('Framings');
  await chooseSecond(page);
  await button(page, 'Play').click();
  await expect(button(page, 'Stop')).toBeVisible();
  await expect(framed(page, 'Framing 2 of 2')).toBeHidden();
  for (const how of ['Push in', 'Framings', 'Drift']) await camera(page).selectOption(how);
  await answer(page, 'Moves', 'The tiles').check();
  await answer(page, 'Moves', 'The picture').check();
  await camera(page).selectOption('Framings');
  await button(page, 'Add framing').click();
  await expect(button(page, 'Stop')).toBeVisible();
  await button(page, 'Remove second.svg').click();
  await expect(button(page, 'Play')).toBeVisible();
  await expect(page.locator('#filming-name')).toHaveText('Camera');
  await expect(framed(page, 'Framing 2 of 2')).toBeVisible();
});

/** Black and white by turns, far finer than a tile, so that the tiles of it are all grey, with a red edge. */
const FINE = {
  name: 'fine.svg',
  ...svg(600, 400, '<rect width="600" height="400" fill="#d00"/><rect x="60" y="40" width="480" height="320" fill="#fff"/><path d="M70 40v320M90 40v320M110 40v320M130 40v320M150 40v320M170 40v320M190 40v320M210 40v320M230 40v320M250 40v320M270 40v320M290 40v320M310 40v320M330 40v320M350 40v320M370 40v320M390 40v320M410 40v320M430 40v320M450 40v320M470 40v320M490 40v320M510 40v320M530 40v320" stroke="#000" stroke-width="10"/>'), // prettier-ignore
};
const sharp = (page: Page, name: 'On' | 'Off') => answer(page, 'Sharp', name);
/** How far the lightest and the darkest are apart along the middle, so long after the start. */
const contrast = (page: Page, seconds: number) =>
  page.evaluate(async (when) => {
    await window.imgsvg.hold(when);
    const { width, height, data } = await window.imgsvg.pixels(2);
    const from = Math.floor(height / 2) * width;
    const greens = Array.from({ length: Math.floor(width * 0.6) }, (_, i) => data[(from + Math.floor(width * 0.2) + i) * 4 + 1]!); // prettier-ignore
    return Math.max(...greens) - Math.min(...greens);
  }, seconds);

test('a picture shown sharp comes out of its tiles as it stands, and the still and the file do not', async ({
  page,
  draw,
}) => {
  await open(page, draw, 'across=12&variance=0&shape=square&gap=0');
  await answer(page, 'Build', 'None').check();
  // The first can be, though it has no proportions to choose.
  await expect(sharp(page, 'Off')).toBeChecked();
  await expect(page.locator('#proportions-row')).toBeHidden();
  await expect(page.locator('#sharp-hint')).toBeHidden();
  await add(page).setInputFiles([FINE, SECOND]);
  await expect(row(page, '3 second.svg')).toBeVisible();
  await expect(sharp(page, 'Off')).toBeChecked();
  await group(page).getByLabel('Pause, as a number').fill('2');
  await group(page).getByLabel('Duration, as a number').fill('1');
  // It stands from 3 to 5 seconds.
  expect(await contrast(page, 4)).toBeLessThan(90);
  const [still, file] = [await seenAt(page, 1), await source(page)];

  await sharp(page, 'Off').focus();
  await page.keyboard.press('ArrowRight');
  await expect(sharp(page, 'On')).toBeChecked();
  await expect(sharp(page, 'On')).toBeFocused();
  await expect(page.locator('#sharp-hint')).toContainText('stay in tiles');
  expect(await contrast(page, 4)).toBeGreaterThan(230);
  const half = await contrast(page, 3.15);
  expect(half).toBeGreaterThan(100);
  expect(half).toBeLessThan(200);
  for (const when of [2.9, 5.1]) expect(await contrast(page, when)).toBeLessThan(90);
  expect(await seenAt(page, 1)).toBe(still);
  expect(await source(page)).toBe(file);
  // In its own colours, whatever its tiles are in.
  await recolour(page).fill('0');
  expect(await contrast(page, 4)).toBeGreaterThan(230);
  await recolour(page).fill('100');
  // On a context given back too, where there is one.
  if (await page.evaluate(() => window.imgsvg.loseContext(50))) expect(await contrast(page, 4)).toBeGreaterThan(230);

  // It is only this one's.
  await row(page, '1 first.svg').check();
  await expect(sharp(page, 'Off')).toBeChecked();
  await row(page, '2 fine.svg').check();
  await expect(sharp(page, 'On')).toBeChecked();
  await group(page).getByLabel('Pause, as a number').fill('0');
  await expect(page.locator('#sharp-hint')).toContainText('no pause');
  await sharp(page, 'Off').check();
  await expect(page.locator('#sharp-hint')).toBeHidden();
});

test('sharpness is seen as it plays, from the picture on show, and may change meanwhile', async ({ page, draw }) => {
  await open(page, draw, 'across=12&variance=0&shape=square&gap=0');
  await answer(page, 'Build', 'None').check();
  await page.locator('#file').setInputFiles(FINE);
  await expect(page.locator('#picture-name')).toHaveText('fine.svg');
  await expect(page.locator('#still-hint')).toBeVisible();
  await sharp(page, 'On').check();
  // By itself, that is something to see.
  await expect(page.locator('#still-hint')).toBeHidden();
  await drawn(page);
  const range = () =>
    page.evaluate(async () => {
      const { width, height, data } = await window.imgsvg.pixels(2);
      const from = Math.floor(height / 2) * width;
      const greens = Array.from({ length: Math.floor(width * 0.6) }, (_, i) => data[(from + Math.floor(width * 0.2) + i) * 4 + 1]!); // prettier-ignore
      return Math.max(...greens) - Math.min(...greens);
    });
  expect(await range()).toBeLessThan(90);
  await button(page, 'Play').click();
  await expect.poll(range).toBeGreaterThan(230);
  await sharp(page, 'Off').check();
  await expect(button(page, 'Stop')).toBeVisible();
  await expect.poll(range).toBeLessThan(90);
  await sharp(page, 'On').check();
  await expect.poll(range).toBeGreaterThan(230);
  await button(page, 'Stop').click();
  await drawn(page);
  expect(await range()).toBeLessThan(90);
  // What is being filmed is no longer what is asked for.
  await button(page, 'Save video').click();
  await sharp(page, 'Off').check();
  await expect(button(page, 'Save video')).toBeVisible();
  // It begins before the picture on show is sharp, not as its tiles leave: once through, there is no other chance.
  await add(page).setInputFiles([FINE, SECOND]);
  await expect(row(page, '3 second.svg')).toBeVisible();
  await row(page, '2 fine.svg').check();
  await sharp(page, 'On').check();
  await group(page).getByRole('radio', { name: 'Once' }).check();
  await drawn(page);
  expect(await range()).toBeLessThan(90);
  await button(page, 'Play').click();
  await expect.poll(range).toBeGreaterThan(230);
});

test('a saved video has the sharp picture itself in it, whole, to its last frame', async ({ page, draw }) => {
  test.setTimeout(45_000);
  await open(page, draw, 'across=12&variance=0&shape=square&gap=0');
  await answer(page, 'Build', 'None').check();
  // Three bars, each finer than a tile, on a ground of green, in a picture far taller than the first.
  const inside = '<rect width="200" height="600" fill="#0a4"/><rect y="290" width="200" height="8" fill="#fff"/><rect y="298" width="200" height="8" fill="#000"/>'; // prettier-ignore
  await add(page).setInputFiles({ name: 'bars.svg', ...svg(200, 600, inside) });
  await expect(row(page, '2 bars.svg')).toBeChecked();
  await answer(page, 'Proportions', 'Whole').check();
  await sharp(page, 'On').check();
  await group(page).getByLabel('Pause, as a number').fill('1');
  await group(page).getByLabel('Duration, as a number').fill('1');
  await group(page).getByRole('radio', { name: 'Once' }).check();
  const downloading = page.waitForEvent('download', { timeout: 30_000 });
  await button(page, 'Save video').click();
  const bytes = await readFile(await (await downloading).path());
  const lightest = async (times: number[]) => {
    const player = await page.context().newPage();
    return player.evaluate(
      async ([base64, when]) => {
        const film = Object.assign(document.createElement('video'), { muted: true });
        film.src = `data:video/mp4;base64,${base64}`;
        await new Promise((resolve) => (film.onloadeddata = resolve));
        const [width, height] = [film.videoWidth, film.videoHeight];
        const found: number[][] = [];
        for (const time of when) {
          film.currentTime = time;
          await new Promise((resolve) => (film.onseeked = resolve));
          const context = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d')!;
          context.drawImage(film, 0, 0);
          // Down the middle, about where the bars are.
          const { data } = context.getImageData(width / 2, height * 0.4, 1, Math.floor(height * 0.2));
          const greens = data.filter((_, i) => i % 4 === 1);
          const at = greens.indexOf(Math.max(...greens));
          found.push([Math.max(...greens), Math.min(...greens), 0.4 + at / height]);
        }
        return found;
      },
      [bytes.toString('base64'), times] as const,
    );
  };
  const [coming, full, last] = await lightest([1.9, 2.5, 2.97]);
  expect(coming![0]! - coming![1]!).toBeLessThan(110);
  for (const [light, dark, at] of [full!, last!]) {
    expect(light).toBeGreaterThan(225);
    expect(dark).toBeLessThan(30);
    // Where the light bar is in the picture itself.
    expect(at).toBeGreaterThan(289 / 600);
    expect(at).toBeLessThan(299 / 600);
  }
});
