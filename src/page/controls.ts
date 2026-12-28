/**
 * The settings panels. The page marks where each control goes and what it is called; this fills it in from the core's
 * own names and limits, shows the settings in it, and says when one is changed.
 */
import { BLOCKS } from '../core/blocks';
import { CREATURES, MOTIFS } from '../core/creatures';
import { FLOWS } from '../core/flow';
import { CORNERS } from '../core/hilbert';
import { swatch } from '../core/mosaic';
import { DIRECTIONS } from '../core/paint';
import { TABS } from '../core/puzzle';
import { BACKGROUNDS, LIMITS, LONGEST_TEXT, SCALINGS, widestGap, type Settings } from '../core/settings';
import { SHAPE_IDS, SHAPES } from '../core/shapes';
import { FALLBACK_TEXT, FONTS } from '../core/words';

type NumberKey = keyof typeof LIMITS;
interface Limits {
  readonly min: number;
  readonly max: number;
  /** From one value to the next, which is 1 unless it says. */
  readonly step?: number;
}
type ListKey =
  'tabs' | 'block' | 'motif' | 'creature' | 'corners' | 'background' | 'font' | 'direction' | 'scaling' | 'flow';

const LISTS: Record<ListKey, Record<string, string>> = {
  tabs: TABS,
  block: BLOCKS,
  motif: MOTIFS,
  creature: CREATURES,
  corners: CORNERS,
  background: BACKGROUNDS,
  direction: DIRECTIONS,
  scaling: SCALINGS,
  flow: FLOWS,
  font: Object.fromEntries(Object.entries(FONTS).map(([id, { name }]) => [id, name])),
};

/** Why some settings can do nothing just now, by the name its hint has in the page, and which they are. */
const IDLE: Record<string, { readonly keys: readonly (keyof Settings)[]; when: (settings: Settings) => boolean }> = {
  joined: { keys: ['scatter', 'twist'], when: ({ shape }) => SHAPES[shape].joined ?? false },
  unsteered: {
    keys: ['flow'],
    when: ({ shape }) => (SHAPES[shape].joined ?? false) && !SHAPES[shape].steers,
  },
  flowing: { keys: ['direction'], when: ({ flow }) => flow !== 'none' },
};

export type Changes = Partial<Record<keyof Settings, unknown>>;

function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  properties: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const element = Object.assign(document.createElement(tag), properties);
  element.append(...children);
  return element;
}

/** What a place in the page marked for a control is called, and is emptied of to make room for it. */
function takeName(place: HTMLElement): string {
  const name = place.textContent.trim();
  place.replaceChildren();
  place.classList.add('row');
  return name;
}

/** A box for an exact number. While it is typed in it is left alone, or the 1 of 120 would become the least allowed. */
function numberBox(box: HTMLInputElement, typed: (value: string) => void) {
  let shown = '';
  box.type = 'number';
  box.addEventListener('input', () => {
    if (box.value !== '') typed(box.value);
  });
  // Enter, or leaving it, shows what the number was settled to.
  for (const end of ['change', 'blur']) box.addEventListener(end, () => (box.value = shown));
  return (value: number, { min, max, step = 1 }: Limits) => {
    shown = String(value);
    box.min = String(min);
    box.max = String(max);
    box.step = String(step);
    if (document.activeElement !== box) box.value = shown;
  };
}

/** A slider and a box for the same number, in a place in the page that has its name and may say its unit. */
export function numberControl(
  place: HTMLElement,
  id: string,
  changed: (value: string) => void,
): (value: number, limits: Limits) => void {
  const unit = place.dataset.unit ?? '';
  const name = takeName(place);
  const slider = make('input', { type: 'range', id });
  const box = make('input', { ariaLabel: `${name}, as a number` });
  const showBox = numberBox(box, changed);
  slider.addEventListener('input', () => changed(slider.value));
  place.append(make('label', { htmlFor: id }, name), slider, make('span', { className: 'field' }, box, unit));
  return (value, limits) => {
    const { min, max, step = 1 } = limits;
    slider.min = String(min);
    slider.max = String(max);
    slider.step = String(step);
    slider.value = String(value);
    slider.style.setProperty('--at', `${max > min ? ((value - min) / (max - min)) * 100 : 0}%`);
    slider.ariaValueText = `${value} ${unit}`.trim();
    showBox(value, limits);
  };
}

