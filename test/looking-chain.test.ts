/** Several pictures moving under the tiles of the first: by themselves, on the way from one to another, and turning over. */
import { describe, expect, it } from 'vitest';
import { sampler, smoothSampler, type Fine, type Pixels } from '../src/core/image';
import { WHOLE, type Window } from '../src/core/looking';
import { layMosaic, reachOf, type DrawnTile } from '../src/core/mosaic';
import { MOVEMENTS, orderOf, stays, usual, type MovementId, type Path } from '../src/core/movement';
import { croppedLike, laySecond, middleLike } from '../src/core/rebuild';
import { settle, type Settings } from '../src/core/settings';
import { stampMarkup, type Stamp } from '../src/core/stamp';
import { chainOf, finishLink, linkOf, type Frame, type Seen } from '../src/draw/chain';
import { bright, partClear, ring } from './pictures';

const image = bright();
const PICTURES = [image, ring(), partClear(ring(90, 60), 0.4)];
const ALL = Object.keys(MOVEMENTS) as MovementId[];

function chained(some: Partial<Settings>, many = 3) {
  const settings = settle({ shape: 'square', across: 16, ...some });
  const from = layMosaic(image, settings);
  const links = PICTURES.slice(1, many).map((picture) => {
    const fitted = croppedLike(picture, image);
    const link = linkOf(from, { image: fitted, sample: sampler(fitted) }, settings);
    finishLink(link, Infinity);
    return link;
  });
  const chain = chainOf(from, links, settings);
  const fine = (picture: Pixels): Fine => ({ sample: smoothSampler(picture), width: picture.width, height: picture.height }); // prettier-ignore
  const looks = chain.looking((i) => (i ? middleLike(fine(PICTURES[i]!), image) : fine(image)));
  return { chain, looks, from };
}
const seenAt = (moment: number, many: number, windows: readonly Window[]): Seen[] => {
  const [from, to] = [Math.floor(moment), Math.ceil(moment) % many];
  return [...new Set([from, to])].map((picture) => ({ picture, window: windows[picture]! }));
};
const plain = (tiles: readonly DrawnTile[], stamps?: readonly Stamp[]) =>
  tiles
    .filter(({ scale, a }) => scale > 0 && a > 0)
    .map(({ x, y, turn = 0, scale, stamp, r, g, b, a, tip }) => ({ x, y, turn, scale, stamp: stamps ? stampMarkup(stamps[stamp]!, '') : stamp, r, g, b, a, tip })); // prettier-ignore
const CLOSE: Window[] = [{ x: 0.3, y: 0.2, nearer: 3 }, { x: 0.8, y: 0.5, nearer: 2 }, { x: 1, y: 1, nearer: 4 }]; // prettier-ignore

