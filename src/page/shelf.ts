/**
 * The pictures kept for another time, in this browser's own store. Nothing is sent anywhere, so a picture is no less
 * private for being kept. What is read back is checked as if anyone had written it, since an older page may have, and
 * one entry that is damaged must not cost the rest.
 */
import { MOTION_LIMITS } from '../core/movement';
import type { Proportions } from '../core/rebuild';

/** What is chosen for a picture, and remembered with it. */
export interface Choices {
  readonly proportions: Proportions;
  /** Whether it is shown as it is, and not in tiles, while it stands. */
  readonly sharp: boolean;
  /** How long it stands, in seconds, where it has a time of its own. */
  readonly pause?: number | undefined;
}

/** An entry, which is the persisted shape: a key given out is kept, and a new one has a default in `readKept`. */
export interface Kept extends Choices {
  /** The SHA-256 of the file, so that a picture kept twice is there once. */
  readonly id: string;
  readonly name: string;
  /** As it was handed over, so that one made of lines is as sharp as ever. */
  readonly file: Blob;
  /** A small one to know it by. One that is damaged is done without. */
  readonly thumb: Blob | undefined;
  /** When, in milliseconds, which is the order they are shown in. */
  readonly kept: number;
}

/** So that the shelf cannot grow for ever. */
export const MOST_KEPT = 24;
/** In bytes. */
export const LARGEST = 20e6;

/** Something the user is to be told, in words made for them. */
export class ShelfProblem extends Error {}

const isPicture = (value: unknown): value is Blob => value instanceof Blob && value.size > 0 && value.size <= LARGEST;

/** An entry out of whatever was in the store, or nothing where there is no picture in it. */
export function readKept(value: unknown): Kept | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { id, name, file, thumb, proportions, sharp, pause, kept } = value as Partial<Record<keyof Kept, unknown>>;
  const { min: shortest, max: longest } = MOTION_LIMITS.pause;
  if (typeof id !== 'string' || !/^[0-9a-f]{64}$/.test(id) || !isPicture(file)) return undefined;
  return {
    id,
    name: typeof name === 'string' && name ? name : 'Picture',
    file,
    thumb: isPicture(thumb) ? thumb : undefined,
    proportions: proportions === 'whole' ? 'whole' : 'crop',
    sharp: sharp === true,
    pause: Number.isFinite(pause) ? Math.min(longest, Math.max(shortest, pause as number)) : undefined,
    kept: Number.isFinite(kept) ? (kept as number) : 0,
  };
}

/** All that can be read, in the order they were kept. */
export function readShelf(values: unknown): Kept[] {
  if (!Array.isArray(values)) return [];
  return values
    .map(readKept)
    .filter((one) => one !== undefined)
    .sort((a, b) => a.kept - b.kept);
}

/** Why a picture that is not there yet cannot be kept beside so many others, or nothing where it can. */
export function refusal({ name, size }: { readonly name: string; readonly size: number }, others: number) {
  if (size > LARGEST) return `${name} is over ${LARGEST / 1e6} MB, so it was not kept.`;
  if (others >= MOST_KEPT) return `There can be ${MOST_KEPT} kept pictures at most. Remove one to keep ${name}.`;
  return undefined;
}

export async function idOf(file: Blob): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export interface Shelf {
  /** What there is, and how many more there are that cannot be read. */
  all(): Promise<{ readonly kept: Kept[]; readonly damaged: number }>;
  /** Keeps a picture. One that is there already stays where it is, with these choices. */
  keep(picture: Pick<Kept, 'name' | 'file' | 'thumb'> & Choices): Promise<Kept>;
  /** Remembers other choices for one, if it is still there. */
  choose(id: string, choices: Choices): Promise<void>;
  remove(id: string): Promise<void>;
}

const DATABASE = 'imgsvg';
const VERSION = 1;
const STORE = 'kept';

const answered = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('The store gave no reason.'));
  });

/** What went wrong, in words for the user. What the browser said goes with it, for whoever looks at the console. */
function told(error: unknown): ShelfProblem {
  if (error instanceof ShelfProblem) return error;
  const full = error instanceof DOMException && error.name === 'QuotaExceededError';
  const words = full
    ? 'This browser has no room left to keep it.'
    : 'This browser would not open its store, so pictures cannot be kept.';
  return new ShelfProblem(words, { cause: error });
}

export function createShelf(): Shelf {
  let opened: Promise<IDBDatabase> | undefined;

  const open = (): Promise<IDBDatabase> => {
    opened ??= (async () => {
      const request = indexedDB.open(DATABASE, VERSION);
      request.onupgradeneeded = () => {
        // Asked, as a later version comes through here with the store already made.
        if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: 'id' }); // prettier-ignore
      };
      const database = await answered(request);
      // Another tab has a newer page, which waits until this one lets go.
      database.onversionchange = () => {
        database.close();
        opened = undefined;
      };
      database.onclose = () => (opened = undefined);
      return database;
    })();
    // Or one refusal would be the answer for as long as the page is open.
    opened.catch(() => (opened = undefined));
    return opened;
  };

  /** Runs one transaction, and answers once what it wrote is really there. */
  const within = async <T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => Promise<T>): Promise<T> => {
    try {
      const transaction = (await open()).transaction(STORE, mode);
      const done = new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error ?? new Error('The store called it off.'));
      });
      const [found] = await Promise.all([work(transaction.objectStore(STORE)), done]);
      return found;
    } catch (error) {
      throw told(error);
    }
  };

  return {
    all: () =>
      within('readonly', async (store) => {
        const values = await answered<unknown[]>(store.getAll());
        const kept = readShelf(values);
        return { kept, damaged: values.length - kept.length };
      }),
    async keep({ name, file: given, thumb, proportions, sharp, pause }) {
      // Before it is read through, which for a great file is slow.
      const large = refusal({ name, size: given.size }, 0);
      if (large) throw new ShelfProblem(large);
      // Its bytes and not the file, which may have been changed since it was chosen, and then can be read no more.
      const bytes = await given.arrayBuffer().catch((error: unknown) => {
        throw new ShelfProblem(`${name} has changed since it was opened. Open it again to keep it.`, { cause: error });
      });
      const file = new Blob([bytes], { type: given.type });
      // Before the transaction, which ends by itself while anything else is waited for.
      const id = await idOf(file).catch((error: unknown) => {
        throw told(error);
      });
      const entry = await within('readwrite', async (store) => {
        const known = readKept(await answered<unknown>(store.get(id)));
        // Counted here and not before, as another tab may be filling it too.
        // One that cannot be read takes no place, since nobody could see it to remove it.
        const others = readShelf(await answered<unknown[]>(store.getAll())).length;
        const full = known ? undefined : refusal({ name, size: file.size }, others);
        if (full) throw new ShelfProblem(full);
        const made: Kept = known
          ? { ...known, proportions, sharp, pause }
          : { id, name, file, thumb, proportions, sharp, pause, kept: Date.now() };
        await answered(store.put(made));
        return made;
      });
      // Asks the browser not to clear it. Refused, it is kept all the same, and so nothing is said.
      void navigator.storage?.persist?.().catch(() => {});
      return entry;
    },
    choose: (id, { proportions, sharp, pause }) =>
      within('readwrite', async (store) => {
        const known = readKept(await answered<unknown>(store.get(id)));
        if (known) await answered(store.put({ ...known, proportions, sharp, pause }));
      }),
    remove: (id) =>
      within('readwrite', async (store) => {
        await answered(store.delete(id));
      }),
  };
}
