/**
 * A clip opened in the built page: looked at, played, and saved as a video. Each frame of those in smoke/clips says which
 * it is, in eight bars along the top that are light or dark, the least first.
 */
import { readFileSync } from 'node:fs';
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

declare global {
  interface Window {
    /** How often a player has been sent to a place in a clip. */
    sent: number;
    /** How often the worker has said how much of a video is made. */
    told: number;
  }
}
const sent = (page: Page) => page.evaluate(() => window.sent);

const clip = (name: string) => `smoke/clips/${name}`;
const drawn = (page: Page) => page.evaluate(() => window.imgsvg.drawn());
const group = (page: Page) => page.locator('#rebuild');
const word = (page: Page) => page.locator('#rebuild-word');
const button = (page: Page, name: string) => group(page).getByRole('button', { name, exact: true });
const slider = (page: Page, name: string) => group(page).getByRole('slider', { name, exact: true });
const box = (page: Page, name: string) => group(page).getByRole('spinbutton', { name: `${name}, as a number` });

async function open(page: Page, draw: Kind, name: string, settings = 'shape=square&across=40&variance=0&gap=0') {
  await page.addInitScript(() => {
    const given = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!;
    window.sent = 0;
    Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', {
      get(this: HTMLMediaElement) {
        return given.get!.call(this) as number;
      },
      set(this: HTMLMediaElement, to: number) {
        window.sent++;
        given.set!.call(this, to);
      },
    });
  });
  await page.goto(`/?draw=${draw}#${settings}`);
  await page.locator('#file').setInputFiles(clip(name));
  await expect(page.locator('#picture-name')).toHaveText(name);
  await drawn(page);
}
async function set(page: Page, name: string, value: string) {
  await box(page, name).fill(value);
  await box(page, name).press('Enter');
  await drawn(page);
}

/** Which frame of the clip is drawn. */
const numbered = (page: Page) =>
  page.evaluate(async () => {
    const { width, height, data } = await window.imgsvg.pixels(1);
    let number = 0;
    for (let bit = 0; bit < 8; bit++) {
      const at = (Math.floor(height / 6) * width + Math.floor(((bit + 0.5) * width) / 8)) * 4;
      if (data[at]! > 128) number |= 1 << bit;
    }
    return number;
  });

/** The average colour of each of 16 by 16 parts of a picture, by hand: a browser makes one small by more than one means. */
const averager = () => (picture: { width: number; height: number; data: Uint8ClampedArray }) => {
  const { width, height, data } = picture;
  const sums = new Array<number>(16 * 16 * 3).fill(0);
  const counts = new Array<number>(16 * 16).fill(0);
  for (let y = 0; y < height; y += 2)
    for (let x = 0; x < width; x += 2) {
      const part = Math.floor((y * 16) / height) * 16 + Math.floor((x * 16) / width);
      counts[part]!++;
      for (let c = 0; c < 3; c++) sums[part * 3 + c]! += data[(y * width + x) * 4 + c]!;
    }
  return sums.map((sum, i) => sum / counts[Math.floor(i / 3)]!);
};