describe.each(ALL)('%s', (movement) => {
  const paths = [usual(movement), { ...usual(movement), spread: 80 }];

  it('is as it would be were nothing to move, where all of each is seen', () => {
    for (const some of [{}, { scaling: 'strong' }, { shape: 'hilbert', scaling: 'soft' }, { shape: 'spiral' }] as const)
      for (const recolour of [1, 0.4]) {
        const { chain, looks } = chained(some);
        for (const moment of [0, 0.3, 1, 1.6, 2, 2.5]) {
          const wanted = plain(chain.at(moment, paths, recolour), chain.scene.stamps);
          const now = plain(
            looks.at(moment, seenAt(moment, 3, [WHOLE, WHOLE, WHOLE]), paths, recolour),
            looks.scene.stamps,
          );
          expect(now, `${JSON.stringify(some)} ${recolour} ${moment}`).toEqual(wanted);
        }
        const build = usual(movement);
        // Where light makes them larger or thicker they start from further out.
        for (const moment of 'scaling' in some ? [] : [2.4, 3.6]) {
          const wanted = plain(chain.at(moment, paths, recolour, build), chain.scene.stamps);
          const picture = moment < 3 ? 2 : 0;
          expect(
            plain(looks.at(moment, [{ picture, window: WHOLE }], paths, recolour, build), looks.scene.stamps),
          ).toEqual(wanted);
        }
      }
  });

  it('sets off and lands with no jump, each picture where it is seen', () => {
    const { looks } = chained({ scaling: 'soft', variance: 0 });
    const look = (moment: number) =>
      plain(looks.at(moment, seenAt(moment, 3, CLOSE), paths, 1))
        .map(({ x, y, r, g, b, a, scale }) => [Math.round(x), Math.round(y), r, g, b, a, scale] as const)
        .filter(([, , , , , , scale]) => scale > 0.01)
        .sort((one, other) => one[0] - other[0] || one[1] - other[1]);
    for (const picture of [0, 1, 2]) {
      const stands = look(picture);
      const after = look(picture + 1e-6);
      const before = look(picture ? picture - 1e-6 : 3 - 1e-6);
      expect(stands.length).toBeGreaterThan(30);
      for (const now of [after, before]) {
        expect(now.length).toBe(stands.length);
        now.forEach((tile, i) =>
          tile.forEach((value, k) => expect(Math.abs(value - stands[i]![k]!)).toBeLessThan(1.01)),
        );
      }
    }
  });

  it('follows the picture as it goes by, for tiles that are on their way as for those that stand', () => {
    const { looks } = chained({ variance: 0 });
    const colours = (window: Window) =>
      plain(looks.at(0.5, [{ picture: 0, window }, { picture: 1, window }], paths, 1)).map(({ r, g, b }) => r + g + b); // prettier-ignore
    const [one, other] = [colours(CLOSE[0]!), colours({ x: 0.9, y: 0.9, nearer: 3 })];
    const changed = one.filter((sum, i) => Math.abs(sum - other[i]!) > 20).length;
    expect(changed).toBeGreaterThan(one.length / 3);
  });

  it('has every tile as it would be had it set off as the picture is now', () => {
    const build = usual(movement);
    const other: Window[] = [{ x: 0.9, y: 0.9, nearer: 2 }, { x: 0.1, y: 0.4, nearer: 5 }, { x: 0, y: 0, nearer: 2 }]; // prettier-ignore
    for (const some of [{ scaling: 'soft' }, { shape: 'hilbert', scaling: 'soft' }] as const) {
      const [kept, fresh] = [chained(some).looks, () => chained(some).looks];
      // From picture to picture, one of which is part clear, and to nothing and from it.
      for (const [moment, later] of [
        [0.3, 0.5],
        [1.3, 1.5],
        [2.3, 2.5],
        [3.3, 3.5],
      ] as const) {
        // prettier-ignore
        const seen = (when: number, windows: Window[]) =>
          seenAt(when, 4, [...windows, WHOLE]).filter(({ picture }) => picture < 3);
        kept.at(moment, seen(moment, CLOSE), paths, 1, build);
        const now = plain(kept.at(later, seen(later, other), paths, 1, build));
        expect(now, `${JSON.stringify(some)} ${later}`).toEqual(
          plain(fresh().at(later, seen(later, other), paths, 1, build)),
        );
      }
    }
  });

  it('is built from out of sight, however large light makes a tile on its way', () => {
    const { looks, from } = chained({ scaling: 'strong', shape: 'circle' }, 1);
    const build = { ...usual(movement), spread: 100, curve: 0 };
    const at = (moment: number, nearer: number) =>
      looks.at(moment, [{ picture: 0, window: { x: 1, y: 0.5, nearer } }], [], 1, build).map((tile) => ({ ...tile }));
    at(1.0001, 1);
    for (const tile of at(1.0001, 8)) {
      const reach = reachOf(from.stamps[tile.stamp]!) * tile.scale;
      const out = tile.x + reach < 0 || tile.x - reach > from.width || tile.y + reach < 0 || tile.y - reach > from.height; // prettier-ignore
      const narrow = tile.tip ? 1 - Math.hypot(tile.tip.x, tile.tip.y) ** 2 < 0.02 : false;
      expect(out || narrow || tile.scale < 0.02 || tile.a < 0.02).toBe(true);
    }
  });
});

