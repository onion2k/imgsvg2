/**
 * Run in a blank page by draw.spec.ts: draws a scene with a renderer, and again as the browser itself draws the file
 * written from it, and says how far apart the two came. It is bundled from src, so what is compared is what ships.
 */
import type { Pixels } from '../src/core/image';
import { layMosaic, writeSvg, type DrawnTile, type Scene } from '../src/core/mosaic';
import { DEFAULTS, settle, type Settings } from '../src/core/settings';
import { planAtlas } from '../src/draw/atlas';
import { canvasRenderer } from '../src/draw/canvas';
import { edgesOf, type Edges, type Renderer, type Surface, type View } from '../src/draw/renderer';
import { croppedLike, edgeOf, type Proportions } from '../src/core/rebuild';
import { sheetFor } from '../src/draw/sheet';
import { sampler, smoothSampler } from '../src/core/image';
import { WHOLE, type Window } from '../src/core/looking';
import { idling, type IdleId } from '../src/core/idle';
import { usual, type Path } from '../src/core/movement';
import { through, type Camera } from '../src/draw/camera';
import { chainOf, finishLink, linkOf } from '../src/draw/chain';
import type { Stamp } from '../src/core/stamp';
import { readyStamp } from '../src/draw/stamp2d';
import { webglRenderer } from '../src/draw/webgl';

export type Picture = 'busy' | 'alpha' | 'dot' | 'tall' | 'white';
export type Kind = 'canvas' | 'webgl';
/** The whole mosaic fitted in the canvas, or so many canvas pixels to each of its own, about its middle. */
export type Zoom = 'fit' | number;
/** A fault put in the scene the renderer is given, and not in the file, to see that it is noticed. */
export type Fault = 'shift' | 'swap' | 'tint';

export interface Case {
  readonly settings: Partial<Settings>;
  readonly picture?: Picture;
  readonly zoom?: Zoom;
  /** Looked at about the middle first, and then about this part of it, from 0 to 1 each way. */
  readonly pan?: [number, number];
  readonly renderer: Kind;
  readonly fault?: Fault;
  /** The tiles this far on their way to a second picture, from 0 to 1, or on from that to a third, to 2. */
  readonly moment?: number;
  /** How they go, where it is not a plain scatter. */
  readonly motion?: Partial<Path>;
  /** Whether they go on from the third to nothing, at 3, and come from there to the first, at 4. */
  readonly builds?: boolean;
  /** What they do as they stand, as strongly as they can. */
  readonly idle?: IdleId;
  /** What the camera does, from the zoom there is, and how far it has come, from 0 to 1. */
  readonly camera?: Camera & { readonly part: number };
  /** Where each of the three pictures is seen from, under tiles that stay where they are. */
  readonly windows?: readonly Window[];
  /** The one that stands changing to this, so far on. */
  readonly turning?: { readonly window: Window; readonly part: number; readonly path?: Path };
  readonly width?: number;
  readonly height?: number;
}

export interface Figures {
  /** Pixels in the canvas on which the file leaves any ink, so that two blank pictures do not pass for a match. */
  readonly inked: number;
  /** The furthest any channel of any pixel is out, 0 to 255, with colours multiplied by their alpha. */
  readonly worst: number;
  /** The part of the pixels with a channel out by more than 8. */
  readonly over: number;
  /** As worst, once each picture is averaged over squares of 4 by 4. */
  readonly block: number;
  /** The average over the inked squares of how far out they are. */
  readonly mean: number;
  /**
   * How far out the colour is in the middle of things: the middle value, over the squares of one colour all through in
   * the file, and not the background's, of how far out the four pixels in the middle of each are. Softer edges do not
   * reach there, so a shade a few levels wrong stands out.
   */
  readonly flat: number;
  /**
   * How badly the drawing fits where it lies, against how badly it would fit moved one pixel whichever way fits best:
   * the squared differences of the one over the other. Under 1 it is in its place, however its edges are smoothed; over
   * 1 it is a pixel out.
   */
  readonly placed: number;
  readonly tiles: number;
  /** Where the furthest out pixel is. */
  readonly at: [number, number];
}

const BLOCK = 4;

function picture(kind: Picture): Pixels {
  const [width, height] = { busy: [120, 80], alpha: [120, 80], dot: [1, 1], tall: [6, 150], white: [50, 50] }[kind];
  const data = new Uint8ClampedArray(width! * height! * 4);
  for (let y = 0; y < height!; y++) {
    for (let x = 0; x < width!; x++) {
      const at = (y * width! + x) * 4;
      if (kind === 'white') {
        data.set([255, 255, 255, 255], at);
        continue;
      }
      // Blocks of hard contrast over slow gradients, so that neighbouring tiles differ and a shift shows.
      const checked = (Math.floor(x / 9) + Math.floor(y / 7)) % 2;
      const r = kind === 'dot' ? 200 : checked ? 235 - x : 20 + y * 2;
      const g = kind === 'dot' ? 90 : (x * 2 + (checked ? 0 : 90)) % 256;
      const b = kind === 'dot' ? 30 : checked ? 40 + y : 220 - x;
      const a = kind === 'alpha' ? (x < width! / 6 ? 0 : 60 + ((x + y * 3) % 196)) : 255;
      data.set([r, g, b, a], at);
    }
  }
  return { width: width!, height: height!, data };
}

