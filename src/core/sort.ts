/**
 * Sorts by a number that each thing has, those with the same number staying in the order they came. It gives exactly
 * what the built-in sort gives, which calls back for every pair it compares and is most of the time a mosaic takes.
 */

/** A pile larger than this is left to the built-in sort, or a picture of nearly one brightness would take for ever. */
const SMALL = 24;

export function sortedBy<T>(things: readonly T[], numberOf: (thing: T) => number): T[] {
  return Array.from(sorting(things.length)(Float64Array.from(things, numberOf)), (i) => things[i]!);
}

/**
 * The same for so many numbers at a time, as which of them comes first, second and so on. It has nothing to make anew
 * each time, for one that is to be sorted at every frame. What it gives is good until it is next asked.
 */
export function sorting(count: number): (keys: Float64Array) => Uint32Array {
  const piles = new Uint32Array(count);
  const ends = new Uint32Array(count + 1);
  const next = new Uint32Array(count + 1);
  const order = new Uint32Array(count);
  return (keys) => {
    let [least, most] = [Infinity, -Infinity];
    for (let i = 0; i < count; i++) {
      const key = keys[i]!;
      if (key < least) least = key;
      if (key > most) most = key;
    }
    if (!(most > least)) {
      for (let i = 0; i < count; i++) order[i] = i;
      return order;
    }

    // Dealt into as many piles as there are things, in order, so that most piles hold one or two.
    const range = most - least;
    ends.fill(0);
    for (let i = 0; i < count; i++) {
      const pile = Math.min(count - 1, Math.floor(((keys[i]! - least) / range) * count));
      piles[i] = pile;
      ends[pile + 1]!++;
    }
    for (let pile = 0; pile < count; pile++) ends[pile + 1]! += ends[pile]!;
    next.set(ends);
    for (let i = 0; i < count; i++) order[next[piles[i]!]!++] = i;

    for (let pile = 0; pile < count; pile++) {
      const from = ends[pile]!;
      const to = ends[pile + 1]!;
      if (to - from > SMALL) {
        order.subarray(from, to).sort((a, b) => keys[a]! - keys[b]! || a - b);
        continue;
      }
      for (let i = from + 1; i < to; i++) {
        const moving = order[i]!;
        let at = i;
        for (; at > from && keys[order[at - 1]!]! > keys[moving]!; at--) order[at] = order[at - 1]!;
        order[at] = moving;
      }
    }
    return order;
  };
}
