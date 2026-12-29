/**
 * The list of pictures in the Video group: the one that is open, and those made from its tiles, in the order they
 * are gone through. It says which is on show, and hears of new ones, of their order and of those taken away.
 */
import type { Path } from '../core/movement';
import { isClip } from './clip';
import { loadPicture, UnreadablePicture } from './load';
import type { Picture } from './messages';

/** With the first. More would make a video too large to hold. */
export const MOST = 6;

/** A picture after the first. */
export interface Added {
  /** Its own for as long as the page is open. */
  readonly number: number;
  readonly name: string;
  /** How the tiles come to it. */
  path: Path;
}

export interface Pictures {
  readonly added: readonly Added[];
  /** Which is on show, the first being 0. */
  readonly shown: number;
  show(picture: number): void;
  /** There is a first picture, of this name. */
  first(name: string): void;
}

interface Row {
  readonly picture: Added;
  readonly element: HTMLElement;
  readonly radio: HTMLInputElement;
  readonly up: HTMLButtonElement;
  readonly remove: HTMLButtonElement;
}

export function createPictures(
  {
    list,
    file,
    full,
  }: {
    readonly list: HTMLElement;
    readonly file: HTMLInputElement;
    /** Says that there can be no more. */
    readonly full: HTMLElement;
  },
  {
    changed,
    chosen,
    say,
    path,
  }: {
    /** There are others than there were, or in another order. The pixels are those of the new ones. */
    readonly changed: (fresh: ReadonlyMap<number, Picture>) => void;
    /** Another is to be on show. */
    readonly chosen: () => void;
    readonly say: (words: string) => void;
    /** How the tiles are to come to a new one. */
    readonly path: () => Path;
  },
): Pictures {
  const icon = (name: string) => {
    const drawn = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    drawn.classList.add('icon');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `#icon-${name}`);
    drawn.append(use);
    return drawn;
  };
  /** A row's radio, with the number and the name of its picture. */
  const answer = () => {
    const label = document.createElement('label');
    const radio = Object.assign(document.createElement('input'), { type: 'radio', name: 'show' });
    const words = document.createElement('span');
    label.append(radio, words);
    return { label, radio, words };
  };
  const button = (drawn: string, words: string) => {
    const made = Object.assign(document.createElement('button'), { type: 'button', ariaLabel: words, title: words });
    made.append(icon(drawn));
    return made;
  };

  const opened = answer();
  const top = document.createElement('div');
  top.className = 'picture';
  top.append(opened.label);
  list.append(top);
  opened.radio.checked = true;

  const rows: Row[] = [];
  let shown = 0;
  let numbers = 0;
  let ready = false;

  const show = (picture: number) => {
    shown = Math.min(picture, rows.length);
    (shown ? rows[shown - 1]!.radio : opened.radio).checked = true;
  };
  /** What hangs on how many there are and in what order. */
  const settle = () => {
    rows.forEach(({ element, up, picture }, i) => {
      list.append(element);
      element.querySelector('span')!.textContent = `${i + 2} ${picture.name}`;
      up.disabled = i === 0;
    });
    list.hidden = !rows.length;
    const over = rows.length >= MOST - 1;
    full.hidden = !over;
    file.disabled = !ready || over;
  };

  const add = (name: string): Added => {
    const picture: Added = { number: ++numbers, name, path: rows.at(-1)?.picture.path ?? path() };
    const { label, radio } = answer();
    const element = document.createElement('div');
    element.className = 'picture';
    const [up, remove] = [button('up', `Move ${name} up`), button('remove', `Remove ${name}`)];
    element.append(label, up, remove);
    const row: Row = { picture, element, radio, up, remove };
    rows.push(row);
    radio.addEventListener('input', () => {
      shown = rows.indexOf(row) + 1;
      chosen();
    });
    up.addEventListener('click', () => {
      const at = rows.indexOf(row);
      const seen = rows[shown - 1];
      rows.splice(at, 1);
      rows.splice(at - 1, 0, row);
      settle();
      show(seen ? rows.indexOf(seen) + 1 : 0);
      // Moved, it lost the keyboard, which goes on with it as far as it goes.
      (up.disabled ? radio : up).focus();
      changed(new Map());
    });
    remove.addEventListener('click', () => {
      const at = rows.indexOf(row);
      const seen = rows[shown - 1];
      rows.splice(at, 1);
      element.remove();
      settle();
      // The one that takes its place, or the one before.
      show(!seen ? 0 : seen === row ? Math.min(at + 1, rows.length) : rows.indexOf(seen) + 1);
      (rows[Math.min(at, rows.length - 1)]?.remove ?? file).focus();
      say('');
      changed(new Map());
    });
    return picture;
  };
  opened.radio.addEventListener('input', () => {
    shown = 0;
    chosen();
  });

  const readAll = async (files: readonly File[]) => {
    const [read, wrong] = [[] as { name: string; pixels: Picture }[], [] as string[]];
    let left = 0;
    say(files.length > 1 ? `Reading ${files.length} pictures…` : `Reading ${files[0]!.name}…`);
    for (const one of files) {
      if (rows.length + read.length >= MOST - 1) {
        left++;
        continue;
      }
      if (isClip(one)) {
        wrong.push(`${one.name} is a video, which cannot go among pictures. Open it by itself.`);
        continue;
      }
      try {
        read.push({ name: one.name, pixels: (await loadPicture(one)).pixels });
      } catch (error) {
        const known = error instanceof UnreadablePicture;
        wrong.push(known ? error.message : `Something went wrong reading ${one.name}.`);
        if (!known) console.error(error);
      }
    }
    if (left) wrong.push(`${left} more would be past the ${MOST} there can be, so ${left > 1 ? 'they were' : 'it was'} left out.`); // prettier-ignore
    // Before the rest hears of them, which may have something more pressing to say.
    say(wrong.join(' '));
    if (!read.length) return;
    // All at once, with their pixels: the list can be changed while they are read, and must never hold one without.
    const first = rows.length + 1;
    const fresh = new Map(read.map(({ name, pixels }) => [add(name).number, pixels]));
    settle();
    show(first);
    changed(fresh);
  };

  /** One lot after another, or two at once could be more than there can be. */
  let reading = Promise.resolve();
  file.addEventListener('change', () => {
    const files = [...(file.files ?? [])];
    // So that choosing the same file again, once it has been edited, is still a change.
    file.value = '';
    if (files.length) reading = reading.then(() => readAll(files));
  });
  settle();

  return {
    get added() {
      return rows.map(({ picture }) => picture);
    },
    get shown() {
      return shown;
    },
    show,
    first(name) {
      opened.words.textContent = `1 ${name}`;
      ready = true;
      settle();
    },
  };
}