/** The video, a frame at a time, on a page with none of this one's headers: which each is of, and some as they look. */
async function played(page: Page, looks: readonly number[] = []) {
  const video = await page.evaluate(async () => {
    const bytes = await window.imgsvg.film();
    let text = '';
    for (let i = 0; i < bytes.length; i += 4096) text += String.fromCharCode(...bytes.subarray(i, i + 4096));
    return btoa(text);
  });
  const player = await page.context().newPage();
  const found = await player.evaluate(
    async ([base64, looks, average]) => {
      const film = document.createElement('video');
      film.muted = true;
      film.src = `data:video/mp4;base64,${base64}`;
      await new Promise((resolve, reject) => {
        film.onloadeddata = resolve;
        film.onerror = () => reject(new Error(film.error?.message));
      });
      const [width, height] = [film.videoWidth, film.videoHeight];
      const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
      const numbers: number[] = [];
      const seen: number[][] = [];
      const count = Math.round(film.duration * 30);
      for (let i = 0; i < count; i++) {
        film.currentTime = (i + 0.5) / 30;
        await new Promise((resolve) => (film.onseeked = resolve));
        context.drawImage(film, 0, 0);
        let number = 0;
        for (let bit = 0; bit < 8; bit++) {
          const at = [Math.floor(((bit + 0.5) * width) / 8), Math.floor(height / 6)] as const;
          if (context.getImageData(...at, 1, 1).data[0]! > 128) number |= 1 << bit;
        }
        numbers.push(number);
        if (!looks.includes(i)) continue;
        seen.push(average({ width, height, data: context.getImageData(0, 0, width, height).data }));
      }
      return { width, height, numbers, seen, lasts: film.duration };
    },
    [video, looks, await player.evaluateHandle(averager)] as const,
  );
  await player.close();
  return found;
}
/** The preview as it is held at a time in the video, made as small. */
const held = async (page: Page, seconds: number) =>
  page.evaluate(
    async ([at, average]) => {
      await window.imgsvg.hold(at);
      // As large as the video is.
      const { width, height } = await window.imgsvg.pixels(1);
      return average(await window.imgsvg.pixels(1080 / Math.max(width, height)));
    },
    [seconds, await page.evaluateHandle(averager)] as const,
  );
const apart = (a: readonly number[], b: readonly number[]) =>
  a.reduce((sum, value, i) => sum + Math.abs(value - b[i]!), 0) / a.length;

/** Which frame of a clip is on show at that frame of its video. */
const wanted = (rate: number, start: number, count: number) =>
  Array.from({ length: count }, (_, i) => Math.floor((start + (i + 0.5) / 30 + 0.001) * rate));

test('a clip is opened as its first frame, with a panel of its own', async ({ page, draw }) => {
  await open(page, draw, 'thirty.mp4');
  await expect(page.locator('#picture-size')).toHaveText('160 × 96 px');
  expect(await numbered(page)).toBe(0);
  await expect(page.locator('#film-length')).toHaveText('The video is 3 seconds long, 1080 × 648.');
  for (const id of ['more', 'motion', 'filming', 'rebuild-about']) await expect(page.locator(`#${id}`)).toBeHidden();
  await expect(group(page).getByText('Ending')).toBeHidden();
  await expect(group(page).getByText('It has no sound.')).toBeVisible();
  for (const name of ['Play', 'Save video']) {
    await expect(button(page, name)).toBeEnabled();
    expect((await button(page, name).boundingBox())!.width).toBeGreaterThan(100);
  }
  await expect(page.locator('#download')).toBeEnabled();
});

for (const [name, rate, start, length, cut = 0, steps = false] of [
  ['thirty.mp4', 30, 1.2, 1],
  ['twenty-four.mp4', 24, 0.5, 1],
  ['sixty.mov', 60, 0.4, 1],
  // Cut from the first at half a second, which its file says, and still has the frames before that.
  ['trimmed.mp4', 30, 0.3, 0.8, 15],
  // These two are stepped through, and not decoded in the worker.
  ['vp9.webm', 30, 0.2, 0.6, 0, true],
  ['fragments.mp4', 30, 0.2, 0.6, 0, true],
] as const)
  test(`every frame of the video is the right one of ${name}, and as the preview has it`, async ({ page, draw }) => {
    await open(page, draw, name);
    await set(page, 'Start', String(start));
    await set(page, 'Length', String(length));
    const count = Math.round(length * 30);
    const before = await sent(page);
    const { numbers, seen, lasts, width, height } = await played(page, [0, 7, count - 1]);
    // One that ought to be decoded would come out the same by steps, only far slower.
    expect((await sent(page)) - before).toBe(steps ? count : 0);
    expect([width, height]).toEqual([1080, 648]);
    expect(lasts).toBeCloseTo(length, 2);
    expect(numbers).toEqual(wanted(rate, start, count).map((number) => number + cut));
    const off = [];
    for (const [i, frame] of [0, 7, count - 1].entries())
      off.push(apart(seen[i]!, await held(page, (frame + 0.5) / 30 + 0.001)));
    console.log(`${draw} ${name}: ${off.map((by) => by.toFixed(2)).join(' ')}`);
    expect(Math.max(...off)).toBeLessThan(2);
  });

