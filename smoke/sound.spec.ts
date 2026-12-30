/**
 * The sound of clips in the built page. Those in smoke/clips that are heard have a tone of 20 ms at each half second from
 * the first on: heard.mp4 and heard.webm one of 1000 Hz, and heard.mov one of 3000.
 */
import { readFileSync, truncateSync, writeFileSync } from 'node:fs';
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

const file = (name: string, as = name) => ({
  name: as,
  mimeType: name.endsWith('.webm') ? 'video/webm' : name.endsWith('.mov') ? 'video/quicktime' : 'video/mp4',
  buffer: readFileSync(`smoke/clips/${name}`),
});
const red = {
  name: 'red.svg',
  mimeType: 'image/svg+xml',
  buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="96"><rect width="160" height="96" fill="red"/></svg>'), // prettier-ignore
};
type Given = typeof red;

const group = (page: Page) => page.locator('#rebuild');
const box = (page: Page, name: string) => group(page).getByRole('spinbutton', { name: `${name}, as a number` });
const drawn = (page: Page) => page.evaluate(() => window.imgsvg.drawn());
async function set(page: Page, name: string, value: string) {
  await box(page, name).fill(value);
  await box(page, name).press('Enter');
  await drawn(page);
}
async function open(page: Page, draw: Kind, first: Given, others: readonly Given[] = []) {
  await page.goto(`/?draw=${draw}#shape=square&across=12&variance=0&gap=0`);
  await page.locator('#file').setInputFiles(first);
  await expect(page.locator('#picture-name')).toHaveText(first.name);
  if (others.length) {
    await page.locator('#more').setInputFiles([...others]);
    await expect(page.locator('#pictures .picture')).toHaveCount(others.length + 1);
  }
  await drawn(page);
}

interface Tone {
  /** When it begins, in seconds. */
  readonly at: number;
  readonly hertz: number;
}
/** What is heard in the video, by a decoder that knows nothing of how it was made: each tone, and how loud it all is. */
async function heard(page: Page) {
  const base64 = await page.evaluate(async () => {
    const bytes = await window.imgsvg.film();
    let text = '';
    for (let i = 0; i < bytes.length; i += 4096) text += String.fromCharCode(...bytes.subarray(i, i + 4096));
    return btoa(text);
  });
  const player = await page.context().newPage();
  const found = await player.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (one) => one.charCodeAt(0));
    const text = Array.from(bytes.subarray(0, 60_000), (byte) => String.fromCharCode(byte)).join('');
    const film = document.createElement('video');
    film.muted = true;
    film.src = `data:video/mp4;base64,${base64}`;
    await new Promise((resolve, reject) => {
      film.onloadeddata = resolve;
      film.onerror = () => reject(new Error(film.error?.message));
    });
    const lasts = film.duration;
    if (!text.includes('soun')) return { lasts, tones: undefined };
    const all = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(bytes.buffer);
    const side = all.getChannelData(0);
    const tones: { at: number; hertz: number }[] = [];
    for (let i = 0; i < side.length; i++) {
      if (Math.abs(side[i]!) < 0.15) continue;
      // How often it goes from below to above in the 15 ms after it has begun.
      let ups = 0;
      for (let k = i + 48; k < i + 48 + 720; k++) if (side[k - 1]! < 0 && side[k]! >= 0) ups++;
      tones.push({ at: i / 48000, hertz: Math.round(ups / 0.015 / 500) * 500 });
      i += 48000 * 0.1;
    }
    return { lasts, tones };
  }, base64);
  await player.close();
  return found;
}
const near = (tones: readonly Tone[] | undefined, wanted: readonly (readonly [number, number])[]) => {
  expect(tones?.map(({ hertz }) => hertz)).toEqual(wanted.map(([, hertz]) => hertz));
  tones!.forEach(({ at }, i) => expect(Math.abs(at - wanted[i]![0]), `${at}`).toBeLessThan(0.01));
};

