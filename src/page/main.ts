/** The page round the core: it reads the controls, hands them over, and shows what comes back. */
import { sampler, samplePicture, type Pixels } from '../core/image';
import { makeMosaic, swatch, type Mosaic } from '../core/mosaic';
import { CORNERS } from '../core/hilbert';
import { DIRECTIONS } from '../core/paint';
import { TABS } from '../core/puzzle';
import {
  BACKGROUNDS,
  fromLink,
  LIMITS,
  LONGEST_TEXT,
  SCALINGS,
  settle,
  toLink,
  widestGap,
  type Settings,
} from '../core/settings';
import { SHAPE_IDS, SHAPES } from '../core/shapes';
import { FALLBACK_TEXT, FONTS } from '../core/words';
import { loadPicture, UnreadablePicture } from './load';

function find<T extends HTMLElement>(id: string, kind: new () => T): T {
  const element = document.getElementById(id);
  if (!(element instanceof kind)) throw new Error(`The page has no ${kind.name} called ${id}.`);
  return element;
}

const form = find('controls', HTMLFormElement);
const file = find('file', HTMLInputElement);
const preview = find('mosaic', HTMLImageElement);
const status = find('status', HTMLParagraphElement);
const shapeHint = find('shape-hint', HTMLParagraphElement);
const drop = find('drop', HTMLDivElement);
const sliders = (['across', 'size', 'gap', 'variance', 'tabsize', 'thickness', 'stroke'] as const).map((key) => {
  return { key, input: find(key, HTMLInputElement), value: find(`${key}-value`, HTMLSpanElement) };
});
const selects = {
  scaling: find('scaling', HTMLSelectElement),
  background: find('background', HTMLSelectElement),
  tabs: find('tabs', HTMLSelectElement),
  font: find('font', HTMLSelectElement),
  corners: find('corners', HTMLSelectElement),
  direction: find('direction', HTMLSelectElement),
};
const text = find('text', HTMLInputElement);
text.maxLength = LONGEST_TEXT;
text.placeholder = FALLBACK_TEXT;
const optionSets = form.querySelectorAll<HTMLFieldSetElement>('[data-options]');

let picture: Pixels = samplePicture();
let sample = sampler(picture);
let settings: Settings = fromLink(location.hash);
let mosaic: Mosaic | undefined;
let shownUrl = '';

// Every word and picture below is the core's own; nothing from outside is put into the page as markup.
find('shapes', HTMLDivElement).innerHTML = SHAPE_IDS.map(
  (id) => `<label><input type="radio" name="shape" value="${id}" />${swatch(id)}${SHAPES[id].name}</label>`,
).join('');
for (const [select, names] of [
  [selects.scaling, SCALINGS],
  [selects.background, BACKGROUNDS],
  [selects.tabs, TABS],
  [selects.corners, CORNERS],
  [selects.direction, DIRECTIONS],
  [selects.font, Object.fromEntries(Object.entries(FONTS).map(([id, { name }]) => [id, name]))],
] as const) {
  select.replaceChildren(...Object.entries(names).map(([id, name]) => new Option(name, id)));
}

const UNITS: Partial<Record<string, string>> = {
  size: ' px',
  gap: ' px',
  tabsize: '%',
  thickness: '%',
  stroke: ' tiles',
};

function showSettings(): void {
  for (const { key, input, value } of sliders) {
    input.min = String(LIMITS[key].min);
    input.max = String(key === 'gap' ? widestGap(settings.size) : LIMITS[key].max);
    input.value = String(settings[key]);
    value.textContent = `${settings[key]}${UNITS[key] ?? ''}`;
    // Said by the slider itself; the number beside it is hidden from a screen reader, or it would be said twice.
    input.setAttribute('aria-valuetext', value.textContent);
  }
  selects.scaling.value = settings.scaling;
  selects.background.value = settings.background;
  selects.tabs.value = settings.tabs;
  selects.font.value = settings.font;
  selects.corners.value = settings.corners;
  selects.direction.value = settings.direction;
  // Only when it differs: writing it moves the caret to the end, under whoever is typing.
  if (text.value !== settings.text) text.value = settings.text;
  for (const set of optionSets) set.hidden = set.dataset.options !== settings.shape;
  form.querySelector<HTMLInputElement>(`input[name=shape][value=${settings.shape}]`)!.checked = true;
  shapeHint.textContent = SHAPES[settings.shape].description;
}

