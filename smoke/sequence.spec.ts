/**
 * Clips and pictures in one video, in the built page. Each frame of the clips in smoke/clips says which it is, in eight
 * bars along the top that are light or dark, the least first.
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

const file = (name: string, as = name, mimeType = name.endsWith('.webm') ? 'video/webm' : 'video/mp4') => ({
  name: as,
  mimeType,
  buffer: readFileSync(`smoke/clips/${name}`),
});
const svg = (name: string, fill: string, width = 160, height = 90) => ({
  name,
  mimeType: 'image/svg+xml',
  buffer: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="${fill}"/></svg>`), // prettier-ignore
});
const drawn = (page: Page) => page.evaluate(() => window.imgsvg.drawn());
const group = (page: Page) => page.locator('#rebuild');
const word = (page: Page) => page.locator('#rebuild-word');
const button = (page: Page, name: string) => group(page).getByRole('button', { name, exact: true });
const box = (page: Page, name: string) => group(page).getByRole('spinbutton', { name: `${name}, as a number` });
const piece = (page: Page, name: string) => page.locator('#pictures').getByRole('radio', { name, exact: true });
const pieces = (page: Page) => page.locator('#pictures .picture');
const edge = (page: Page, key: string) => page.locator(`#pictures [data-edge="${key}"]`);
const choose = (page: Page, set: string, name: string) =>
  group(page).getByRole('radiogroup', { name: set, exact: true }).getByRole('radio', { name, exact: true }).check();

async function set(page: Page, name: string, value: string) {
  await box(page, name).fill(value);
  await box(page, name).press('Enter');
  await drawn(page);
}
type Given = ReturnType<typeof file>;
const PLAIN = 'shape=square&across=40&variance=0&gap=0';
async function open(page: Page, draw: Kind, first: Given, others: readonly Given[], settings = PLAIN) {
  await page.goto(`/?draw=${draw}#${settings}`);
  await page.locator('#file').setInputFiles(first);
  await expect(page.locator('#picture-name')).toHaveText(first.name);
  await page.locator('#more').setInputFiles([...others]);
  await expect(pieces(page)).toHaveCount(others.length + 1);
  await drawn(page);
}

/** Which frame of a clip is drawn. */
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
const heldAt = async (page: Page, seconds: number) => {
  await page.evaluate((at) => window.imgsvg.hold(at), seconds);
  return numbered(page);
};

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
/** The video, a frame at a time: which each says it is, and some as they look. */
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
        if (looks.includes(i)) seen.push(average({ width, height, data: context.getImageData(0, 0, width, height).data })); // prettier-ignore
      }
      return { numbers, seen };
    },
    [video, looks, await player.evaluateHandle(averager)] as const,
  );
  await player.close();
  return found;
}
/** The preview held at the time of that frame of the video. */
const lookAt = async (page: Page, frame: number) =>
  page.evaluate(
    async ([at, average]) => {
      await window.imgsvg.hold(at);
      const { width, height } = await window.imgsvg.pixels(1);
      return average(await window.imgsvg.pixels(1080 / Math.max(width, height)));
    },
    [frame / 30, await page.evaluateHandle(averager)] as const,
  );
const apart = (a: readonly number[], b: readonly number[]) =>
  a.reduce((sum, value, i) => sum + Math.abs(value - b[i]!), 0) / a.length;
/** Which frame of a clip at 30 a second is on show at that frame of the video, where it has stood since `from`. */
const frameOf = (i: number, from: number, start: number) => Math.floor((start + (i - from + 0.5) / 30 + 0.001) * 30);

/** The first stands from 0.7 to 2.3 s of itself, and the second from 0.5 to 1.5. Each crossing is a second. */
test('two clips make a video in which each plays in its place, as the preview has it', async ({ page, draw }) => {
  test.slow();
  await open(page, draw, file('thirty.mp4'), [file('sixty.mov')]);
  await set(page, 'Duration', '1');
  await expect(page.locator('#film-length')).toContainText('4.6 seconds long');
  const looks = [20, 52, 63, 74, 90, 112, 125];
  const { numbers, seen } = await played(page, looks);
  expect(numbers).toHaveLength(138);
  for (let i = 0; i < 48; i++) expect(numbers[i], `frame ${i}`).toBe(frameOf(i, 0, 0.7));
  for (let i = 78; i < 108; i++)
    expect(numbers[i], `frame ${i}`).toBe(Math.floor((0.5 + (i - 78 + 0.5) / 30 + 0.001) * 60));
  for (const [i, frame] of looks.entries())
    expect(apart(seen[i]!, await lookAt(page, frame)), `frame ${frame}`).toBeLessThan(2);
});