export function fillControls(
  form: HTMLFormElement,
  onChange: (changes: Changes) => void,
): (settings: Settings) => void {
  const showers: ((settings: Settings) => void)[] = [];

  const limitsOf = (key: NumberKey, settings: Settings): Limits =>
    key === 'gap' ? { ...LIMITS.gap, max: widestGap(settings.size) } : LIMITS[key];

  for (const place of form.querySelectorAll<HTMLElement>('[data-number]')) {
    const key = place.dataset.number as NumberKey;
    const show = numberControl(place, key, (value) => onChange({ [key]: value }));
    showers.push((settings) => show(settings[key], limitsOf(key, settings)));
  }

  for (const place of form.querySelectorAll<HTMLElement>('[data-choice]')) {
    const key = place.dataset.choice as ListKey;
    const name = takeName(place);
    const options = Object.entries(LISTS[key]).map(([id, label]) => {
      const chip = make('span', { className: 'chip' });
      chip.dataset.id = id;
      const input = make('input', { type: 'radio', name: key, value: id });
      return make('label', {}, input, ...(key === 'background' ? [chip] : []), label);
    });
    const group = make('div', { className: 'choice', role: 'radiogroup', ariaLabel: name }, ...options);
    place.append(make('span', { className: 'name', ariaHidden: 'true' }, name), group);
  }

  for (const place of form.querySelectorAll<HTMLElement>('[data-menu]')) {
    const key = place.dataset.menu as ListKey;
    const name = takeName(place);
    const options = Object.entries(LISTS[key]).map(([id, label]) => new Option(label, id));
    place.append(make('label', { htmlFor: key }, name), make('select', { id: key, name: key }, ...options));
  }

  // Every word and picture here is the core's own; nothing from outside is put into the page as markup.
  form.querySelector('#shapes')!.innerHTML = SHAPE_IDS.map((id) => {
    const { name, description } = SHAPES[id];
    const input = `<input type="radio" name="shape" value="${id}" title="${description}" />`;
    return `<label>${input}${swatch(id, 3, 2)}${name}</label>`;
  }).join('');

  const text = form.querySelector<HTMLInputElement>('#text')!;
  text.maxLength = LONGEST_TEXT;
  text.placeholder = FALLBACK_TEXT;
  const showSeed = numberBox(form.querySelector('#seed-number')!, (seed) => onChange({ seed }));
  showers.push(({ seed }) => showSeed(seed, LIMITS.seed));

  const optionSets = form.querySelectorAll<HTMLFieldSetElement>('[data-options]');
  showers.push((settings) => {
    for (const key of ['shape', ...Object.keys(LISTS)] as ('shape' | ListKey)[]) {
      const control = form.elements.namedItem(key) as RadioNodeList | HTMLSelectElement;
      control.value = settings[key];
    }
    // Only when it differs: writing it moves the caret to the end, under whoever is typing.
    if (text.value !== settings.text) text.value = settings.text;
    for (const set of optionSets) set.hidden = !set.dataset.options!.split(' ').includes(settings.shape);
  });

  for (const [reason, { keys, when }] of Object.entries(IDLE)) {
    const places = keys.map((key) => `:is([data-number='${key}'], [data-menu='${key}']) :is(input, select)`);
    const controls = form.querySelectorAll<HTMLInputElement | HTMLSelectElement>(places.join());
    const hints = form.querySelectorAll<HTMLElement>(`[data-hint='${reason}']`);
    showers.push((settings) => {
      const idle = when(settings);
      for (const control of controls) control.disabled = idle;
      for (const hint of hints) hint.hidden = !idle;
    });
  }

  form.addEventListener('submit', (event) => event.preventDefault());
  form.addEventListener('input', (event) => {
    const control = event.target as HTMLInputElement | HTMLSelectElement;
    // Only what was changed: the sliders of a setting at an unusual value would otherwise round it.
    if (control.name) onChange({ [control.name]: control.value });
  });

  return (settings) => showers.forEach((show) => show(settings));
}