test('a clip from a phone on its side is upright, with pixels that are not square, in the preview and the video', async ({
  page,
  draw,
}) => {
  await open(page, draw, 'turned.mov');
  await expect(page.locator('#picture-size')).toHaveText('96 × 256 px');
  await set(page, 'Length', '0.5');
  const { width, height, seen } = await played(page, [5]);
  expect([width, height]).toEqual([406, 1080]);
  expect(apart(seen[0]!, await held(page, 5.5 / 30 + 0.001))).toBeLessThan(3);
});

test('Start chooses the frame on show, and Length is held to what is left', async ({ page, draw }) => {
  await open(page, draw, 'thirty.mp4');
  await set(page, 'Start', '1.5');
  expect(await numbered(page)).toBe(45);
  await expect(box(page, 'Length')).toHaveValue('1.5');
  const later = await page.evaluate(() => window.imgsvg.svg());
  await set(page, 'Start', '9');
  await expect(box(page, 'Start')).toHaveValue('2.5');
  await expect(box(page, 'Length')).toHaveValue('0.5');
  await set(page, 'Start', '0');
  await expect(box(page, 'Length')).toHaveValue('3');
  expect(await page.evaluate(() => window.imgsvg.svg())).not.toBe(later);
  // Dragged, it ends on the last.
  for (const at of ['0.4', '0.9', '1.1', '1.5']) await slider(page, 'Start').fill(at);
  await drawn(page);
  expect(await page.evaluate(() => window.imgsvg.svg())).toBe(later);
  await slider(page, 'Start').press('ArrowLeft');
  await drawn(page);
  expect(await numbered(page)).toBe(42);
});

test('Play goes over the part that is chosen, and Stop comes back to its start', async ({ page, draw }) => {
  await open(page, draw, 'thirty.mp4');
  await set(page, 'Start', '1');
  await set(page, 'Length', '0.5');
  await button(page, 'Play').press('Enter');
  const seen: number[] = [];
  const until = Date.now() + 2500;
  while (Date.now() < until) seen.push(await numbered(page));
  const least = Math.min(...seen);
  expect(least).toBeGreaterThanOrEqual(30);
  expect(Math.max(...seen)).toBeLessThan(45);
  expect(new Set(seen).size).toBeGreaterThan(4);
  // More than once round.
  expect(seen.filter((number, i) => i > 0 && number < seen[i - 1]!).length).toBeGreaterThan(1);
  await button(page, 'Stop').click();
  await drawn(page);
  expect(await numbered(page)).toBe(30);
});

test('a setting changed while it plays stops it, on the frame at Start', async ({ page, draw }) => {
  await open(page, draw, 'thirty.mp4');
  await button(page, 'Play').click();
  await expect.poll(() => numbered(page)).toBeGreaterThan(3);
  await page.getByRole('slider', { name: 'Across', exact: true }).fill('48');
  await expect(button(page, 'Play')).toBeVisible();
  await drawn(page);
  expect(await numbered(page)).toBe(0);
});

test('every shape follows the clip', async ({ page, draw }) => {
  // Every shape, twice over: some 20 s with WebGL done in software, on a machine that has nothing else to do.
  test.setTimeout(90_000);
  await open(page, draw, 'thirty.mp4');
  const shapes = page.locator('#shapes input');
  for (let i = 0; i < (await shapes.count()); i++) {
    await shapes.nth(i).check({ force: true });
    await drawn(page);
    const first = await held(page, 0);
    expect(apart(first, await held(page, 2.55))).toBeGreaterThan(8);
    expect(apart(first, await held(page, 0))).toBeLessThan(0.5);
    const blocks = (await shapes.nth(i).getAttribute('value')) === 'blocks';
    await expect(page.locator('#squares-hint')).toBeVisible({ visible: blocks });
  }
});