test('a clip is saved with the part of its sound that is used', async ({ page, draw }) => {
  await open(page, draw, file('heard.mp4'));
  await set(page, 'Start', '0.8');
  await set(page, 'Length', '1.5');
  const { tones, lasts } = await heard(page);
  expect(lasts).toBeCloseTo(1.5, 1);
  near(tones, [[0.2, 1000], [0.7, 1000], [1.2, 1000]]); // prettier-ignore
});

test('one that only the browser can read is heard too', async ({ page, draw }) => {
  await open(page, draw, file('heard.webm'));
  await set(page, 'Start', '0.2');
  await set(page, 'Length', '0.6');
  near((await heard(page)).tones, [[0.3, 1000]]);
});

/**
 * The first stands for its 1.4 s from 0.7, the picture for 1 s, and the last for its 1 s from 0.4. Each crossing is 1 s,
 * in which a clip goes on from where it stood, and comes in from before its Start.
 */
test('clips among pictures are each heard where they are seen, through the crossings too', async ({ page, draw }) => {
  await open(page, draw, file('heard.mp4'), [red, file('heard.mov')]);
  await set(page, 'Duration', '1');
  await set(page, 'Pause', '1');
  for (const [name, start, length] of [
    ['1 heard.mp4', '0.7', '1.4'],
    ['3 heard.mov', '0.4', '1'],
  ] as const) {
    await page.locator('#pictures').getByRole('radio', { name, exact: true }).check();
    await set(page, 'Start', start);
    await set(page, 'Length', length);
  }
  const { tones, lasts } = await heard(page);
  expect(lasts).toBeCloseTo(6.4, 1);
  near(tones, [
    ...[0.3, 0.8, 1.3, 1.8].map((at) => [at, 1000] as const),
    ...[4.5, 5, 5.5].map((at) => [at, 3000] as const),
    [6.2, 1000],
  ]);
});

test('one with no sound has none in its file, and says so', async ({ page, draw }) => {
  await open(page, draw, file('sixty.mov'));
  await expect(group(page).getByText('It has no sound.')).toBeVisible();
  expect((await heard(page)).tones).toBeUndefined();
});

test('one whose sound cannot be read is named, and is saved silent', async ({ page, draw }) => {
  await open(page, draw, file('vp9.webm'), [file('heard.mov')]);
  await expect(group(page).getByText('No sound can be read from vp9.webm, so it is silent.')).toBeVisible();
  const { tones } = await heard(page);
  expect(tones!.every(({ hertz }) => hertz === 3000)).toBe(true);
});

test('where the browser cannot write sound, that is said before the video is saved, and it is saved', async ({
  page,
  draw,
}) => {
  await page.route('**/sound.worker*.js', async (route) => {
    const answer = await route.fetch();
    await route.fulfill({ response: answer, body: `self.AudioEncoder = undefined;${await answer.text()}` });
  });
  await open(page, draw, file('heard.mp4'));
  await expect(group(page).getByText('This browser cannot save sound')).toBeVisible();
  await set(page, 'Length', '0.6');
  expect((await heard(page)).tones).toBeUndefined();
});