function viewOf(scene: Scene, zoom: Zoom, width: number, height: number, [across, down] = [0.5, 0.5]): View {
  const scale = zoom === 'fit' ? Math.min(width / scene.width, height / scene.height) : zoom;
  return {
    width,
    height,
    scale,
    x: width / 2 - across * scene.width * scale,
    y: height / 2 - down * scene.height * scale,
  };
}

/** What the browser makes of the file, seen from the view: the file nested whole inside a canvas-sized one. */
async function ofFile(
  scene: Scene,
  { width, height, scale, x, y, within }: View,
  canvas = Object.assign(document.createElement('canvas'), { width, height }),
): Promise<HTMLCanvasElement> {
  const outer = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">`,
    ...(within
      ? [`<clipPath id="within"><path d="M${within.left} ${within.top}H${within.right}V${within.bottom}H${within.left}Z"/></clipPath>`] // prettier-ignore
      : []),
    `<g${within ? ' clip-path="url(#within)"' : ''}><g transform="translate(${x} ${y}) scale(${scale})">${writeSvg(scene)}</g></g></svg>`,
  ].join('');
  const url = URL.createObjectURL(new Blob([outer], { type: 'image/svg+xml' }));
  const image = new Image();
  image.src = url;
  await image.decode();
  canvas.getContext('2d')!.drawImage(image, 0, 0);
  URL.revokeObjectURL(url);
  return canvas;
}

function faulty(scene: Scene, view: View, fault: Fault): Scene {
  let tiles: DrawnTile[] = [...scene.tiles];
  if (fault === 'shift') tiles = tiles.map((tile) => ({ ...tile, x: tile.x + 1 / view.scale }));
  if (fault === 'tint') {
    const off = (v: number) => (v > 127 ? v - 5 : v + 5);
    tiles = tiles.map((tile) => ({ ...tile, r: off(tile.r), g: off(tile.g), b: off(tile.b) }));
  }
  if (fault === 'swap') {
    // Of the tiles in sight that lie over one another, the pair whose colours differ most.
    let [best, from, to] = [0, -1, -1];
    const pitch = scene.width / scene.across;
    const seen = (t: DrawnTile) => {
      const [x, y] = [t.x * view.scale + view.x, t.y * view.scale + view.y];
      return x > 20 && y > 20 && x < view.width - 20 && y < view.height - 20;
    };
    tiles.forEach((a, i) => {
      if (!seen(a)) return;
      for (let j = i + 1; j < tiles.length; j++) {
        const b = tiles[j]!;
        // Near enough, for their sizes, that each covers a good part of the other.
        if (Math.hypot(a.x - b.x, a.y - b.y) > (pitch * (a.scale + b.scale)) / 2) continue;
        const apart = Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b);
        if (apart > best) [best, from, to] = [apart, i, j];
      }
    });
    if (from < 0) throw new Error('No two tiles to swap.');
    [tiles[from], tiles[to]] = [tiles[to]!, tiles[from]!];
  }
  return { ...scene, tiles };
}

const make = (kind: Kind, surface: Surface, mostTimes?: number): Renderer =>
  kind === 'canvas' ? canvasRenderer(surface) : webglRenderer(surface, { mostTimes });

/** The average red, over black, of the canvas pixels the mosaic is on. */
function redOf(seen: Float32Array, width: number, height: number): number {
  let sum = 0;
  for (let i = 0; i < width * height * 4; i += 4) sum += seen[i]!;
  return Math.round((sum / (width * height)) * 10) / 10;
}

/** Red, green, blue and alpha of what is on a canvas, colours multiplied by alpha, as they would be seen. */
function seenOn(canvas: CanvasImageSource, width: number, height: number): Float32Array {
  const copy = Object.assign(document.createElement('canvas'), { width, height });
  const context = copy.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(canvas, 0, 0);
  const { data } = context.getImageData(0, 0, width, height);
  const out = new Float32Array(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3]!;
    out.set([(data[i]! * a) / 255, (data[i + 1]! * a) / 255, (data[i + 2]! * a) / 255, a], i);
  }
  return out;
}

/**
 * The squared differences between the file and the drawing moved by (dx, dy), well inside the mosaic: its own edge does
 * not move when the tiles do, and would outweigh all the rest.
 */
