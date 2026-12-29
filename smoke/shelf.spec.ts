/** The kept pictures, worked on the built page and in the browser's own store, which each test has to itself. */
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

const picture = (name: string, colour: string) => ({
  name,
  mimeType: 'image/svg+xml',
  buffer: Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="${colour}"/></svg>`,
  ),
});
const FIRST = picture('first.svg', '#c33');
const TITLE = picture('title.svg', '#fe8');
const OTHER = picture('other.svg', '#26a');

const group = (page: Page) => page.locator('#rebuild');
const both = (page: Page) => page.locator('#rebuild, #pictures');
const button = (page: Page, name: string) => both(page).getByRole('button', { name, exact: true });
const row = (page: Page, name: string) => both(page).getByRole('radio', { name, exact: true });
const add = (page: Page) => page.getByLabel('Add pictures');
const shelf = (page: Page) => page.getByRole('group', { name: 'Kept pictures' });
const names = (page: Page) => page.locator('#kept-list .name');
const word = (page: Page) => page.locator('#kept-word');
const drawn = (page: Page) => page.evaluate(() => window.imgsvg.drawn());

async function open(page: Page, draw: Kind, first = FIRST) {
  await page.goto(`/?draw=${draw}#across=20&variance=0`);
  await page.locator('#file').setInputFiles(first);
  await expect(page.locator('#picture-name')).toHaveText(first.name);
}
async function keepTitle(page: Page) {
  await add(page).setInputFiles(TITLE);
  await button(page, 'Keep title.svg').click();
  await expect(names(page)).toHaveText(['title.svg']);
}

test('a kept picture is there after a reload, to be added or opened first', async ({ page, draw }) => {
  await open(page, draw);
  await expect(shelf(page)).toBeHidden();
  await keepTitle(page);
  await expect(button(page, 'Keep title.svg')).toHaveAttribute('aria-pressed', 'true');
  // Only the one on show has its button there.
  await expect(button(page, 'Keep first.svg')).toBeHidden();
  await row(page, '1 first.svg').check();
  await expect(button(page, 'Keep title.svg')).toBeHidden();
  await expect(button(page, 'Keep first.svg')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#this-picture-name')).toHaveText('This picture: 1 first.svg');
  await expect(word(page)).toBeHidden();

  await page.reload();
  await expect(names(page)).toHaveText(['title.svg']);
  // It is known by its picture, which the page's own rules must let it show.
  const wide = () => page.locator('#kept-list img').evaluate((image: HTMLImageElement) => image.naturalWidth);
  await expect.poll(wide).toBeGreaterThan(0);
  // There is nothing for it to be added to yet.
  await expect(button(page, 'Add title.svg')).toBeDisabled();

  await button(page, 'Open title.svg first').click();
  await expect(page.locator('#picture-name')).toHaveText('title.svg');
  await expect(page.locator('#this-picture-name')).toHaveText('This picture');
  await expect(button(page, 'Keep title.svg')).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Add title.svg').click();
  await expect(row(page, '2 title.svg')).toBeChecked();
  await drawn(page);
  expect(await page.evaluate(() => window.imgsvg.svg())).toContain('#ffee88');
});

const pause = (page: Page) => page.getByLabel('Pause, as a number');
const whose = (page: Page) => page.getByRole('combobox', { name: 'For', exact: true });
/** How long each picture in the strip says it stands. */
const stands = (page: Page) => page.locator('#pictures .picture .time').allTextContents();
/** The pause of each in the store itself. */
const stored = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<unknown[]>((resolve) => {
        const opening = indexedDB.open('imgsvg');
        opening.onsuccess = () => {
          const all = opening.result.transaction('kept').objectStore('kept').getAll();
          all.onsuccess = () => {
            opening.result.close();
            resolve((all.result as { pause?: number }[]).map((one) => one.pause ?? null));
          };
        };
      }),
  );

test('a kept picture remembers the pause it had of its own', async ({ page, draw }) => {
  await open(page, draw);
  await add(page).setInputFiles(TITLE);
  await whose(page).selectOption('2 title.svg');
  await pause(page).fill('3');
  // Before it is kept, and after.
  await button(page, 'Keep title.svg').click();
  // Asked before the page has made its store, the browser would make an empty one.
  await expect(names(page)).toHaveText(['title.svg']);
  await expect.poll(() => stored(page)).toEqual([3]);
  await page.reload();
  await expect(names(page)).toHaveText(['title.svg']);
  await page.locator('#file').setInputFiles(FIRST);
  await expect(button(page, 'Add title.svg')).toBeEnabled();
  await button(page, 'Add title.svg').click();
  await expect.poll(() => stands(page)).toEqual(['1.2 s', '3 s']);
  // Told of all, the panel says what they have in common, and not what this one has.
  await expect(whose(page)).toHaveValue('all');
  await expect(pause(page)).toHaveValue('1.2');
  await whose(page).selectOption('2 title.svg');
  await expect(pause(page)).toHaveValue('3');
  await pause(page).fill('4');
  await expect.poll(() => stored(page)).toEqual([4]);
  // One that Escape puts back is as it was there too.
  const edge = (await page.locator('[data-edge^="pause-"]').nth(1).boundingBox())!;
  await page.mouse.move(edge.x + 6, edge.y + 24);
  await page.mouse.down();
  await page.mouse.move(edge.x - 54, edge.y + 24, { steps: 6 });
  await expect.poll(() => stored(page)).not.toEqual([4]);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect.poll(() => stored(page)).toEqual([4]);
  // What else is chosen leaves it be.
  await page.getByRole('radiogroup', { name: 'Sharp' }).getByRole('radio', { name: 'On' }).check();
  await page.waitForTimeout(200);
  expect(await stored(page)).toEqual([4]);

  // Opened first, by itself, it has it too, and is still the one that is changed.
  await page.reload();
  await button(page, 'Open title.svg first').click();
  await expect(pause(page)).toHaveValue('4');
  await pause(page).fill('2.5');
  await expect.poll(() => stored(page)).toEqual([2.5]);
  await add(page).setInputFiles(OTHER);
  await expect.poll(() => stands(page)).toEqual(['2.5 s', '1.2 s']);
  // All of them given one, it has none of its own.
  await whose(page).selectOption('All pictures');
  await pause(page).fill('2');
  await expect.poll(() => stored(page)).toEqual([null]);
  await expect.poll(() => stands(page)).toEqual(['2 s', '2 s']);
});

test('the pictures of a video are changed round one that is kept', async ({ page, draw }) => {
  await open(page, draw);
  await keepTitle(page);
  await add(page).setInputFiles(OTHER);
  await expect(row(page, '3 other.svg')).toBeChecked();
  // Opened first, it leaves the rest as they are.
  await button(page, 'Open title.svg first').click();
  for (const name of ['1 title.svg', '2 title.svg', '3 other.svg']) await expect(row(page, name)).toBeVisible();
  await expect(page.locator('#pictures .picture')).toHaveCount(3);
});

test('the same file is kept once, and the shelf and the video are apart', async ({ page, draw }) => {
  await open(page, draw);
  await keepTitle(page);
  // Under another name, it is still the same picture.
  await add(page).setInputFiles({ ...TITLE, name: 'copy.svg' });
  await expect(button(page, 'Keep copy.svg')).toHaveAttribute('aria-pressed', 'true');
  await expect(names(page)).toHaveText(['title.svg']);

  await row(page, '2 title.svg').check();
  await button(page, 'Remove title.svg').click();
  await expect(names(page)).toHaveText(['title.svg']);
  await button(page, 'Remove title.svg from kept pictures').click();
  await expect(shelf(page)).toBeHidden();
  await expect(row(page, '2 copy.svg')).toBeVisible();
  await expect(button(page, 'Keep copy.svg')).toHaveAttribute('aria-pressed', 'false');
  // The keyboard is not left nowhere.
  await expect(word(page)).toHaveText('No pictures are kept now.');
  await expect(word(page)).toBeFocused();

  // The first can be kept as well, and pressed again is not.
  await row(page, '1 first.svg').check();
  await button(page, 'Keep first.svg').click();
  await expect(names(page)).toHaveText(['first.svg']);
  await expect(word(page)).toBeHidden();
  await button(page, 'Keep first.svg').click();
  await expect(shelf(page)).toBeHidden();
  await page.reload();
  await drawn(page);
  await expect(shelf(page)).toBeHidden();
});

test('it is worked by the keyboard', async ({ page, draw }) => {
  await open(page, draw);
  await button(page, 'Keep first.svg').focus();
  await page.keyboard.press('Space');
  await expect(names(page)).toHaveText(['first.svg']);
  await expect(button(page, 'Keep first.svg')).toBeFocused();
  await add(page).setInputFiles(TITLE);
  await button(page, 'Keep title.svg').press('Enter');
  await expect(names(page)).toHaveText(['first.svg', 'title.svg']);
  await button(page, 'Remove first.svg from kept pictures').press('Enter');
  await expect(names(page)).toHaveText(['title.svg']);
  await expect(button(page, 'Remove title.svg from kept pictures')).toBeFocused();
  // With the list filled by it, Add can be pressed no more, and the keyboard goes on beside it.
  for (const at of [3, 4, 5, 6]) {
    await button(page, 'Add title.svg').press('Enter');
    await expect(row(page, `${at} title.svg`)).toBeChecked();
  }
  await expect(button(page, 'Add title.svg')).toBeDisabled();
  await expect(button(page, 'Open title.svg first')).toBeFocused();
});

test('what cannot be kept is said, and the rest goes on', async ({ page, draw }) => {
  await open(page, draw);
  const large = Buffer.concat([TITLE.buffer, Buffer.alloc(20e6, ' ')]);
  await add(page).setInputFiles({ ...TITLE, name: 'large.svg', buffer: large });
  await button(page, 'Keep large.svg').click();
  await expect(word(page)).toHaveText('large.svg is over 20 MB, so it was not kept.');
  await expect(button(page, 'Keep large.svg')).toHaveAttribute('aria-pressed', 'false');
  await row(page, '1 first.svg').check();
  await button(page, 'Keep first.svg').click();
  await expect(names(page)).toHaveText(['first.svg']);
  await expect(word(page)).toBeHidden();
});

test('a store that is refused is said, and the rest goes on', async ({ page, draw }) => {
  await page.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException('Not here.', 'SecurityError');
    };
  });
  await open(page, draw);
  await button(page, 'Keep first.svg').click();
  await expect(word(page)).toHaveText('This browser would not open its store, so pictures cannot be kept.');
  await expect(shelf(page)).toBeHidden();
  await add(page).setInputFiles(TITLE);
  await expect(row(page, '2 title.svg')).toBeChecked();
});

