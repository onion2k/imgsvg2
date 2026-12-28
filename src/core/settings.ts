/**
 * What the user can choose, its limits, and how it is written in a link. This is the only shape that outlives the page,
 * so a key given out here is kept. A link is read as if anyone had written it: what is not known is left at its default.
 */
import { BLOCKS, type BlockShape } from './blocks';
import { CREATURES, MOTIFS, type CreatureName, type MotifName } from './creatures';
import { FLOWS, type Flow } from './flow';
import { CORNERS, type Corners } from './hilbert';
import type { JitterOptions } from './jitter';
import { DIRECTIONS, type Direction } from './paint';
import { TABS, type Tabs } from './puzzle';
import { SHAPE_IDS, SHAPES, type ShapeId, type ShapeOptions } from './shapes';
import { FALLBACK_TEXT, FONTS, type Font } from './words';

export const SCALINGS = {
  none: 'Same size',
  soft: 'By brightness',
  strong: 'By brightness, to nothing',
  random: 'Random',
} as const;
export type Scaling = keyof typeof SCALINGS;

export const BACKGROUNDS = { black: 'Black', grey: 'Grey', white: 'White', none: 'None' } as const;
export type Background = keyof typeof BACKGROUNDS;

export interface Settings extends ShapeOptions, JitterOptions {
  shape: ShapeId;
  /** Tiles across the picture. */
  across: number;
  /** The size of a tile, in pixels: the side of a square of the same area. */
  size: number;
  /** The space between tiles, in pixels. */
  gap: number;
  /** How far a tile's shade may stray from the picture's, in steps of 255. */
  variance: number;
  scaling: Scaling;
  background: Background;
  /** Which way the tiles lie. */
  flow: Flow;
  /** What the random shades, sizes and strays grow from. */
  seed: number;
}

export const DEFAULTS: Readonly<Settings> = {
  shape: 'hex',
  across: 48,
  size: 12,
  gap: 1,
  variance: 20,
  scaling: 'none',
  background: 'black',
  seed: 1,
  tabs: 'random',
  tabsize: 12,
  text: FALLBACK_TEXT,
  font: 'mono-bold',
  block: 'square',
  corners: 'round',
  thickness: 60,
  direction: 'around',
  stroke: 6,
  scatter: 0,
  twist: 0,
  shrink: 0,
  flow: 'none',
  soft: 0,
  motif: 'square',
  creature: 'fish',
  centrex: 50,
  centrey: 50,
  winding: 30,
};

export const LIMITS = {
  across: { min: 2, max: 200 },
  size: { min: 2, max: 60 },
  gap: { min: 0, max: 20 },
  variance: { min: 0, max: 128 },
  seed: { min: 1, max: 999999 },
  // Smaller than this, tabs have no neck left at the default size and gap.
  tabsize: { min: 9, max: 14 },
  thickness: { min: 10, max: 90 },
  stroke: { min: 2, max: 8 },
  scatter: { min: 0, max: 100 },
  twist: { min: 0, max: 180 },
  // Past this, too little of the picture is left to make out.
  shrink: { min: 0, max: 70 },
  soft: { min: 0, max: 100 },
  centrex: { min: 0, max: 100 },
  centrey: { min: 0, max: 100 },
  winding: { min: 0, max: 90 },
} as const;

/** The most text kept, so that a link stays one that can be sent. */
export const LONGEST_TEXT = 200;

type NumberKey = keyof typeof LIMITS;

/** The widest gap a tile of this size can have. Past half its size, the thin parts of some shapes are gone. */
export const widestGap = (size: number): number => Math.min(LIMITS.gap.max, Math.floor(size / 2));

/** Settings that can be drawn, whatever was handed in. */
export function settle(wanted: Partial<Record<keyof Settings, unknown>>): Settings {
  const number = (key: NumberKey) => {
    const given = wanted[key];
    const value = typeof given === 'string' && given.trim() !== '' ? Number(given) : given;
    if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULTS[key];
    return Math.min(LIMITS[key].max, Math.max(LIMITS[key].min, Math.round(value)));
  };
  const choice = <T extends string>(key: keyof Settings, known: readonly T[], fallback: T): T =>
    known.find((id) => id === wanted[key]) ?? fallback;
  const size = number('size');
  return {
    shape: choice('shape', SHAPE_IDS, DEFAULTS.shape),
    across: number('across'),
    size,
    gap: Math.min(number('gap'), widestGap(size)),
    variance: number('variance'),
    scaling: choice('scaling', Object.keys(SCALINGS) as Scaling[], DEFAULTS.scaling),
    background: choice('background', Object.keys(BACKGROUNDS) as Background[], DEFAULTS.background),
    seed: number('seed'),
    tabs: choice('tabs', Object.keys(TABS) as Tabs[], DEFAULTS.tabs),
    tabsize: number('tabsize'),
    text: typeof wanted.text === 'string' ? [...wanted.text].slice(0, LONGEST_TEXT).join('') : DEFAULTS.text,
    font: choice('font', Object.keys(FONTS) as Font[], DEFAULTS.font),
    block: choice('block', Object.keys(BLOCKS) as BlockShape[], DEFAULTS.block),
    corners: choice('corners', Object.keys(CORNERS) as Corners[], DEFAULTS.corners),
    thickness: number('thickness'),
    direction: choice('direction', Object.keys(DIRECTIONS) as Direction[], DEFAULTS.direction),
    stroke: number('stroke'),
    scatter: number('scatter'),
    twist: number('twist'),
    shrink: number('shrink'),
    flow: choice('flow', Object.keys(FLOWS) as Flow[], DEFAULTS.flow),
    soft: number('soft'),
    motif: choice('motif', Object.keys(MOTIFS) as MotifName[], DEFAULTS.motif),
    creature: choice('creature', Object.keys(CREATURES) as CreatureName[], DEFAULTS.creature),
    centrex: number('centrex'),
    centrey: number('centrey'),
    winding: number('winding'),
  };
}

/** Left out of a link at their defaults: another shape's options, and settings that came after links were given out. */
const QUIET_KEYS: readonly string[] = [
  ...SHAPE_IDS.flatMap((id) => SHAPES[id].options),
  'scatter',
  'twist',
  'shrink',
  'flow',
];

export function toLink(settings: Settings): string {
  // To keep the link short, and lose nothing. Softness and what is wound came after the shapes that have them, so they
  // are no part of what the links always say.
  const own: readonly string[] = SHAPES[settings.shape].options.filter((key) => key !== 'soft' && key !== 'motif');
  const told = Object.entries(settings).filter(
    ([key, value]) => !QUIET_KEYS.includes(key) || own.includes(key) || value !== DEFAULTS[key as keyof Settings],
  );
  return new URLSearchParams(told.map(([key, value]) => [key, String(value)])).toString();
}

export function fromLink(link: string): Settings {
  return settle(Object.fromEntries(new URLSearchParams(link.replace(/^#/, ''))));
}