function misfit(file: Float32Array, drawn: Float32Array, width: number, inner: Edges, dx: number, dy: number) {
  let sum = 0;
  for (let y = inner.top; y < inner.bottom; y++) {
    for (let i = (y * width + inner.left) * 4; i < (y * width + inner.right) * 4; i++) {
      sum += (drawn[i + (dy * width + dx) * 4]! - file[i]!) ** 2;
    }
  }
  return sum;
}

function placedOf(file: Float32Array, drawn: Float32Array, width: number, height: number, view: View, scene: Scene) {
  const edges = edgesOf(scene, view);
  const inner = {
    left: Math.max(1, Math.ceil(edges.left) + 2),
    top: Math.max(1, Math.ceil(edges.top) + 2),
    right: Math.min(width - 1, Math.floor(edges.right) - 2),
    bottom: Math.min(height - 1, Math.floor(edges.bottom) - 2),
  };
  const here = misfit(file, drawn, width, inner, 0, 0);
  const moved = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ].map(([dx, dy]) => misfit(file, drawn, width, inner, dx!, dy!));
  // Held to a thousand, so that a drawing that fits exactly when moved is still a number.
  return here === 0 ? 0 : Math.min(1000, here / Math.min(...moved));
}

function figures(file: Float32Array, drawn: Float32Array, view: View, scene: Scene): Figures {
  const { width, height } = view;
  const ground = scene.background ? [1, 3, 5].map((at) => parseInt(scene.background!.slice(at, at + 2), 16)) : [];
  let [inked, worst, over, where] = [0, 0, 0, 0];
  for (let i = 0; i < file.length; i += 4) {
    let out = 0;
    for (let c = 0; c < 4; c++) out = Math.max(out, Math.abs(file[i + c]! - drawn[i + c]!));
    if (out > worst) [worst, where] = [out, i / 4];
    if (out > 8) over++;
    if (file[i + 3]! > 0) inked++;
  }
  let [block, sum, squares] = [0, 0, 0];
  const flats: number[] = [];
  for (let top = 0; top + BLOCK <= height; top += BLOCK) {
    for (let left = 0; left + BLOCK <= width; left += BLOCK) {
      let [out, total, ink] = [0, 0, 0];
      const first = (top * width + left) * 4;
      let even = true;
      const apart = [0, 0, 0, 0];
      const middle = [0, 0, 0, 0];
      for (let y = top; y < top + BLOCK; y++) {
        for (let x = left; x < left + BLOCK; x++) {
          const i = (y * width + x) * 4;
          ink += file[i + 3]! + drawn[i + 3]!;
          const inside = x > left && x < left + BLOCK - 1 && y > top && y < top + BLOCK - 1;
          for (let c = 0; c < 4; c++) {
            apart[c]! += drawn[i + c]! - file[i + c]!;
            if (inside) middle[c]! += drawn[i + c]! - file[i + c]!;
            even &&= file[i + c] === file[first + c];
          }
        }
      }
      if (ink === 0) continue;
      for (const value of apart) {
        const each = Math.abs(value) / (BLOCK * BLOCK);
        out = Math.max(out, each);
        total += each;
      }
      block = Math.max(block, out);
      sum += total / 4;
      squares++;
      const bare = ground.length > 0 && ground.every((value, c) => file[first + c] === value);
      if (even && !bare) flats.push(Math.max(...middle.map(Math.abs)) / (BLOCK - 2) ** 2);
    }
  }
  flats.sort((a, b) => a - b);
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return {
    inked,
    worst: round(worst),
    over: round(over / (width * height)),
    block: round(block),
    mean: round(sum / Math.max(1, squares)),
    flat: round(flats[Math.floor(flats.length / 2)] ?? 0),
    placed: round(placedOf(file, drawn, width, height, view, scene)),
    tiles: scene.tiles.length,
    at: [where % width, Math.floor(where / width)],
  };
}

const lay = (settings: Partial<Settings>, kind: Picture): Scene =>
  layMosaic(picture(kind), settle({ ...DEFAULTS, ...settings }));