test('a store that is full is said', async ({ page, draw }) => {
  await page.addInitScript(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('Full.', 'QuotaExceededError');
    };
  });
  await open(page, draw);
  await button(page, 'Keep first.svg').click();
  await expect(word(page)).toHaveText('This browser has no room left to keep it.');
});

test('one that is damaged is said, and costs the others nothing', async ({ page, draw }) => {
  await open(page, draw);
  await keepTitle(page);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const request = indexedDB.open('imgsvg');
        request.onsuccess = () => {
          const change = request.result.transaction('kept', 'readwrite');
          change.objectStore('kept').put({ id: 'nonsense', file: 7 });
          change.oncomplete = () => {
            request.result.close();
            resolve();
          };
        };
      }),
  );
  await page.reload();
  await expect(names(page)).toHaveText(['title.svg']);
  await expect(word(page)).toHaveText('One kept picture is damaged and cannot be shown.');
});

test('what another tab keeps is there on coming back to this one', async ({ page, draw, context }) => {
  await open(page, draw);
  const other = await context.newPage();
  await open(other, draw);
  await keepTitle(other);
  await other.close();
  await expect(shelf(page)).toBeHidden();
  // Headless, a tab is never hidden, so it is told that it has been come back to.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(names(page)).toHaveText(['title.svg']);
});