test('a clip that has to be stepped through goes among the rest', async ({ page, draw }) => {
  test.slow();
  await open(page, draw, svg('blue.svg', '#00f', 160, 96), [file('vp9.webm'), file('thirty.mp4')]);
  await set(page, 'Duration', '1');
  await set(page, 'Pause', '0.1');
  // The first stands for 0.1 s, the second for 0.6 from 0.2 s of itself, and the third for 1.6.
  const looks = [20, 60, 125];
  const { numbers, seen } = await played(page, looks);
  expect(numbers).toHaveLength(159);
  expect(numbers.slice(33, 51)).toEqual(Array.from({ length: 18 }, (_, i) => frameOf(i, 0, 0.2)));
  expect(numbers.slice(81, 129)).toEqual(Array.from({ length: 48 }, (_, i) => frameOf(i, 0, 0.7)));
  for (const [i, frame] of looks.entries())
    expect(apart(seen[i]!, await lookAt(page, frame)), `frame ${frame}`).toBeLessThan(2);
});

test('clips play by the time in the video, and end with it', async ({ page, draw }) => {
  await page.addInitScript(() => {
    const made: HTMLVideoElement[] = [];
    Object.assign(window, { players: made });
    const make = document.createElement.bind(document);
    document.createElement = (name: string) => {
      const element = make(name);
      if (element instanceof HTMLVideoElement) made.push(element);
      return element;
    };
  });
  await open(page, draw, file('thirty.mp4'), [file('twenty-four.mp4')]);
  await set(page, 'Duration', '1');
  await piece(page, '1 thirty.mp4').check();
  await drawn(page);
  await button(page, 'Play').click();
  const found = await page.evaluate(async () => {
    const { players } = window as unknown as { players: HTMLVideoElement[] };
    const x = (element: Element) => element.getBoundingClientRect();
    const all = [...document.querySelectorAll('#pictures .picture')];
    const line = document.querySelector('#pictures .strip-line')!;
    const off: number[][] = [[], []];
    const knocked = new Set<number>();
    const began = performance.now();
    while (performance.now() - began < 5000) {
      await new Promise(requestAnimationFrame);
      all.forEach((piece, i) => {
        const { left, width } = x(piece);
        const part = (x(line).left + 1 - left) / width;
        const [start, lasts] = [
          [0.7, 1.6],
          [0.5, 1],
        ][i]!;
        // Knocked out of step the first time round, it is to come back.
        if (part > 0.1 && part < 0.5 && !knocked.has(i)) {
          knocked.add(i);
          players[i]!.currentTime += 0.4;
        }
        if (part > 0.05 && part < 0.95) off[i]!.push(Math.abs(players[i]!.currentTime - (start! + part * lasts!)));
      });
    }
    return off.map((all) => all.sort((a, b) => a - b));
  });
  for (const off of found) {
    expect(off.length).toBeGreaterThan(10);
    expect(off[Math.floor(off.length * 0.8)]).toBeLessThan(0.1);
  }
  const paused = () =>
    page.evaluate(() => (window as unknown as { players: HTMLVideoElement[] }).players.map(({ paused }) => paused));
  await button(page, 'Stop').click();
  expect(await paused()).toEqual([true, true]);
  // What is on show is laid from the frame at Start again.
  await drawn(page);
  expect(await numbered(page)).toBe(21);
  await button(page, 'Play').click();
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { get: () => true, configurable: true });
    // Held, as no frame is asked for while a page is hidden.
    window.requestAnimationFrame = () => 0;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(await paused()).toEqual([true, true]);
  await button(page, 'Stop').click();
  // One that is taken away is let go of.
  await piece(page, '2 twenty-four.mp4').check();
  await page.getByRole('button', { name: 'Remove twenty-four.mp4' }).click();
  await expect(pieces(page)).toHaveCount(1);
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { players: HTMLVideoElement[] }).players[1]!.src))
    .toBe('');
});