describe('turning over to another framing', () => {
  const far: Window = { x: 0.9, y: 0.9, nearer: 5 };
  const turned = (part: number, looks: ReturnType<typeof chained>['looks'], picture = 0) =>
    looks.at(picture, [{ picture, window: CLOSE[0]!, next: { window: far, part, turn: 0 } }], [], 1).map((tile) => ({ ...tile })); // prettier-ignore

  it.each([0, 1, 2])('shows nothing of the new one before a tile is edge on: %i', (picture) => {
    const { looks } = chained({ variance: 0 });
    const by = (window: Window) =>
      new Map(looks.at(picture, [{ picture, window }], [], 1).map(({ x, y, r, g, b }) => [`${x} ${y}`, `${r} ${g} ${b}`])); // prettier-ignore
    const [old, fresh] = [by(CLOSE[0]!), by(far)];
    const narrow = new Map<string, number>();
    const showing = new Map<string, 'old' | 'fresh'>();
    for (let part = 0; part <= 1; part += 0.005)
      for (const { x, y, r, g, b, tip } of turned(part, looks, picture)) {
        const [key, colour] = [`${x} ${y}`, `${r} ${g} ${b}`];
        if (old.get(key) === fresh.get(key)) continue;
        const now = colour === old.get(key) ? 'old' : 'fresh';
        if (now === 'fresh') expect(colour).toBe(fresh.get(key));
        const wide = tip ? 1 - tip.x ** 2 - tip.y ** 2 : 1;
        // Once it is over it stays so, and it goes over where there is next to nothing of it to be seen.
        if (showing.get(key) !== now && showing.has(key)) {
          expect(now).toBe('fresh');
          expect(Math.min(wide, narrow.get(key)!)).toBeLessThan(0.15);
        }
        showing.set(key, now);
        narrow.set(key, wide);
      }
    expect(new Set(showing.values())).toEqual(new Set(['fresh']));
    expect(plain(turned(0, looks, picture)).length).toBeGreaterThan(30);
  });

  const by = (path: Path, looks: ReturnType<typeof chained>['looks'], part: number) =>
    looks.at(1, [{ picture: 1, window: CLOSE[0]!, next: { window: far, part, turn: 0, path } }], [], 1).map((tile) => ({ ...tile })); // prettier-ignore

  it('goes the way the tiles come, where a flip can go that way', () => {
    const { looks } = chained({ variance: 0 });
    const lean = (way: 'left' | 'right' | 'out-clockwise') => {
      const tiles = by({ ...usual('sweep'), way }, looks, 0.3).filter(({ tip }) => tip);
      return tiles.reduce((sum, { x }) => sum + x, 0) / tiles.length;
    };
    expect(lean('left')).toBeLessThan(lean('right'));
    expect(lean('out-clockwise')).toBe(lean('left'));
  });

  it.each(ALL.filter(stays))(
    'changes where they are, as the picture is come to, if they stay for that: %s',
    (movement) => {
      const { looks } = chained({ scaling: 'soft', variance: 0 });
      const standing = (window: Window) => looks.at(1, [{ picture: 1, window }], [], 1).map((tile) => ({ ...tile }));
      const [old, fresh] = [standing(CLOSE[0]!), standing(far)];
      const path = usual(movement);
      const near = (tiles: readonly DrawnTile[], to: readonly DrawnTile[]) => {
        const seen = new Map(plain(to).map((tile) => [`${tile.x} ${tile.y}`, tile]));
        for (const { x, y, r, scale } of tiles) {
          const is = seen.get(`${x} ${y}`);
          if (is) expect(Math.abs(is.r - r) + Math.abs(is.scale - scale)).toBeLessThan(1.01);
        }
      };
      near(by(path, looks, 1e-6), old);
      near(by(path, looks, 1 - 1e-6), fresh);
      for (const part of [0.2, 0.5, 0.8]) expect(by(path, looks, part).some(({ tip }) => tip)).toBe(false);
      // None shows anything of the new one before its turn, nor of the old one after it.
      const { from } = chained({}, 1);
      const leaves = orderOf(path.way);
      if (movement !== 'light')
        for (const part of [0.2, 0.5, 0.8]) {
          const now = new Map(by(path, looks, part).map((tile) => [`${tile.x} ${tile.y}`, tile]));
          let waits = 0;
          for (const tile of old) {
            const [x, y] = [tile.x / from.width, tile.y / from.height];
            // Whatever its chance is.
            const [soonest, latest] = [leaves(x, y, 0), leaves(x, y, 1)].map((at) => (1 - path.spread / 100) * at);
            const is = now.get(`${tile.x} ${tile.y}`);
            if (part < soonest!) {
              waits++;
              expect(is).toMatchObject({ r: tile.r, g: tile.g, b: tile.b, scale: tile.scale });
            } else if (part > latest! + path.spread / 100) {
              const end = fresh.find(({ x: a, y: b }) => a === tile.x && b === tile.y)!;
              expect(is).toMatchObject({ r: end.r, g: end.g, b: end.b, scale: end.scale });
            }
          }
          if (part === 0.2 && movement === 'wash') expect(waits).toBeGreaterThan(20);
        }
    },
  );

  it('lies as the picture does by the end, however that has gone by meanwhile', () => {
    const { looks } = chained({ variance: 0, flow: 'contours' });
    const paths = [usual('fade'), usual('fade')];
    const other: Window[] = [{ x: 0.7, y: 0.6, nearer: 2 }, { x: 0.4, y: 0.4, nearer: 3 }, WHOLE]; // prettier-ignore
    looks.at(0.1, seenAt(0.1, 3, CLOSE), paths, 1);
    const last = new Map(plain(looks.at(1 - 1e-6, seenAt(0.5, 3, other), paths, 1)).map((tile) => [`${tile.x} ${tile.y}`, tile.turn])); // prettier-ignore
    let checked = 0;
    for (const { x, y, turn } of plain(looks.at(1, [{ picture: 1, window: other[1]! }], paths, 1))) {
      const is = last.get(`${x} ${y}`);
      if (is === undefined) continue;
      checked++;
      expect(Math.abs(Math.sin(((is - turn) * Math.PI) / 360))).toBeLessThan(0.001);
    }
    expect(checked).toBeGreaterThan(50);
  });

  it('is by the light of the framing that is left', () => {
    const { looks } = chained({ variance: 0 });
    const path = { ...usual('light'), spread: 20 };
    const light = ({ r, g, b }: DrawnTile) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const old = looks.at(1, [{ picture: 1, window: CLOSE[0]! }], [], 1).map((tile) => ({ ...tile }));
    const now = by(path, looks, 0.5);
    const same = old.map((tile, i) => now[i]!.r === tile.r && now[i]!.g === tile.g && now[i]!.b === tile.b);
    const [kept, gone] = [old.filter((_, i) => same[i]), old.filter((_, i) => !same[i])];
    expect(Math.min(kept.length, gone.length)).toBeGreaterThan(5);
    const mean = (tiles: DrawnTile[]) => tiles.reduce((sum, tile) => sum + light(tile), 0) / tiles.length;
    expect(mean(gone)).toBeLessThan(mean(kept));
  });
});

