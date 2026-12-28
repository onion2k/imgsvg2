/**
 * Sorts by a number that each thing has, those with the same number staying in the order they came. It gives exactly
 * what the built-in sort gives, which calls back for every pair it compares and is most of the time a mosaic takes.
 */

/** A pile larger than this is left to the built-in sort, or a picture of nearly one brightness would take for ever. */
const SMALL = 24;

export function sortedBy<T>(things: readonly T[], numberOf: (thing: T) => number): T[] {
  const count = things.length;
  const keys = Float64Array.from(things, numberOf);
  let [least, most] = [Infinity, -Infinity];
  for (const key of keys) {
    if (key < least) least = key;
    if (key > most) most = key;
  }
  if (!(most > least)) return [...things];

  // Dealt into as many piles as there are things, in order, so that most piles hold one or two.
  const pileOf = (i: number) => Math.min(count - 1, Math.floor(((keys[i]! - least) / (most - least)) * count));
  const ends = new Uint32Array(count + 1);
  for (let i = 0; i < count; i++) ends[pileOf(i) + 1]!++;
  for (let pile = 0; pile < count; pile++) ends[pile + 1]! += ends[pile]!;
  const next = ends.slice();
  const order = new Uint32Array(count);
  for (let i = 0; i < count; i++) order[next[pileOf(i)]!++] = i;

  for (let pile = 0; pile < count; pile++) {
    const [from, to] = [ends[pile]!, ends[pile + 1]!];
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
  return Array.from(order, (i) => things[i]!);
}
