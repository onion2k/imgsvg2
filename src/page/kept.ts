/**
 * The shelf in the Video group: the pictures that were kept, each to be added to the video or opened first with no file
 * to be found, and the button beside every picture that keeps it. The shelf and the video are apart, so what is taken
 * off the one stays in the other.
 */
import { iconButton } from './buttons';
import { thumbOf } from './load';
import { idOf, LARGEST, ShelfProblem, type Choices, type Kept, type Shelf } from './shelf';

export interface KeptPictures {
  /** A button that keeps this picture, with what is chosen for it by then, or no longer does, and says which. */
  keeper(file: File, choices: () => Choices): HTMLButtonElement;
  /**
   * Something else is chosen for this picture now, which is remembered if it is kept. What is left out is as it was, but a
   * pause that is there and undefined is one that is taken away.
   */
  chosen(file: File, choices: Partial<Choices>): void;
  /** Whether there is room in the video for another. */
  room(is: boolean): void;
  /** Shows what there is in the store, which may have come to differ in another tab. */
  read(): void;
}

interface Row {
  /** As it is in the store. */
  one: Kept;
  readonly element: HTMLElement;
  readonly add: HTMLButtonElement;
  readonly first: HTMLButtonElement;
  readonly remove: HTMLButtonElement;
  /** Where its small picture is, to be let go of. */
  readonly address: string | undefined;
}

export function createKept(
  { place, list, word }: { readonly place: HTMLElement; readonly list: HTMLElement; readonly word: HTMLElement },
  {
    shelf,
    add,
    first,
  }: {
    readonly shelf: Shelf;
    /** One is to go last in the video, with what was last chosen for it. */
    readonly add: (file: File, choices: Choices) => void;
    /** One is to be the first picture, with the same. */
    readonly first: (file: File, choices: Choices) => void;
  },
): KeptPictures {
  const rows = new Map<string, Row>();
  /** Each by the id of its picture, once that is known. Those of pictures that are gone are let go of in `mark`. */
  const keepers = new Map<HTMLButtonElement, string | undefined>();
  /** The same of each file, for whoever can wait for it. */
  const ids = new WeakMap<File, Promise<string | undefined>>();
  let roomy = false;

  const say = (words: string) => {
    word.textContent = words;
    word.hidden = !words;
  };
  const fail = (error: unknown) => {
    const known = error instanceof ShelfProblem;
    say(known ? error.message : 'Something went wrong with the kept pictures.');
    if (!known) console.error(error);
  };
  /** One thing after another, or a picture kept and let go of at once could end up either way. */
  let working = Promise.resolve();
  const next = (task: () => Promise<void>) => {
    working = working.then(task).catch(fail);
  };

  const mark = () => {
    for (const [button, id] of keepers) {
      if (button.isConnected) button.ariaPressed = String(id !== undefined && rows.has(id));
      else keepers.delete(button);
    }
  };

  const rowOf = (one: Kept): Row => {
    const { id, name, file, thumb } = one;
    const element = document.createElement('div');
    element.className = 'kept';
    const image = document.createElement('img');
    // It is named beside it.
    image.alt = '';
    const address = thumb && URL.createObjectURL(thumb);
    if (address) image.src = address;
    const words = Object.assign(document.createElement('span'), { className: 'name', textContent: name, title: name });
    const handed = () => new File([file], name, { type: file.type });
    const row: Row = {
      one,
      element,
      add: iconButton('plus', `Add ${name}`),
      first: iconButton('open', `Open ${name} first`),
      remove: iconButton('remove', `Remove ${name} from kept pictures`),
      address,
    };
    row.add.disabled = !roomy;
    row.add.addEventListener('click', () => add(handed(), row.one));
    row.first.addEventListener('click', () => first(handed(), row.one));
    row.remove.addEventListener('click', () => {
      next(async () => {
        const at = [...rows.keys()].indexOf(id);
        const held = element.contains(document.activeElement);
        await shelf.remove(id);
        say('');
        await show();
        if (!rows.size) say('No pictures are kept now.');
        // It took the keyboard with it, which goes to the one in its place, or the one before.
        if (held) ([...rows.values()][Math.min(at, rows.size - 1)]?.remove ?? word).focus();
      });
    });
    element.append(image, words, row.add, row.first, row.remove);
    return row;
  };

  /** Brings the rows to what is in the store. Those that stay are left alone, or they would lose the keyboard. */
  const show = async () => {
    const { kept, damaged } = await shelf.all();
    const there = new Set(kept.map(({ id }) => id));
    for (const [id, { element, address }] of rows) {
      if (there.has(id)) continue;
      element.remove();
      if (address) URL.revokeObjectURL(address);
      rows.delete(id);
    }
    for (const one of kept) {
      const known = rows.get(one.id);
      if (known) {
        known.one = one;
        continue;
      }
      const row = rowOf(one);
      rows.set(one.id, row);
      list.append(row.element);
    }
    place.hidden = !rows.size;
    mark();
    if (damaged) say(damaged > 1 ? `${damaged} kept pictures are damaged and cannot be shown.` : 'One kept picture is damaged and cannot be shown.'); // prettier-ignore
  };

  return {
    keeper(file, choices) {
      const button = iconButton('keep', `Keep ${file.name}`);
      button.ariaPressed = 'false';
      keepers.set(button, undefined);
      // One that is too large was never kept, and would only be slow to read through.
      if (file.size <= LARGEST) {
        // Where it cannot be read, that is said when it is pressed, if it ever is.
        const id = idOf(file).catch(() => undefined);
        ids.set(file, id);
        void id.then((known) => {
          if (known === undefined) return;
          keepers.set(button, known);
          mark();
        });
      }
      button.addEventListener('click', () => {
        next(async () => {
          say('');
          const id = keepers.get(button);
          if (id !== undefined && rows.has(id)) await shelf.remove(id);
          else {
            const thumb = file.size <= LARGEST ? await thumbOf(file) : undefined;
            const { proportions, sharp, pause } = choices();
            const made = await shelf.keep({ name: file.name, file, thumb, proportions, sharp, pause });
            keepers.set(button, made.id);
          }
          await show();
        });
      });
      return button;
    },
    chosen(file, choices) {
      next(async () => {
        const id = await ids.get(file);
        const row = id === undefined ? undefined : rows.get(id);
        if (!row) return;
        const { proportions, sharp, pause } = row.one;
        await shelf.choose(row.one.id, { proportions, sharp, pause, ...choices });
        await show();
      });
    },
    room(is) {
      roomy = is;
      for (const row of rows.values()) {
        const held = !is && row.add === document.activeElement;
        row.add.disabled = !is;
        // A button that cannot be pressed cannot hold the keyboard either.
        if (held) row.first.focus();
      }
    },
    read: () => next(show),
  };
}