test('called off, and changed at once, the next is as it should be', async ({ page, draw }) => {
  await open(page, draw, file('heard.mp4'));
  await group(page).getByRole('button', { name: 'Save video', exact: true }).click();
  await group(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  await set(page, 'Start', '1.4');
  await set(page, 'Length', '0.5');
  near((await heard(page)).tones, [[0.1, 1000]]);
});

/** One time the page set some sound going. */
interface Begun {
  /** On the clock of its context, and how far into the sound that was. */
  readonly when: number;
  readonly from: number;
  readonly loops: boolean;
  readonly lasts: number;
}
declare global {
  interface Window {
    /** Kept by `listening`: what was set going, the sound of the last, and the players of clips. */
    begun: Begun[];
    last: { buffer: AudioBuffer; context: AudioContext; level: AnalyserNode } | undefined;
    players: HTMLVideoElement[];
  }
}
/** Has the browser itself say what is set going, so that the page is not asked how well it does. */
const listening = (page: Page) =>
  page.addInitScript(() => {
    window.begun = [];
    window.players = [];
    // eslint-disable-next-line @typescript-eslint/unbound-method -- called on what it was taken from
    const begin = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (when = 0, from = 0) {
      const context = this.context as AudioContext;
      window.begun.push({ when: context.currentTime, from, loops: this.loop, lasts: this.buffer!.duration });
      window.last = { ...window.last!, buffer: this.buffer!, context };
      begin.call(this, when, from);
    };
    // eslint-disable-next-line @typescript-eslint/unbound-method -- called on what it was taken from
    const connect = AudioNode.prototype.connect as (to: AudioNode) => AudioNode;
    AudioNode.prototype.connect = function (this: AudioNode, to: AudioNode) {
      if (to instanceof AudioDestinationNode) {
        const level = new AnalyserNode(this.context, { fftSize: 32768 });
        connect.call(this, level);
        window.last = { ...window.last!, level };
      }
      return connect.call(this, to);
    } as typeof AudioNode.prototype.connect;
    const make = document.createElement.bind(document);
    document.createElement = (name: string, how?: ElementCreationOptions) => {
      const made = make(name, how);
      if (made instanceof HTMLVideoElement) window.players.push(made);
      return made;
    };
  });
/**
 * How far the sound is ahead of the player of the clip there is, in seconds, in the middle of all the frames of so long:
 * its place in the file against where the mix has that place, which is `shift` seconds later. Round is counted out.
 */
const apart = (page: Page, shift: number, long = 1500) =>
  page.evaluate(
    async ([shift, long]) => {
      const found: number[] = [];
      const until = performance.now() + long!;
      while (performance.now() < until) {
        await requestAnimationFrame_();
        const player = window.players.find((one) => !one.paused && !one.seeking);
        const begun = window.begun.at(-1);
        if (!player || !begun) continue;
        const { context } = window.last!;
        const heard = begun.from + context.currentTime - begun.when - context.outputLatency;
        const off = heard - (player.currentTime + shift!);
        found.push(begun.loops ? off - begun.lasts * Math.round(off / begun.lasts) : off);
      }
      function requestAnimationFrame_() {
        return new Promise((resolve) => requestAnimationFrame(resolve));
      }
      found.sort((a, b) => a - b);
      return { count: found.length, middle: found[found.length >> 1]!, begun: window.begun.length };
    },
    [shift, long],
  );
const together = async (page: Page, shift: number) => {
  const { count, middle } = await apart(page, shift);
  expect(count).toBeGreaterThan(5);
  expect(Math.abs(middle), `${middle}`).toBeLessThan(0.1);
};
const begun = (page: Page) => page.evaluate(() => window.begun.length);
/** Where the tones are in what is being played, and how loud the loudest of it is. */
const played = (page: Page) =>
  page.evaluate(() => {
    const side = window.last!.buffer.getChannelData(0);
    const at: number[] = [];
    let loudest = 0;
    for (const value of side) loudest = Math.max(loudest, Math.abs(value));
    for (let i = 0; i < side.length; i++)
      if (Math.abs(side[i]!) > loudest / 4) {
        at.push(i / 48000);
        i += 4800;
      }
    return { at, loudest, lasts: side.length / 48000 };
  });
/** How loud what comes out has been at the loudest, over some 0.7 s. */
const level = (page: Page) =>
  page.evaluate(() => {
    const all = new Float32Array(32768);
    window.last!.level.getFloatTimeDomainData(all);
    return all.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  });
const button = (page: Page, name: string) => group(page).getByRole('button', { name, exact: true });

test('Play is heard as it is saved, in step with a clip by itself, round and round', async ({ page, draw }) => {
  await listening(page);
  await open(page, draw, file('heard.mp4'));
  await set(page, 'Start', '0.8');
  await set(page, 'Length', '1.5');
  await button(page, 'Play').click();
  await expect.poll(() => begun(page)).toBeGreaterThan(0);
  await together(page, -0.8);
  await page.waitForTimeout(1500);
  await together(page, -0.8);
  const { at, lasts } = await played(page);
  expect(lasts).toBeCloseTo(1.5, 3);
  near(at.map((one) => ({ at: one, hertz: 0 })), [[0.2, 0], [0.7, 0], [1.2, 0]]); // prettier-ignore
  await button(page, 'Stop').click();
  await expect.poll(() => page.evaluate(() => window.last!.context.state)).toBe('suspended');
});

test('clips among pictures are heard in step, and a change of Length or Volume is heard soon', async ({
  page,
  draw,
}) => {
  await listening(page);
  await open(page, draw, file('heard.mp4'), [red]);
  await set(page, 'Duration', '1');
  await set(page, 'Pause', '1');
  await page.locator('#pictures').getByRole('radio', { name: '1 heard.mp4', exact: true }).check();
  await set(page, 'Start', '0.5');
  await set(page, 'Length', '2');
  await button(page, 'Play').click();
  await expect.poll(() => begun(page)).toBe(1);
  await together(page, -0.5);
  const before = await played(page);
  expect(before.lasts).toBeCloseTo(5, 3);

  const soon = async (name: string, value: string) => {
    const had = await begun(page);
    await box(page, name).fill(value);
    const from = Date.now();
    await expect.poll(() => begun(page), { intervals: [20] }).toBeGreaterThan(had);
    expect(Date.now() - from).toBeLessThan(500);
    await expect(button(page, 'Stop')).toBeVisible();
  };
  await soon('Volume', '50');
  expect((await played(page)).loudest).toBeCloseTo(before.loudest / 2, 2);
  await soon('Length', '1.2');
  expect((await played(page)).lasts).toBeCloseTo(4.2, 3);
  // Once it has come round to the clip again.
  await expect
    .poll(() => page.evaluate(() => window.players.some((one) => !one.paused && !one.seeking)), { timeout: 8000 })
    .toBe(true);
  await together(page, -0.5);
});

test('Mute is for the page alone, and goes on from one Play to the next', async ({ page, draw }) => {
  await listening(page);
  await open(page, draw, file('heard.mp4'));
  await button(page, 'Play').click();
  await expect.poll(() => level(page)).toBeGreaterThan(0.1);
  await button(page, 'Mute').press('Enter');
  await expect(button(page, 'Mute')).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(900);
  expect(await level(page)).toBeLessThan(0.001);
  await expect(button(page, 'Stop')).toBeVisible();
  await button(page, 'Stop').click();
  await button(page, 'Play').click();
  await page.waitForTimeout(900);
  expect(await level(page)).toBeLessThan(0.001);
  await button(page, 'Mute').click();
  await expect.poll(() => level(page)).toBeGreaterThan(0.1);
  await button(page, 'Mute').click();
  await set(page, 'Length', '0.8');
  expect((await heard(page)).tones?.length).toBe(1);
});

test('Volume is in the file, at 0 it is silent, and there is none where there is nothing to hear', async ({
  page,
  draw,
}) => {
  await open(page, draw, file('heard.mp4'));
  await set(page, 'Length', '0.8');
  await set(page, 'Volume', '0');
  expect((await heard(page)).tones).toBeUndefined();
  await page.locator('#file').setInputFiles(file('sixty.mov'));
  await expect(group(page).getByText('It has no sound.')).toBeVisible();
  await expect(box(page, 'Volume')).toBeHidden();
  await expect(button(page, 'Mute')).toBeHidden();
});

test('sound that was held up, as where the headphones are changed, comes back to where the picture is', async ({
  page,
  draw,
}) => {
  await listening(page);
  await open(page, draw, file('heard.mp4'));
  await button(page, 'Play').click();
  await expect.poll(() => begun(page)).toBe(1);
  await page.evaluate(() => window.last!.context.suspend());
  await page.waitForTimeout(700);
  await page.evaluate(() => window.last!.context.resume());
  await expect.poll(() => begun(page)).toBe(2);
  await page.waitForTimeout(300);
  await together(page, 0);
  // Sent once, and not over and over.
  expect(await begun(page)).toBe(2);
});

test('a page that was hidden goes on in step', async ({ page, draw }) => {
  await listening(page);
  await open(page, draw, file('heard.mp4'));
  await button(page, 'Play').click();
  await expect.poll(() => begun(page)).toBeGreaterThan(0);
  const hide = (hidden: boolean) =>
    page.evaluate((hidden) => {
      Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await hide(true);
  await expect.poll(() => page.evaluate(() => window.last!.context.state)).toBe('suspended');
  await page.waitForTimeout(700);
  await hide(false);
  await page.waitForTimeout(500);
  await together(page, 0);
});

/** Music that is a tone of 2000 Hz for 20 ms at each of these, in seconds, as a WAV of 8 bits. */
function wav(name: string, lasts: number, tones: readonly number[], rate = 48000) {
  const bytes = Buffer.alloc(44 + Math.round(lasts * rate), 128);
  bytes.write('RIFF', 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(rate, 24);
  bytes.writeUInt32LE(rate, 28);
  bytes.writeUInt16LE(1, 32);
  bytes.writeUInt16LE(8, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(bytes.length - 44, 40);
  for (const tone of tones)
    for (let i = 0; i < rate / 50; i++)
      bytes[44 + Math.round(tone * rate) + i] = 128 + Math.round(60 * Math.sin((2 * Math.PI * 2000 * i) / rate));
  return { name, mimeType: 'audio/wav', buffer: bytes };
}
const music = (page: Page) => page.getByRole('group', { name: 'Music', exact: true });
const musicBox = (page: Page, name: string) =>
  music(page).getByRole('spinbutton', { name: `${name}, as a number`, exact: true });
async function addMusic(page: Page, given: Given | string) {
  await page.locator('#music-file').setInputFiles(given);
  await expect(music(page).getByText(/^Reading/)).toBeHidden();
}

test('music lies under a picture, from its Start, again and again', async ({ page, draw }) => {
  await open(page, draw, red);
  await set(page, 'Pause', '3');
  await addMusic(page, wav('drum.wav', 1.2, [0.3, 0.9]));
  await expect(music(page).getByText('drum.wav')).toBeVisible();
  await musicBox(page, 'Start').fill('0.2');
  await musicBox(page, 'Start').press('Enter');
  const { tones, lasts } = await heard(page);
  const wanted: [number, number][] = [];
  // All but the last second, in which it goes.
  for (let round = 0; round < lasts - 1; round++)
    for (const at of [round + 0.1, round + 0.7]) if (at < lasts - 1) wanted.push([at, 2000]);
  expect(wanted.length).toBeGreaterThan(3);
  near(tones?.filter(({ at }) => at < lasts - 1), wanted); // prettier-ignore
});

test('music and a clip are heard together, and music is louder or softer, changed and removed as it plays', async ({
  page,
  draw,
}) => {
  await listening(page);
  await page.addInitScript(() => {
    // eslint-disable-next-line @typescript-eslint/unbound-method -- called on what it was taken from
    const post = Worker.prototype.postMessage as (message: unknown, transfer: Transferable[]) => void;
    const said: string[] = ((window as unknown as { said: string[] }).said = []);
    Worker.prototype.postMessage = function (this: Worker, message: { type?: string; key?: number }, transfer = []) {
      if (message.key !== undefined) said.push(`${message.type} ${message.key}`);
      post.call(this, message, transfer as Transferable[]);
    };
  });
  await open(page, draw, file('heard.mp4'));
  await set(page, 'Length', '2');
  await addMusic(page, wav('drum.wav', 2, [0.2]));
  await button(page, 'Play').click();
  await expect.poll(() => begun(page)).toBe(1);
  near((await played(page)).at.map((at) => ({ at, hertz: 0 })), [[0.2, 0], [0.5, 0], [1, 0], [1.5, 0]]); // prettier-ignore
  await together(page, 0);

  await musicBox(page, 'Volume').fill('0');
  await expect.poll(() => begun(page)).toBe(2);
  expect((await played(page)).at.length).toBe(3);
  await musicBox(page, 'Volume').fill('100');
  await expect.poll(() => begun(page)).toBe(3);

  await addMusic(page, wav('bell.wav', 2, [0.7]));
  await expect(music(page).getByText('bell.wav')).toBeVisible();
  await expect.poll(async () => (await played(page)).at[1]).toBeCloseTo(0.7, 2);
  await expect(button(page, 'Stop')).toBeVisible();

  await button(page, 'Remove music').press('Enter');
  await expect(page.locator('#music-file')).toBeFocused();
  await expect(musicBox(page, 'Volume')).toBeHidden();
  await expect.poll(async () => (await played(page)).at.length).toBe(3);
  const said = await page.evaluate(() => (window as unknown as { said: string[] }).said);
  const whole = new Set(said.filter((one) => one.startsWith('whole')).map((one) => one.split(' ')[1]));
  expect(whole.size).toBe(2);
  for (const key of whole) expect(said).toContain(`close ${key}`);
  await button(page, 'Stop').click();
  expect((await heard(page)).tones!.every(({ hertz }) => hertz === 1000)).toBe(true);
});

test('music that cannot be used is refused with why, and what there was goes on', async ({ page, draw }, info) => {
  await open(page, draw, red);
  await expect(button(page, 'Mute')).toBeHidden();
  await addMusic(page, wav('drum.wav', 1, [0.3]));
  await expect(button(page, 'Mute')).toBeVisible();
  const large = info.outputPath('large.wav');
  writeFileSync(large, '');
  truncateSync(large, 50e6 + 1);
  for (const [given, why] of [
    [{ name: 'notes.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('not music') }, 'notes.mp3 is not music this browser can play.'], // prettier-ignore
    [file('sixty.mov'), 'sixty.mov has no sound.'],
    [wav('long.wav', 601, [], 8000), 'Music can be 50 MB and 10 minutes at most.'],
    [large, 'Music can be 50 MB and 10 minutes at most.'],
  ] as const) {
    await addMusic(page, given);
    await expect(music(page).getByText(why)).toBeVisible();
    await expect(music(page).getByText('drum.wav')).toBeVisible();
  }
});

for (const width of [375, 320])
  test(`on a phone ${width} wide all of it fits, and is large enough to press`, async ({ page, draw }) => {
    await page.setViewportSize({ width, height: 700 });
    await open(page, draw, file('heard.mp4'));
    await page.getByRole('button', { name: 'Video', exact: true }).click();
    await addMusic(page, wav('a-very-long-name-for-a-piece-of-music-that-does-not-fit.wav', 1, [0.3]));
    const clipVolume = page.locator('#footage').getByRole('spinbutton', { name: 'Volume, as a number' });
    for (const target of [
      button(page, 'Play'),
      button(page, 'Mute'),
      button(page, 'Save video'),
      button(page, 'Remove music'),
      clipVolume,
      musicBox(page, 'Start'),
      musicBox(page, 'Volume'),
    ]) {
      // prettier-ignore
      await target.scrollIntoViewIfNeeded();
      const { x, height, width: wide } = (await target.boundingBox())!;
      // A field's own border is around the box.
      expect(height).toBeGreaterThanOrEqual(42);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x + wide).toBeLessThanOrEqual(width);
      expect(await target.evaluate((one) => one.scrollWidth <= one.clientWidth)).toBe(true);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