/** The scene as it is shown to a renderer, and the tiles then moved on it, as the engine has them. */
function onTheWay(
  settings: Partial<Settings>,
  kind: Picture,
  moment: number,
  motion?: Partial<Path>,
  builds?: boolean,
  windows?: readonly Window[],
  turning?: Case['turning'],
): { start: Scene; scene: Scene } {
  const [image, all] = [picture(kind), settle({ ...DEFAULTS, ...settings })];
  const other = croppedLike(picture(kind === 'white' ? 'busy' : 'white'), image);
  // Its left part darker, or white would be all alike.
  const data = Uint8ClampedArray.from(other.data, (value, i) =>
    i % 4 === 3 ? 255 : Math.round((value * ((i >> 2) % other.width)) / other.width),
  );
  const second = { ...other, data };
  // The third is the second upside down.
  const pixels = new Uint32Array(data.buffer);
  const third = { ...other, data: new Uint8ClampedArray(Uint32Array.from(pixels).reverse().buffer) };
  const from = layMosaic(image, all);
  const links = [second, third].map((one) => linkOf(from, { image: one, sample: sampler(one) }, all));
  for (const link of links) finishLink(link, Infinity);
  const chain = chainOf(from, links, all);
  const path = { ...usual('scatter'), ...motion };
  if (windows) {
    const looks = chain.looking((i) => {
      const from = i ? [second, third][i - 1]! : image;
      return { sample: smoothSampler(from), width: from.width, height: from.height };
    });
    // Past the third there is nothing, and only one of the two is in sight.
    const seen = [...new Set([Math.floor(moment), builds ? Math.ceil(moment) % 4 : Math.ceil(moment) % 3])]
      .filter((picture) => picture < 3)
      .map((picture) => ({ picture, window: windows[picture]!, ...(turning && { next: { ...turning, turn: 0 } }) }));
    return {
      start: looks.scene,
      scene: { ...looks.scene, tiles: [...looks.at(moment, seen, [path, path], 1, builds ? path : undefined)] },
    };
  }
  return {
    start: chain.scene,
    scene: { ...chain.scene, tiles: [...chain.at(moment, [path, path], 0.5, builds ? path : undefined)] },
  };
}

async function drawBoth({
  settings,
  picture: kind = 'busy',
  zoom = 'fit',
  pan,
  renderer,
  fault,
  moment,
  motion,
  builds,
  idle,
  camera,
  windows,
  turning,
  width = 600,
  height = 400,
}: Case) {
  const moved = moment === undefined ? undefined : onTheWay(settings, kind, moment, motion, builds, windows, turning);
  const stood = moved?.scene ?? lay(settings, kind);
  const scene = idle ? { ...stood, tiles: idling(stood, idle, { x: 0.4, y: 0.6 })(stood.tiles, 0.2, 1) } : stood;
  const seen = viewOf(scene, zoom, width, height, pan);
  const view = camera ? through(seen, scene, undefined, camera, camera.part) : seen;
  const surface = Object.assign(document.createElement('canvas'), { width: 1, height: 1 });
  const drawing = make(renderer, surface);
  drawing.show(moved?.start ?? (fault ? faulty(scene, view, fault) : stood));
  if (moved || idle) drawing.move(fault ? faulty(scene, view, fault).tiles : scene.tiles);
  // Looked at whole first, so that moving in has to cope with what that left behind.
  drawing.look(viewOf(scene, 'fit', width, height));
  if (pan) drawing.look(viewOf(scene, zoom, width, height));
  drawing.look(view);
  // Copied before anything is waited for: a WebGL canvas is emptied once it has been shown.
  const drawn = seenOn(surface, width, height);
  drawing.dispose();
  const reference = await ofFile(scene, view);
  return { scene, view, surface, drawn, reference, file: seenOn(reference, width, height) };
}

export interface Brightness {
  /** The file drawn far larger than any window and averaged: how bright the mosaic really is. */
  readonly truth: number;
  readonly widths: {
    readonly width: number;
    /** The file drawn at this width, and each renderer at it. */
    readonly file: number;
    readonly canvas: number;
    readonly webgl: number;
  }[];
}

/** Wide enough that a tile of 200 across is 24 pixels, where the blending of part covers is worth about a level. */
const LARGE = 4800;

/**
 * A canvas for these that is drawn in software: with no card, one drawn the other way takes minutes over thousands of
 * curved tiles.
 */
function inSoftware(width: number, height: number): HTMLCanvasElement {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  canvas.getContext('2d', { willReadFrequently: true });
  return canvas;
}

export interface Sharp {
  readonly renderer: Kind;
  /** The picture itself, over tiles of another. */
  readonly picture: Picture | 'large';
  readonly part: number;
  readonly proportions?: Proportions;
  readonly window?: Window;
  readonly camera?: Case['camera'];
  readonly settings?: Partial<Settings>;
  readonly zoom?: Zoom;
  readonly pan?: [number, number];
}

/** More pixels than there are to draw it on, with shapes of many sizes. */
function largePicture(): Pixels {
  const [width, height] = [2048, 1366];
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const on = (Math.floor(x / (20 + y / 20)) + Math.floor(y / 57)) % 2;
      data.set([on ? 240 : 30, (x * 255) / width, on ? 60 : (y * 255) / height, 255], (y * width + x) * 4);
    }
  return { width, height, data };
}