for (const name of ['thirty.mp4', 'vp9.webm'])
  test(`a video of ${name} is called off, by its button, a setting and another file`, async ({ page, draw }) => {
    await open(page, draw, name, 'across=120');
    let saved = 0;
    page.on('download', () => saved++);
    const begin = async () => {
      await button(page, 'Save video').click();
      await expect(button(page, 'Cancel')).toBeVisible();
      await expect(word(page)).toHaveText(/Making the video/);
    };
    await begin();
    await button(page, 'Cancel').click();
    await expect(button(page, 'Save video')).toBeVisible();
    await begin();
    await page.getByRole('slider', { name: 'Gap', exact: true }).fill('3');
    await expect(button(page, 'Save video')).toBeVisible();
    await begin();
    await set(page, 'Length', '0.7');
    await expect(button(page, 'Save video')).toBeVisible();
    await begin();
    await page.locator('#file').setInputFiles(clip('twenty-four.mp4'));
    await expect(button(page, 'Save video')).toBeVisible();
    await drawn(page);
    await page.waitForTimeout(500);
    expect(saved).toBe(0);
    await expect(word(page)).toBeHidden();
    const downloading = page.waitForEvent('download');
    await set(page, 'Length', '0.5');
    await button(page, 'Save video').click();
    expect((await downloading).suggestedFilename()).toMatch(/^imgsvg-\w+\.mp4$/);
    await expect(word(page)).toHaveText('The video is saved.');
  });

for (const name of ['thirty.mp4', 'vp9.webm', 'a picture'])
  test(`a video begun as another is called off is made, of ${name}`, async ({ page, draw }) => {
    const settings = 'across=40&variance=0';
    test.setTimeout(60_000);
    if (name === 'a picture') {
      await page.goto(`/?draw=${draw}#${settings}`);
      await page.locator('#file').setInputFiles('public/share.png');
      await expect(page.locator('#picture-name')).toHaveText('share.png');
      await drawn(page);
    } else await open(page, draw, name, settings);
    const said = page.waitForEvent('download');
    // In one turn, so that the worker has yet to say that the first is over when the second is begun.
    await page.locator('#film').evaluate(async (film: HTMLButtonElement) => {
      film.click();
      await new Promise((resolve) => setTimeout(resolve, 60));
      if (!film.textContent.includes('Cancel')) throw new Error('It was made too soon to be called off.');
      film.click();
      film.click();
    });
    await said;
    await expect(word(page)).toHaveText('The video is saved.');
  });

for (const [name, count] of [
  ['thirty.mp4', 90],
  ['vp9.webm', 30],
] as const)
  test(`no more is made of a video that is called off, and the next has every frame, of ${name}`, async ({
    page,
    draw,
  }) => {
    await page.addInitScript(() => {
      window.told = 0;
      window.Worker = class extends Worker {
        constructor(...given: ConstructorParameters<typeof Worker>) {
          super(...given);
          this.addEventListener('message', ({ data }: MessageEvent<{ type: string }>) => {
            if (data.type === 'filming') window.told++;
          });
        }
      };
    });
    await open(page, draw, name);
    // In the page, or it could be made before it is called off.
    const callOff = () =>
      page.locator('#film').evaluate(async (film: HTMLButtonElement) => {
        const before = window.told;
        film.click();
        while (window.told < before + 2) await new Promise((resolve) => setTimeout(resolve));
        if (!film.textContent.includes('Cancel')) throw new Error('It was made too soon to be called off.');
        film.click();
      });
    await callOff();
    // What was on its way is let come, which on a busy machine takes a while, and is a few frames of them all.
    await page.waitForTimeout(500);
    const told = await page.evaluate(() => window.told);
    expect(told).toBeLessThan(count / 2);
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => window.told)).toBe(told);
    await callOff();
    const { numbers } = await played(page);
    expect(numbers).toEqual(wanted(30, 0, count));
  });