test('each clip has its own Start and Length, which stay with it', async ({ page, draw }) => {
  await open(page, draw, svg('blue.svg', '#00f', 160, 96), [file('thirty.mp4'), file('twenty-four.mp4')]);
  await expect(piece(page, '2 thirty.mp4')).toBeChecked();
  await expect(page.locator('#this-picture-name')).toHaveText('This clip: 2 thirty.mp4');
  await expect(page.locator('#sharp-row')).toBeHidden();
  await expect(box(page, 'Start')).toHaveValue('0.7');
  await expect(box(page, 'Length')).toHaveValue('1.6');
  await set(page, 'Start', '1');
  expect(await numbered(page)).toBe(30);
  await set(page, 'Length', '0.8');

  await piece(page, '3 twenty-four.mp4').check();
  await expect(box(page, 'Start')).toHaveValue('0.5');
  await expect(box(page, 'Length')).toHaveValue('1');
  await piece(page, '1 blue.svg').check();
  await expect(page.locator('#footage')).toBeHidden();
  await expect(page.locator('#sharp-row')).toBeVisible();

  // Told of all, only what is not a clip stands for longer.
  await set(page, 'Pause', '3');
  await set(page, 'Duration', '2');
  await expect(pieces(page).locator('.time')).toHaveText(['3 s', '0.8 s', '1 s']);
  await group(page).getByLabel('For', { exact: true }).selectOption('2 thirty.mp4');
  await expect(page.locator('#pause-place')).toBeHidden();

  await piece(page, '2 thirty.mp4').check();
  await page.getByRole('button', { name: 'Move thirty.mp4 later' }).click();
  await drawn(page);
  await expect(piece(page, '3 thirty.mp4')).toBeChecked();
  await expect(box(page, 'Start')).toHaveValue('1');
  await expect(box(page, 'Length')).toHaveValue('0.8');
  expect(await numbered(page)).toBe(30);
  // 3 s, a crossing of 2, a second, another of 2, and there.
  expect(await heldAt(page, 8 + 0.4)).toBe(frameOf(12, 0, 1));
  expect(await heldAt(page, 5 + 0.5)).toBe(24);
});

test('the edge of a clip in the strip is its Length, and Escape leaves it', async ({ page, draw }) => {
  await open(page, draw, svg('blue.svg', '#00f', 160, 96), [file('thirty.mp4')]);
  const time = pieces(page).nth(1).locator('.time');
  const drag = async (by: number, escape = false) => {
    const { x, y, width, height } = (await edge(page, 'pause-1').boundingBox())!;
    await page.mouse.move(x + width / 2, y + height / 2);
    await page.mouse.down();
    await page.mouse.move(x + width / 2 + by, y + height / 2, { steps: 4 });
    if (escape) await page.keyboard.press('Escape');
    await page.mouse.up();
    await drawn(page);
  };
  await drag(-500, true);
  await expect(time).toHaveText('1.6 s');
  await drag(-500);
  await expect(time).toHaveText('0.5 s');
  await expect(box(page, 'Length')).toHaveValue('0.5');
  // As far as there is any of it left.
  await drag(900);
  await expect(time).toHaveText('2.3 s');
});

test('a clip by itself becomes one of several and is by itself again', async ({ page, draw }) => {
  await page.goto(`/?draw=${draw}#${PLAIN}`);
  await page.locator('#file').setInputFiles(file('thirty.mp4'));
  await expect(page.locator('#picture-name')).toHaveText('thirty.mp4');
  await drawn(page);
  await expect(box(page, 'Start')).toHaveValue('0');
  await expect(box(page, 'Length')).toHaveValue('3');
  await expect(page.locator('#pictures')).toBeHidden();
  const before = await page.evaluate(() => window.imgsvg.svg());
  await page.locator('#more').setInputFiles(svg('tall.svg', '#f00', 90, 160));
  await expect(piece(page, '2 tall.svg')).toBeChecked();
  await drawn(page);
  await piece(page, '1 thirty.mp4').check();
  await drawn(page);
  await expect(box(page, 'Start')).toHaveValue('0.7');
  await expect(box(page, 'Length')).toHaveValue('1.6');
  expect(await numbered(page)).toBe(21);
  await piece(page, '2 tall.svg').check();
  await page.getByRole('button', { name: 'Remove tall.svg' }).click();
  await expect(page.locator('#pictures')).toBeHidden();
  await drawn(page);
  await expect(box(page, 'Length')).toHaveValue('3');
  expect(await page.evaluate(() => window.imgsvg.svg())).toBe(before);
});

test('a clip taken away as its frame is being read holds nothing up', async ({ page, draw }) => {
  await open(page, draw, svg('blue.svg', '#00f'), [file('twenty-four.mp4'), file('thirty.mp4')]);
  await page.evaluate(() => {
    // As a long one is that takes a while to come to a place: this one never does.
    const given = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!;
    let held = false;
    Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', {
      get(this: HTMLMediaElement) {
        return given.get!.call(this) as number;
      },
      set(this: HTMLMediaElement, to: number) {
        if (held) given.set!.call(this, to);
        held = true;
      },
    });
    const start = document.querySelector<HTMLInputElement>('#start')!;
    start.value = '1';
    start.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const began = Date.now();
  await page.getByRole('button', { name: 'Remove twenty-four.mp4' }).click();
  await expect(pieces(page)).toHaveCount(2);
  await set(page, 'Start', '1');
  expect(await numbered(page)).toBe(30);
  // It is given up on after 20 s, and is not to be waited for.
  expect(Date.now() - began).toBeLessThan(10_000);
});