/** The first and the second are clips, and the third is a picture. */
describe('clips on the way from one to another', () => {
  const FRAMES = [bright(), ring(120, 90), partClear(bright(), 0.5), partClear(ring(120, 90), 0.2)];
  let count = 0;
  const frame = (of: Pixels | undefined): Frame => ({ sample: of && sampler(of), count: ++count, width: 120 });
  const seen = (moment: number, frames: readonly (Pixels | undefined)[]): Seen[] =>
    seenAt(moment, 3, [WHOLE, WHOLE, WHOLE]).map((one) =>
      one.picture < 2 ? { ...one, frame: frame(frames[one.picture]) } : one,
    );

  it('are each of their own frame, where they stand', () => {
    const settings = settle({ shape: 'square', across: 16, scaling: 'soft', variance: 0 });
    const { looks } = chained(settings);
    const places = (tiles: readonly DrawnTile[]) =>
      plain(tiles, looks.scene.stamps)
        .map((tile) => JSON.stringify(tile))
        .sort();
    const paths = [usual('sweep'), usual('sweep')];
    for (const of of FRAMES) {
      const laid = laySecond(of, settings);
      const wanted = plain(laid.tiles, laid.stamps).map((tile) => JSON.stringify(tile)).sort(); // prettier-ignore
      expect(places(looks.at(0, seen(0, [of, FRAMES[0]]), paths, 1))).toEqual(wanted);
      expect(places(looks.at(1, seen(1, [FRAMES[0], of]), paths, 1))).toEqual(wanted);
    }
  });

  it('are drawn again for each frame, and not where nothing has changed', () => {
    const { looks } = chained({});
    const [one, other] = [seen(0.5, FRAMES), seen(0.5, FRAMES)];
    expect(looks.wordAt(0.5, one, [])).toBe(looks.wordAt(0.5, [...one], []));
    expect(looks.wordAt(0.5, one, [])).not.toBe(looks.wordAt(0.5, other, []));
  });

  describe.each(ALL)('%s', (movement) => {
    const paths = [usual(movement), { ...usual(movement), spread: 80 }];
    const build = usual(movement);

    it('have every tile as it would be had it set off as they are now', () => {
      for (const some of [{ scaling: 'soft' }, { shape: 'hilbert', scaling: 'strong' }, { shape: 'blocks' }] as const)
        for (const recolour of [1, 0.4]) {
          const { looks } = chained(some);
          for (const [moment, later] of [
            [0.3, 0.5],
            [1.3, 1.5],
            [2.3, 2.6],
          ] as const) {
            // prettier-ignore
            looks.at(moment, seen(moment, [FRAMES[0], FRAMES[1]]), paths, recolour);
            const now = plain(looks.at(later, seen(later, [FRAMES[3], FRAMES[2]]), paths, recolour));
            const fresh = chained(some).looks.at(later, seen(later, [FRAMES[3], FRAMES[2]]), paths, recolour);
            expect(now, `${JSON.stringify(some)} ${recolour} ${later}`).toEqual(plain(fresh));
          }
        }
    });

    it('set off and land with no jump', () => {
      const { looks } = chained({ scaling: 'soft', variance: 0 });
      const look = (moment: number, building?: Path) =>
        plain(looks.at(moment, building ? seen(0, [FRAMES[3]]) : seen(moment, [FRAMES[3], FRAMES[1]]), paths, 1, building)) // prettier-ignore
          .map(({ x, y, r, g, b, a, scale }) => [Math.round(x), Math.round(y), r, g, b, a, scale] as const)
          .filter(([, , , , , a, scale]) => scale > 0.01 && a > 0.01)
          .sort((one, other) => one[0] - other[0] || one[1] - other[1]);
      for (const [stands, near] of [
        [look(0), look(1e-6)],
        [look(1), look(1 - 1e-6)],
        [look(0, build), look(4 - 1e-6, build)],
      ] as const) {
        // prettier-ignore
        expect(stands.length).toBeGreaterThan(30);
        expect(near.length).toBe(stands.length);
        near.forEach((tile, i) =>
          tile.forEach((value, k) => expect(Math.abs(value - stands[i]![k]!)).toBeLessThan(1.01)),
        );
      }
    });

    // By light, when a tile sets off goes by how bright it is just now, which wavers with the edges.
    it.skipIf(movement === 'light')('turn smoothly along edges that waver about upright', () => {
      const slanted = (by: number): Pixels => ({
        ...image,
        data: Uint8ClampedArray.from(image.data, (value, i) => {
          const [x, y] = [(i >> 2) % image.width, Math.floor((i >> 2) / image.width)];
          return i % 4 === 3 ? value : 128 + 100 * Math.sin((x + by * y) / 9);
        }),
      });
      const { looks } = chained({ flow: 'contours' });
      const wavers = [slanted(0.06), slanted(-0.06)];
      let last: (readonly [number, number])[] = [];
      for (let i = 0; i < 20; i++) {
        const moment = 0.45 + i / 400;
        const [one, other] = [wavers[i % 2], wavers[(i + 1) % 2]];
        const now = looks
          .at(moment, seen(moment, [one, other]), paths, 1)
          .map(({ x, y, turn = 0 }) => [Math.round(x) * 1e4 + Math.round(y), turn] as const);
        const were = new Map(last);
        // By where they are, for those that stay: what is on its way elsewhere is seldom where another was.
        if (stays(movement) || movement === 'flip')
          for (const [place, turn] of now) {
            const was = were.get(place);
            const by = was === undefined ? 0 : Math.abs(((((turn - was) % 180) + 270) % 180) - 90);
            expect(by).toBeLessThan(20);
          }
        last = now;
      }
    });
  });
});