const proportions = (page: Page, name: string) =>
  group(page).getByRole('radiogroup', { name: 'Proportions' }).getByRole('radio', { name, exact: true });

test('a kept picture remembers whether it is cropped or whole', async ({ page, draw }) => {
  await open(page, draw);
  // Chosen before it is kept, and after.
  await add(page).setInputFiles(TITLE);
  await proportions(page, 'Whole').check();
  await button(page, 'Keep title.svg').click();
  await expect(names(page)).toHaveText(['title.svg']);
  await add(page).setInputFiles(OTHER);
  await expect(row(page, '3 other.svg')).toBeChecked();
  await expect(proportions(page, 'Crop')).toBeChecked();
  await button(page, 'Keep other.svg').click();
  await expect(names(page)).toHaveText(['title.svg', 'other.svg']);
  await proportions(page, 'Whole').check();
  // Added again with no reload, it is as it was last.
  await button(page, 'Add other.svg').click();
  await expect(row(page, '4 other.svg')).toBeChecked();
  await expect(proportions(page, 'Whole')).toBeChecked();
  await proportions(page, 'Crop').check();
  await proportions(page, 'Whole').check();
  await drawn(page);

  await open(page, draw);
  await page.reload();
  await page.locator('#file').setInputFiles(FIRST);
  for (const [at, name] of ['title.svg', 'other.svg'].entries()) {
    await button(page, `Add ${name}`).click();
    await expect(row(page, `${at + 2} ${name}`)).toBeChecked();
    await expect(proportions(page, 'Whole')).toBeChecked();
  }
  await proportions(page, 'Crop').check();
  // One that is not kept changes nothing on the shelf.
  await add(page).setInputFiles(picture('new.svg', '#aaa'));
  await expect(row(page, '4 new.svg')).toBeChecked();
  await proportions(page, 'Whole').check();
  await page.reload();
  await page.locator('#file').setInputFiles(FIRST);
  await button(page, 'Add other.svg').click();
  await expect(row(page, '2 other.svg')).toBeChecked();
  await expect(proportions(page, 'Crop')).toBeChecked();
  await expect(names(page)).toHaveText(['title.svg', 'other.svg']);
});