function say(words: string, problem = false): void {
  status.textContent = words;
  status.classList.toggle('problem', problem);
}

function draw(): void {
  mosaic = makeMosaic(picture, settings, sample);
  // Shown as an image, not as part of the page: thousands of tiles then cost the page one element.
  const url = URL.createObjectURL(new Blob([mosaic.svg], { type: 'image/svg+xml' }));
  URL.revokeObjectURL(shownUrl);
  shownUrl = url;
  preview.src = url;
  preview.alt = `The picture as a mosaic: ${SHAPES[settings.shape].name}, ${mosaic.across} tiles across.`;
  const fewer = mosaic.across < settings.across ? ` Held to ${mosaic.across} across, because the picture is tall.` : '';
  say(
    `${mosaic.tiles.toLocaleString('en')} tiles, ${Math.round(mosaic.width)} × ${Math.round(mosaic.height)} px.${fewer}`,
  );
}

let waiting = 0;
/** Once a frame at most, however fast a slider is dragged. */
function drawSoon(): void {
  cancelAnimationFrame(waiting);
  waiting = requestAnimationFrame(draw);
}

let linking = 0;
function change(wanted: Partial<Record<keyof Settings, unknown>>): void {
  settings = settle({ ...settings, ...wanted });
  showSettings();
  drawSoon();
  // A browser refuses an address that changes too often, so it is written once the user pauses.
  clearTimeout(linking);
  linking = window.setTimeout(() => history.replaceState(null, '', `#${toLink(settings)}`), 200);
}

let asked = 0;
async function use(chosen: File | undefined): Promise<void> {
  if (!chosen) return;
  const ask = ++asked;
  say(`Reading ${chosen.name}…`);
  try {
    const loaded = await loadPicture(chosen);
    // A bigger picture chosen first can finish last; only the latest one counts.
    if (ask !== asked) return;
    picture = loaded;
    sample = sampler(picture);
    draw();
  } catch (error) {
    if (ask !== asked) return;
    say(error instanceof UnreadablePicture ? error.message : 'Something went wrong reading that picture.', true);
    if (!(error instanceof UnreadablePicture)) console.error(error);
  }
}

form.addEventListener('submit', (event) => event.preventDefault());
form.addEventListener('input', (event) => {
  if (event.target === file) return;
  // A FormData also has the file in it, which settle has no name for and leaves out.
  change(Object.fromEntries(new FormData(form)));
});
file.addEventListener('change', () => {
  void use(file.files?.[0]);
  // So that choosing the same file again, once it has been edited, is still a change.
  file.value = '';
});
find('shuffle', HTMLButtonElement).addEventListener('click', () => {
  change({ seed: (settings.seed % LIMITS.seed.max) + 1 });
});
find('download', HTMLButtonElement).addEventListener('click', () => {
  // Drawn afresh, in case a change is still waiting for its frame.
  draw();
  const link = document.createElement('a');
  link.href = shownUrl;
  link.download = `imgsvg-${settings.shape}.svg`;
  link.click();
});
window.addEventListener('hashchange', () => {
  settings = fromLink(location.hash);
  showSettings();
  drawSoon();
});

const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;
window.addEventListener('dragover', (event) => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  drop.hidden = false;
});
window.addEventListener('dragleave', (event) => {
  // Leaving one element for another inside the page has somewhere it is going; leaving the window does not.
  if (!event.relatedTarget) drop.hidden = true;
});
window.addEventListener('drop', (event) => {
  drop.hidden = true;
  if (!hasFiles(event)) return;
  event.preventDefault();
  void use(event.dataTransfer?.files[0]);
});

showSettings();
draw();