/** A picture made smaller, each pixel being the average of 64 places in it, as neither renderer is the measure of the other. */
function averaged(image: Pixels, left: number, top: number, by: number, width: number, height: number) {
  const made = new ImageData(width, height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const sum = [0, 0, 0, 0];
      for (let i = 0; i < 64; i++) {
        const u = Math.floor((x + ((i & 7) + 0.5) / 8 - left) / by);
        const v = Math.floor((y + ((i >> 3) + 0.5) / 8 - top) / by);
        if (u < 0 || v < 0 || u >= image.width || v >= image.height) continue;
        const at = (v * image.width + u) * 4;
        const a = image.data[at + 3]!;
        for (let c = 0; c < 3; c++) sum[c]! += image.data[at + c]! * a;
        sum[3]! += a;
      }
      made.data.set([sum[0]! / sum[3]!, sum[1]! / sum[3]!, sum[2]! / sum[3]!, sum[3]! / 64], (y * width + x) * 4);
    }
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  canvas.getContext('2d')!.putImageData(made, 0, 0);
  return canvas;
}

export const harness = {
  /**
   * A picture itself over the tiles of another, some way or all, against the two laid together by plain sums: how far out
   * it is on average and at worst, and how well it fits where it lies, as in `Figures`.
   */
  sharp({
    renderer,
    picture: kind,
    part,
    proportions = 'crop',
    window: seen = WHOLE,
    camera,
    settings = {},
    zoom = 'fit',
    pan,
  }: Sharp) {
    const [width, height] = [600, 400];
    const image = kind === 'large' ? largePicture() : picture(kind);
    const scene = lay({ shape: 'hex', across: 30, ...settings }, 'busy');
    const fitted = viewOf(scene, zoom, width, height, pan);
    const view = camera ? through(fitted, scene, undefined, camera, camera.part) : fitted;
    const surface = document.createElement('canvas');
    const drawing = make(renderer, surface);
    drawing.show(scene);
    drawing.look(view);
    const tiles = seenOn(surface, width, height);
    const sheet = sheetFor(image, picture('busy'), proportions, scene.background ?? undefined);
    // At another part first, and with another beside it.
    const sheets = [sheetFor(picture('dot'), picture('busy'), 'crop', undefined), sheet];
    drawing.look({ ...view, sheets, over: { sheet: sheets[0]!, part: 0.3, window: WHOLE } });
    drawing.look({ ...view, sheets, over: { sheet, part, window: seen } });
    const drawn = seenOn(surface, width, height);
    // And nothing of it is left once it is over.
    drawing.look(view);
    const after = seenOn(surface, width, height);
    drawing.dispose();

    // The picture by itself, put where it should be by sums of its own.
    const plain = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
    plain.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0); // prettier-ignore
    const canvas = Object.assign(document.createElement('canvas'), { width, height });
    const context = canvas.getContext('2d')!;
    const edges = edgesOf(scene, view);
    context.beginPath();
    context.rect(edges.left, edges.top, edges.right - edges.left, edges.bottom - edges.top);
    context.clip();
    if (scene.background) {
      context.fillStyle = scene.background;
      context.fillRect(0, 0, width, height);
    }
    const [across, down] = [scene.width * view.scale, scene.height * view.scale];
    const by = Math[proportions === 'whole' ? 'min' : 'max'](across / image.width, down / image.height) * seen.nearer;
    const [wide, tall] = [image.width * by, image.height * by];
    const left = view.x + across * (seen.x + (0.5 - seen.x) * seen.nearer) - wide / 2;
    const top = view.y + down * (seen.y + (0.5 - seen.y) * seen.nearer) - tall / 2;
    if (proportions === 'whole') {
      const { r, g, b, a } = edgeOf(image);
      context.fillStyle = `rgb(${r} ${g} ${b} / ${a})`;
      context.fillRect(0, 0, width, top);
      context.fillRect(0, top + tall, width, height);
      context.fillRect(0, top, left, tall);
      context.fillRect(left + wide, top, width, tall);
    }
    context.imageSmoothingQuality = 'medium';
    if (by < 1) context.drawImage(averaged(image, left, top, by, width, height), 0, 0);
    else context.drawImage(plain, left, top, wide, tall);
    const itself = seenOn(canvas, width, height);
    const wanted = tiles.map((value, i) => value * (1 - part) + itself[i]! * part);
    let [sum, worst] = [0, 0];
    wanted.forEach((value, i) => {
      const off = Math.abs(value - drawn[i]!);
      sum += off;
      worst = Math.max(worst, off);
    });
    return {
      mean: sum / wanted.length,
      worst,
      placed: placedOf(wanted, drawn, width, height, view, scene),
      left: after.reduce((most, value, i) => Math.max(most, Math.abs(value - tiles[i]!)), 0),
    };
  },

  /**
   * Letters looked at by a moving camera, a tenth of a pixel lower each time: how low the ink of the topmost row is on
   * average, each time, which is to be a tenth of a pixel too.
   */
  sinking(renderer: Kind, moving: boolean): number[] {
    const scene = lay({ shape: 'words', text: 'EH', across: 10, gap: 6, background: 'none' }, 'white');
    const surface = document.createElement('canvas');
    const drawing = make(renderer, surface);
    drawing.show(scene);
    const [width, height] = [400, 420];
    const scale = (width - 20) / scene.width;
    return Array.from({ length: 21 }, (_, i) => {
      drawing.look({ width, height, scale, x: 10, y: 10 + i / 10, moving });
      const data = seenOn(surface, width, height);
      let [ink, sum] = [0, 0];
      // Down to the middle of the gap under them, as each row steps at another time.
      const row = Math.round(12 + (scene.width / scene.across) * scale);
      for (let at = 3; at < row * width * 4; at += 4) {
        ink += data[at]!;
        sum += data[at]! * Math.floor((at >> 2) / width);
      }
      return sum / ink;
    });
  },

  /**
   * A camera pulling back over small tiles, looked at in so many steps: how bright each frame is, on average.
   */
  pulling(settings: Partial<Settings>, close: number, steps: number): number[] {
    const scene = lay(settings, 'white');
    const [width, height] = [800, Math.round((800 * scene.height) / scene.width)];
    const surface = document.createElement('canvas');
    const drawing = make('webgl', surface);
    drawing.show(scene);
    const base: View = { width, height, scale: width / scene.width, x: 0, y: 0 };
    const reds: number[] = [];
    for (let i = 0; i <= steps; i++) {
      drawing.look(through(base, scene, undefined, { how: 'back', close, spot: { x: 0.5, y: 0.5 } }, i / steps));
      reds.push(redOf(seenOn(surface, width, height), width, height));
    }
    drawing.dispose();
    return reds;
  },

  /**
   * The average red of a flat picture as a mosaic fitted in windows of these widths. The file is made into a picture
   * once, and drawn at each width.
   */
  async brightness(settings: Partial<Settings>, widths: number[]): Promise<Brightness> {
    const flat = new Uint8ClampedArray(120 * 80 * 4);
    for (let i = 0; i < flat.length; i += 4) flat.set([200, 170, 120, 255], i);
    const scene = layMosaic({ width: 120, height: 80, data: flat }, settle({ ...DEFAULTS, ...settings }));
    const url = URL.createObjectURL(new Blob([writeSvg(scene)], { type: 'image/svg+xml' }));
    const image = new Image();
    image.src = url;
    await image.decode();
    URL.revokeObjectURL(url);
    const drawings = (['canvas', 'webgl'] as const).map((kind) => {
      const surface = kind === 'canvas' ? inSoftware(1, 1) : document.createElement('canvas');
      const drawing = make(kind, surface);
      drawing.show(scene);
      return { surface, drawing };
    });
    // The canvas is just the size of the mosaic in it, so that all of it is mosaic.
    const fileAt = (width: number) => {
      const scale = width / scene.width;
      const height = Math.floor(scene.height * scale);
      const reference = inSoftware(width, height);
      reference.getContext('2d')!.drawImage(image, 0, 0, width, scene.height * scale);
      return { scale, height, red: redOf(seenOn(reference, width, height), width, height) };
    };
    const found = widths.map((width) => {
      const { scale, height, red } = fileAt(width);
      const [canvas, webgl] = drawings.map(({ surface, drawing }) => {
        drawing.look({ width, height, scale, x: 0, y: 0 });
        return redOf(seenOn(surface, width, height), width, height);
      });
      return { width, file: red, canvas: canvas!, webgl: webgl! };
    });
    drawings.forEach(({ drawing }) => drawing.dispose());
    return { truth: fileAt(LARGE).red, widths: found };
  },

  /**
   * The average red of a flat picture in a square of the screen about the middle of a spiral, where tiles are a tenth as
   * large as the rest. The truth is the file drawn eight times as large.
   */
  async centre(
    settings: Partial<Settings>,
    scale: number,
    side: number,
  ): Promise<Record<'truth' | 'file' | Kind, number>> {
    const flat = new Uint8ClampedArray(120 * 80 * 4);
    for (let i = 0; i < flat.length; i += 4) flat.set([200, 170, 120, 255], i);
    const scene = layMosaic(
      { width: 120, height: 80, data: flat },
      settle({ ...DEFAULTS, shape: 'spiral', ...settings }),
    );
    const about = (times: number): View => ({
      width: side * times,
      height: side * times,
      scale: scale * times,
      x: ((side - scene.width * scale) / 2) * times,
      y: ((side - scene.height * scale) / 2) * times,
    });
    const file = async (times: number) => {
      const wide = side * times;
      return redOf(seenOn(await ofFile(scene, about(times), inSoftware(wide, wide)), wide, wide), wide, wide);
    };
    const drawn = (kind: Kind) => {
      const surface = kind === 'canvas' ? inSoftware(1, 1) : document.createElement('canvas');
      const drawing = make(kind, surface);
      drawing.show(scene);
      drawing.look(about(1));
      const red = redOf(seenOn(surface, side, side), side, side);
      drawing.dispose();
      return red;
    };
    return { truth: await file(8), file: await file(1), canvas: drawn('canvas'), webgl: drawn('webgl') };
  },

  /** A view drawn where no frame to draw large in can be had: how far it is from one drawn with none asked for. */
  noRoom(): number {
    const scene = lay({ shape: 'hex', across: 60 }, 'busy');
    const view = viewOf(scene, 'fit', 300, 200);
    const drawn = (mostTimes: number) => {
      const surface = document.createElement('canvas');
      const drawing = make('webgl', surface, mostTimes);
      drawing.show(scene);
      drawing.look(view);
      const seen = seenOn(surface, 300, 200);
      drawing.dispose();
      return seen;
    };
    const straight = drawn(1);
    const check = Object.getOwnPropertyDescriptor(WebGL2RenderingContext.prototype, 'checkFramebufferStatus')!;
    WebGL2RenderingContext.prototype.checkFramebufferStatus = () => 0;
    try {
      const without = drawn(4);
      return without.reduce((most, value, i) => Math.max(most, Math.abs(value - straight[i]!)), 0);
    } finally {
      Object.defineProperty(WebGL2RenderingContext.prototype, 'checkFramebufferStatus', check);
    }
  },

  /**
   * The frames the renderer holds and has made as it is zoomed: far out, dragged, in, and out again, then disposed of.
   */
  frames(): number[] {
    const scene = lay({ shape: 'hex', across: 60 }, 'busy');
    let [live, made] = [0, 0];
    const gl = WebGL2RenderingContext.prototype;
    const create = Object.getOwnPropertyDescriptor(gl, 'createFramebuffer')!;
    const remove = Object.getOwnPropertyDescriptor(gl, 'deleteFramebuffer')!;
    gl.createFramebuffer = function (this: WebGL2RenderingContext) {
      live++;
      made++;
      return (create.value as () => WebGLFramebuffer).call(this);
    };
    gl.deleteFramebuffer = function (this: WebGL2RenderingContext, buffer) {
      if (buffer) live--;
      (remove.value as (b: WebGLFramebuffer | null) => void).call(this, buffer);
    };
    const drawing = make('webgl', document.createElement('canvas'));
    const found: number[] = [];
    try {
      drawing.show(scene);
      const fit = viewOf(scene, 'fit', 300, 200);
      drawing.look(fit);
      found.push(live);
      for (let i = 0; i < 20; i++) drawing.look({ ...fit, x: fit.x + i, y: fit.y + i / 2 });
      found.push(live, made);
      drawing.look(viewOf(scene, 4, 300, 200));
      found.push(live);
      drawing.look(fit);
      found.push(live);
      drawing.dispose();
      found.push(live);
    } finally {
      Object.defineProperty(gl, 'createFramebuffer', create);
      Object.defineProperty(gl, 'deleteFramebuffer', remove);
    }
    return found;
  },

  async compare(wanted: Case): Promise<Figures> {
    const { scene, view, drawn, file } = await drawBoth(wanted);
    return figures(file, drawn, view, scene);
  },

  /**
   * The darkest red anywhere, of a white picture with no gap drawn at its own size, and how many pixels are not white. A
   * creature's marks are left out, since the background is meant to show through those.
   */
  seam(
    shape: Settings['shape'],
    renderer: Kind,
    soft = 0,
    creature: Settings['creature'] = 'fish',
  ): { darkest: number; bare: number } {
    const laid = lay({ shape, across: 12, size: 11, gap: 0, variance: 0, soft, creature }, 'white');
    const unmarked = (stamp: Stamp): Stamp =>
      stamp.kind === 'path' ? { ...stamp, d: stamp.d.slice(0, stamp.d.indexOf('Z') + 1) } : stamp;
    const scene = shape === 'creatures' ? { ...laid, stamps: laid.stamps.map(unmarked) } : laid;
    const surface = new OffscreenCanvas(1, 1);
    const drawing = make(renderer, surface);
    drawing.show(scene);
    drawing.look({ width: scene.width, height: scene.height, scale: 1, x: 0, y: 0 });
    const seen = seenOn(surface, scene.width, scene.height);
    drawing.dispose();
    let [darkest, bare] = [255, 0];
    for (let i = 0; i < seen.length; i += 4) {
      darkest = Math.min(darkest, seen[i]!);
      if (seen[i]! <= 250) bare++;
    }
    return { darkest, bare };
  },

  /** One renderer shown one scene after another and then, disposed of, another made on the same canvas. */
  async again(renderer: Kind): Promise<Figures[]> {
    const surface = document.createElement('canvas');
    const scenes = [lay({ shape: 'hex', across: 20 }, 'busy'), lay({ shape: 'paint', across: 14 }, 'alpha')];
    const found: Figures[] = [];
    let drawing = make(renderer, surface);
    for (const [turn, scene] of [scenes[0]!, scenes[1]!, scenes[0]!].entries()) {
      if (turn === 2) {
        drawing.dispose();
        drawing = make(renderer, surface);
      }
      drawing.show(scene);
      const view = viewOf(scene, 'fit', 300, 200);
      drawing.look(view);
      const drawn = seenOn(surface, 300, 200);
      found.push(figures(seenOn(await ofFile(scene, view), 300, 200), drawn, view, scene));
    }
    drawing.dispose();
    return found;
  },

  /** What the context was asked for, when a WebGL done in software is to be refused. */
  choosy(): boolean | undefined {
    const surface = new OffscreenCanvas(8, 8);
    webglRenderer(surface, { failIfMajorPerformanceCaveat: true }).dispose();
    return surface.getContext('webgl2')!.getContextAttributes()!.failIfMajorPerformanceCaveat;
  },

  /** What a canvas already taken for 2D says when asked to be WebGL. */
  refused(): string {
    const surface = new OffscreenCanvas(8, 8);
    surface.getContext('2d');
    try {
      webglRenderer(surface);
    } catch (error) {
      return error instanceof Error ? error.message : 'not an Error';
    }
    return '';
  },

  card(): { webgl2: boolean; name: string } {
    const surface = new OffscreenCanvas(8, 8);
    webglRenderer(surface).dispose();
    const gl = surface.getContext('webgl2')!;
    const extension = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      webgl2: gl instanceof WebGL2RenderingContext,
      name: String(gl.getParameter(extension ? extension.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
    };
  },

  /** What the atlas for a view comes to, so that a test can show that the case it is for was reached. */
  atlas(settings: Partial<Settings>, zoom: number): { whole: boolean; resolution: number; wanted: number } {
    const scene = lay(settings, 'busy');
    const context = new OffscreenCanvas(1, 1).getContext('2d')!;
    const stamps = scene.stamps.map((stamp) => readyStamp(context, stamp));
    const most = Math.max(...scene.tiles.map(({ scale }) => scale));
    const wanted = 2 ** (Math.ceil(Math.log2(zoom * most)) + 1);
    const plan = planAtlas(
      stamps.map(({ box }) => box),
      wanted,
      4096,
      () => [0],
    );
    return { whole: plan.whole, resolution: plan.resolution, wanted };
  },

  /** A part of the view enlarged, three ways side by side, to be looked at. */
  async sideBySide(wanted: Case & { crop: [number, number]; magnify: number; at?: [number, number] }): Promise<string> {
    const { crop, magnify, at: middle } = wanted;
    const canvas = await drawBoth({ ...wanted, renderer: 'canvas' });
    const webgl = await drawBoth({ ...wanted, renderer: 'webgl' });
    const [w, h] = crop;
    const sheet = Object.assign(document.createElement('canvas'), {
      width: (w * 3 + 4) * magnify,
      height: h * magnify,
    });
    const context = sheet.getContext('2d')!;
    context.fillStyle = '#ff00ff';
    context.fillRect(0, 0, sheet.width, sheet.height);
    context.imageSmoothingEnabled = false;
    const [cx, cy] = middle ?? [canvas.view.width / 2, canvas.view.height / 2];
    const left = Math.round(cx - w / 2);
    const top = Math.round(cy - h / 2);
    const put = (source: Float32Array | CanvasImageSource, i: number) => {
      const at = i * (w + 2) * magnify;
      context.fillStyle = '#404040';
      context.fillRect(at, 0, w * magnify, h * magnify);
      let image = source as CanvasImageSource;
      if (source instanceof Float32Array) {
        // Back from multiplied colours, to be drawn.
        const { width, height } = canvas.view;
        const back = new ImageData(width, height);
        for (let p = 0; p < source.length; p += 4) {
          const a = source[p + 3]!;
          for (let c = 0; c < 3; c++) back.data[p + c] = a ? (source[p + c]! * 255) / a : 0;
          back.data[p + 3] = a;
        }
        const held = Object.assign(document.createElement('canvas'), { width, height });
        held.getContext('2d')!.putImageData(back, 0, 0);
        image = held;
      }
      context.drawImage(image, left, top, w, h, at, 0, w * magnify, h * magnify);
    };
    put(canvas.reference, 0);
    put(canvas.drawn, 1);
    put(webgl.drawn, 2);
    return sheet.toDataURL();
  },
};

declare global {
  interface Window {
    harness: typeof harness;
  }
}
window.harness = harness;