for (const width of [375, 320]) {
  test(`the shelf fits a phone ${width} wide`, async ({ page, draw }) => {
    await page.setViewportSize({ width, height: 700 });
    await open(page, draw);
    await page.getByRole('button', { name: 'Video', exact: true }).click();
    const name = `${'a very long name '.repeat(5)}.svg`;
    await add(page).setInputFiles({ ...TITLE, name });
    await button(page, `Keep ${name}`).click();
    await expect(shelf(page)).toBeVisible();
    await expect(proportions(page, 'Whole')).toBeVisible();
    for (const control of await group(page)
      .locator('#kept button, #keepers button:visible, #this-picture .choice')
      .all()) {
      const box = (await control.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

test('a kept picture remembers whether it is sharp, wherever it is used', async ({ page, draw }) => {
  const sharp = (name: string) =>
    group(page).getByRole('radiogroup', { name: 'Sharp' }).getByRole('radio', { name, exact: true });
  await open(page, draw);
  await add(page).setInputFiles(TITLE);
  await proportions(page, 'Whole').check();
  await sharp('On').check();
  await button(page, 'Keep title.svg').click();
  await expect(names(page)).toHaveText(['title.svg']);
  // The first, once it is kept already.
  await row(page, '1 first.svg').check();
  await button(page, 'Keep first.svg').click();
  await expect(names(page)).toHaveText(['title.svg', 'first.svg']);
  await sharp('On').check();
  await drawn(page);

  await page.reload();
  await page.locator('#file').setInputFiles(OTHER);
  await expect(sharp('Off')).toBeChecked();
  await button(page, 'Add title.svg').click();
  await expect(row(page, '2 title.svg')).toBeChecked();
  await expect(sharp('On')).toBeChecked();
  await expect(proportions(page, 'Whole')).toBeChecked();
  await button(page, 'Open first.svg first').click();
  await expect(row(page, '1 first.svg')).toBeVisible();
  await row(page, '1 first.svg').check();
  await expect(sharp('On')).toBeChecked();
  // As the first, it has no proportions, and those it had are left as they were.
  await button(page, 'Open title.svg first').click();
  await expect(row(page, '1 title.svg')).toBeVisible();
  await row(page, '1 title.svg').check();
  await expect(sharp('On')).toBeChecked();
  await sharp('Off').check();
  await drawn(page);
  await button(page, 'Add title.svg').click();
  await expect(row(page, '3 title.svg')).toBeChecked();
  await expect(sharp('Off')).toBeChecked();
  await expect(proportions(page, 'Whole')).toBeChecked();
  // Another first begins with it off.
  await page.locator('#file').setInputFiles(OTHER);
  await row(page, '1 other.svg').check();
  await expect(sharp('Off')).toBeChecked();
});