test('a clip is brought to the proportions of whatever is first', async ({ page, draw }) => {
  await open(page, draw, svg('blue.svg', '#00f', 160, 96), [file('thirty.mp4')]);
  expect(await numbered(page)).toBe(21);
  await page.locator('#file').setInputFiles(svg('tall.svg', '#f00', 60, 160));
  await expect(page.locator('#picture-name')).toHaveText('tall.svg');
  await drawn(page);
  await expect(piece(page, '2 thirty.mp4')).toBeChecked();
  const shape = await page.evaluate(() => window.imgsvg.pixels(1).then(({ width, height }) => width / height));
  expect(shape).toBeLessThan(0.5);
  await choose(page, 'Proportions', 'Whole');
  await drawn(page);
  // The bars fill its middle now, with its edge above and below.
  const levels = await page.evaluate(async () => {
    const { width, height, data } = await window.imgsvg.pixels(1);
    const middle = Math.round(height / 2 - width * 0.6 * 0.33);
    return Array.from({ length: 8 }, (_, bit) => (data[(middle * width + Math.floor(((bit + 0.5) * width) / 8)) * 4]! > 128 ? 1 : 0)); // prettier-ignore
  });
  expect(levels.reduce<number>((sum, on, bit) => sum + (on << bit), 0)).toBe(21);
});

test('files that cannot be read are named, and the rest go in', async ({ page, draw }) => {
  await open(page, draw, file('thirty.mp4'), [svg('blue.svg', '#00f')]);
  await page
    .locator('#more')
    .setInputFiles([
      file('sound.mp4'),
      { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('no') },
      file('twenty-four.mp4'),
    ]);
  await expect(pieces(page)).toHaveCount(3);
  await expect(word(page)).toHaveText(
    'sound.mp4 is not a video this browser can play. notes.txt is not a picture this browser can read.',
  );
  await expect(page.locator('#pictures .picture.clip')).toHaveCount(2);
});

test('a video with clips past two minutes plays and is not saved', async ({ page, draw }) => {
  await open(page, draw, svg('blue.svg', '#00f'), [file('thirty.mp4')]);
  await expect(button(page, 'Save video')).toBeEnabled();
  await page.evaluate(() => {
    // As if it were a minute long, which a file of that length would be too large to keep here for.
    Object.defineProperty(HTMLMediaElement.prototype, 'duration', { get: () => 100 });
  });
  await page.locator('#more').setInputFiles([file('sixty.mov'), file('twenty-four.mp4')]);
  await expect(pieces(page)).toHaveCount(4);
  await expect(button(page, 'Save video')).toBeDisabled();
  await expect(page.locator('#long-hint')).toBeVisible();
  await expect(button(page, 'Play')).toBeEnabled();
});

test('a save is called off by a change, and another is whole', async ({ page, draw }) => {
  test.slow();
  await open(page, draw, file('thirty.mp4'), [file('sixty.mov')], 'shape=square&across=120&variance=0&gap=0');
  await button(page, 'Save video').click();
  await expect(button(page, 'Cancel')).toBeVisible();
  await set(page, 'Duration', '1');
  await expect(button(page, 'Save video')).toBeVisible();
  const { numbers } = await played(page);
  expect(numbers).toHaveLength(138);
  expect(numbers[47]).toBe(frameOf(47, 0, 0.7));
});

test('it goes on in a crossing after the graphics context is lost', async ({ page, draw }) => {
  test.skip(draw !== 'webgl', 'There is no context to lose.');
  // On a busy machine, reading what is drawn in a crossing takes software a second or two each time.
  test.slow();
  await open(page, draw, file('thirty.mp4'), [file('sixty.mov')]);
  await set(page, 'Duration', '1');
  await button(page, 'Play').click();
  expect(await page.evaluate(() => window.imgsvg.loseContext(200))).toBe(true);
  await expect.poll(() => page.evaluate(() => window.imgsvg.lost())).toBe(false);
  const seen = new Set<number>();
  await expect
    .poll(async () => seen.add(await numbered(page)).size, { intervals: [100], timeout: 30_000 })
    .toBeGreaterThan(5);
});

for (const width of [375, 320])
  test(`clips among pictures are worked on a phone ${width} wide`, async ({ page, draw }) => {
    await page.setViewportSize({ width, height: 700 });
    await open(page, draw, svg('blue.svg', '#00f'), [file('thirty.mp4')]);
    await page.getByRole('button', { name: 'Video', exact: true }).click();
    for (const target of [box(page, 'Start'), box(page, 'Length'), button(page, 'Play')]) {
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