test('a clip closed while a frame of it is being read holds nothing up', async ({ page, draw }) => {
  await open(page, draw, 'thirty.mp4');
  // The player never comes to the place it is sent to, as if the file were slow to read.
  await page.evaluate(() => {
    const given = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!;
    Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', { ...given, set: () => window.sent++ });
  });
  const before = await sent(page);
  // Not by `set`, which waits for the frame.
  await box(page, 'Start').fill('1');
  await expect.poll(() => sent(page)).toBeGreaterThan(before);
  await page.locator('#file').setInputFiles('public/touch-icon.png');
  await expect(page.locator('#picture-name')).toHaveText('touch-icon.png');
  const soon = page.evaluate(() =>
    Promise.race([
      window.imgsvg.drawn().then(() => 'drawn'),
      new Promise((resolve) => setTimeout(() => resolve('held up'), 5000)),
    ]),
  );
  expect(await soon).toBe('drawn');
  // Nor is anything said of a clip that is gone.
  await expect(word(page)).toBeEmpty();
});

test('a clip that plays waits while the page is hidden', async ({ page, draw }) => {
  await open(page, draw, 'thirty.mp4');
  const hide = (hidden: boolean) =>
    page.evaluate((now) => {
      Object.defineProperty(document, 'hidden', { get: () => now, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await button(page, 'Play').click();
  await expect.poll(() => numbered(page)).toBeGreaterThan(3);
  await hide(true);
  await page.waitForTimeout(200);
  const at = await numbered(page);
  await page.waitForTimeout(400);
  expect(await numbered(page)).toBe(at);
  await hide(false);
  await expect.poll(() => numbered(page)).not.toBe(at);
});

test('what cannot be played is refused, and the last mosaic stays', async ({ page, draw }) => {
  await open(page, draw, 'thirty.mp4');
  const before = await page.evaluate(() => window.imgsvg.svg());
  const status = page.locator('#status');
  await page.locator('#file').setInputFiles(clip('sound.mp4'));
  await expect(status).toHaveText('sound.mp4 is not a video this browser can play.');
  const buffer = readFileSync(clip('thirty.mp4')).subarray(0, 2000);
  await page.locator('#file').setInputFiles({ name: 'cut.mp4', mimeType: 'video/mp4', buffer });
  await expect(status).toHaveText('cut.mp4 is not a video this browser can play.');
  await expect(page.locator('#picture-name')).toHaveText('thirty.mp4');
  expect(await page.evaluate(() => window.imgsvg.svg())).toBe(before);
  await set(page, 'Start', '1');
  expect(await numbered(page)).toBe(30);
});

test('pictures wait while a clip is open, and come back', async ({ page, draw }) => {
  const svg = (name: string, fill: string) => ({
    name,
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="90" height="60"><rect width="90" height="60" fill="${fill}"/></svg>`), // prettier-ignore
  });
  await page.goto(`/?draw=${draw}#across=12&variance=0`);
  await page.locator('#file').setInputFiles(svg('red.svg', '#f00'));
  await drawn(page);
  const row = group(page).getByRole('radio', { name: '2 blue.svg' });
  await page.locator('#more').setInputFiles([svg('blue.svg', '#00f'), clipFile('thirty.mp4')]);
  await expect(row).toBeChecked();
  await expect(word(page)).toHaveText('thirty.mp4 is a video, which cannot go among pictures. Open it by itself.');
  await page.locator('#file').setInputFiles(clip('thirty.mp4'));
  await expect(page.locator('#picture-name')).toHaveText('thirty.mp4');
  await drawn(page);
  await expect(row).toBeHidden();
  await button(page, 'Play').click();
  await expect(button(page, 'Stop')).toBeVisible();
  await page.locator('#file').setInputFiles(svg('green.svg', '#0f0'));
  await expect(page.locator('#picture-name')).toHaveText('green.svg');
  await drawn(page);
  await expect(button(page, 'Play')).toBeVisible();
  await expect(row).toBeChecked();
  await expect(page.locator('#start-place')).toBeHidden();
  await expect(page.locator('#motion')).toBeVisible();
  expect(await page.evaluate(() => window.imgsvg.svg())).toContain('#0000ff');
});
function clipFile(name: string) {
  return { name, mimeType: 'video/mp4', buffer: readFileSync(clip(name)) };
}

test('a clip stays in its tiles beside a picture that is kept and sharp, which is as it was after it', async ({
  page,
  draw,
}) => {
  const plain = `/?draw=${draw}#shape=square&across=40&variance=0&gap=0`;
  const sharp = (name: string) =>
    group(page).getByRole('radiogroup', { name: 'Sharp' }).getByRole('radio', { name, exact: true });
  await page.goto(plain);
  await page.locator('#file').setInputFiles('public/share.png');
  await expect(page.locator('#picture-name')).toHaveText('share.png');
  await button(page, 'Keep share.png').click();
  await expect(page.locator('#kept-list .name')).toHaveText(['share.png']);
  await sharp('On').check();
  await page.locator('#more').setInputFiles('public/touch-icon.png');
  await sharp('On').check();
  await drawn(page);

  await page.locator('#file').setInputFiles(clip('thirty.mp4'));
  await expect(page.locator('#picture-name')).toHaveText('thirty.mp4');
  await drawn(page);
  for (const id of ['kept', 'kept-word', 'this-picture', 'full-hint'])
    await expect(page.locator(`#${id}`)).toBeHidden();
  await set(page, 'Length', '0.5');
  const beside = await played(page, [3, 12]);
  expect(beside.numbers).toEqual(wanted(30, 0, 15));
  for (const [i, frame] of [3, 12].entries())
    expect(apart(beside.seen[i]!, await held(page, (frame + 0.5) / 30 + 0.001))).toBeLessThan(2);

  // The shelf is still there, and what it opens is a picture again.
  await page.locator('#file').setInputFiles('public/touch-icon.png');
  await expect(page.locator('#picture-name')).toHaveText('touch-icon.png');
  await expect(sharp('Off')).toBeVisible();
  await expect(page.locator('#kept-list .name')).toHaveText(['share.png']);
  await button(page, 'Open share.png first').click();
  await expect(page.locator('#picture-name')).toHaveText('share.png');
  await group(page).getByRole('radio', { name: '1 share.png', exact: true }).check();
  await expect(sharp('On')).toBeChecked();
  await expect(button(page, 'Keep share.png')).toHaveAttribute('aria-pressed', 'true');
});

test('a browser that makes no video still plays a clip', async ({ page, draw }) => {
  await page.addInitScript(() => Reflect.deleteProperty(window, 'VideoEncoder'));
  await open(page, draw, 'thirty.mp4');
  await expect(word(page)).toHaveText('This browser cannot make a video.');
  await expect(button(page, 'Save video')).toBeDisabled();
  await button(page, 'Play').click();
  await expect.poll(() => numbered(page)).toBeGreaterThan(3);
});

test('a clip that plays goes on after the graphics context is lost and given back', async ({ page, draw }) => {
  test.skip(draw !== 'webgl', 'There is no context to lose.');
  await open(page, draw, 'thirty.mp4');
  await button(page, 'Play').click();
  expect(await page.evaluate(() => window.imgsvg.loseContext(200))).toBe(true);
  await expect.poll(() => page.evaluate(() => window.imgsvg.lost())).toBe(false);
  const seen = new Set<number>();
  await expect.poll(async () => seen.add(await numbered(page)).size).toBeGreaterThan(3);
});

for (const width of [375, 320])
  test(`a clip is worked on a phone ${width} wide`, async ({ page, draw }) => {
    await page.setViewportSize({ width, height: 700 });
    await open(page, draw, 'thirty.mp4');
    await page.getByRole('button', { name: 'Video', exact: true }).click();
    for (const target of [button(page, 'Play'), button(page, 'Save video'), box(page, 'Start'), box(page, 'Length')]) {
      await target.scrollIntoViewIfNeeded();
      const { x, width: wide, height } = (await target.boundingBox())!;
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x + wide).toBeLessThanOrEqual(width);
      expect(height).toBeGreaterThanOrEqual(40);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await set(page, 'Start', '1');
    expect(await numbered(page)).toBe(30);
  });
