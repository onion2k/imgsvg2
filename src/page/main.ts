/** The page round the core: it passes the settings and the picture in, and shows what comes back. */
import { greyPicture, sampler } from '../core/image';
import { makeMosaic, type Mosaic } from '../core/mosaic';
import { fromLink, LIMITS, settle, toLink, type Settings } from '../core/settings';
import { SHAPES } from '../core/shapes';
import { fillControls, type Changes } from './controls';
import { loadPicture, UnreadablePicture } from './load';
import { createView } from './view';

function find<T extends HTMLElement>(id: string, kind: new () => T): T {
  const element = document.getElementById(id);
  if (!(element instanceof kind)) throw new Error(`The page has no ${kind.name} called ${id}.`);
  return element;
}

const form = find('controls', HTMLFormElement);
const file = find('file', HTMLInputElement);
const firstFile = find('first-file', HTMLInputElement);
const empty = find('empty', HTMLDivElement);
const download = find('download', HTMLButtonElement);
const preview = find('mosaic', HTMLImageElement);
const status = find('status', HTMLParagraphElement);
const drop = find('drop', HTMLDivElement);
const zoomFit = find('zoom-fit', HTMLButtonElement);
const zoomLevel = find('zoom-level', HTMLParagraphElement);

/** Until there is a picture, the settings are shown on this. */
let picture = greyPicture();
let sample = sampler(picture);
let loaded = false;
let settings: Settings = fromLink(location.hash);
let mosaic: Mosaic | undefined;
let shownUrl = '';

const showControls = fillControls(form, change);
const view = createView(find('view', HTMLDivElement), preview, (scale, fitted) => {
  zoomFit.ariaPressed = String(fitted);
  zoomLevel.textContent = `${Math.round(scale * 100)}%`;
});

function say(words: string[], problem = false): void {
  // Spaced apart by the style, and by a real space for whoever hears it.
  const parts = words.flatMap((part) => {
    const span = document.createElement('span');
    span.textContent = part;
    return [span, ' '];
  });
  status.replaceChildren(...parts.slice(0, -1));
  status.classList.toggle('problem', problem);
}

function fileSize(bytes: number): string {
  return bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : `${(bytes / 1e6).toFixed(1)} MB`;
}

function draw(): void {
  mosaic = makeMosaic(picture, settings, sample);
  // Shown as an image, not as part of the page: thousands of tiles then cost the page one element.
  const blob = new Blob([mosaic.svg], { type: 'image/svg+xml' });
  const url = URL.createObjectURL(blob);
  URL.revokeObjectURL(shownUrl);
  shownUrl = url;
  preview.src = url;
  view.resize(mosaic);
  const { name } = SHAPES[settings.shape];
  if (!loaded) {
    preview.alt = `The ${name} pattern in grey.`;
    say(['Shown in grey until there is a picture']);
    return;
  }
  preview.alt = `The picture as a mosaic: ${name}, ${mosaic.across} tiles across.`;
  say([
    `${mosaic.tiles.toLocaleString('en')} tiles`,
    `${Math.round(mosaic.width)} × ${Math.round(mosaic.height)} px`,
    fileSize(blob.size),
    ...(mosaic.across < settings.across ? [`Held to ${mosaic.across} across, because the picture is tall`] : []),
  ]);
}

let waiting = 0;
/** Once a frame at most, however fast a slider is dragged. */
function drawSoon(): void {
  cancelAnimationFrame(waiting);
  waiting = requestAnimationFrame(draw);
}

let linking = 0;
function change(wanted: Changes): void {
  const next = settle({ ...settings, ...wanted });
  const same = toLink(next) === toLink(settings);
  settings = next;
  showControls(settings);
  if (same) return;
  drawSoon();
  // A browser refuses an address that changes too often, so it is written once the user pauses.
  clearTimeout(linking);
  linking = window.setTimeout(() => history.replaceState(null, '', `#${toLink(settings)}`), 200);
}

let asked = 0;
async function use(chosen: File | undefined): Promise<void> {
  if (!chosen) return;
  const ask = ++asked;
  say([`Reading ${chosen.name}…`]);
  try {
    const read = await loadPicture(chosen);
    // A bigger picture chosen first can finish last; only the latest one counts.
    if (ask !== asked) return;
    picture = read.pixels;
    sample = sampler(picture);
    loaded = true;
    find('picture-name', HTMLElement).textContent = chosen.name;
    find('picture-size', HTMLElement).textContent = `${read.width} × ${read.height} px`;
    download.disabled = false;
    // What was used to choose it is about to go, and the keyboard would be left nowhere.
    if (empty.contains(document.activeElement)) file.focus();
    empty.hidden = true;
    view.fit();
    draw();
  } catch (error) {
    if (ask !== asked) return;
    say([error instanceof UnreadablePicture ? error.message : 'Something went wrong reading that picture.'], true);
    if (!(error instanceof UnreadablePicture)) console.error(error);
  }
}

for (const input of [file, firstFile]) {
  input.addEventListener('change', () => {
    void use(input.files?.[0]);
    // So that choosing the same file again, once it has been edited, is still a change.
    input.value = '';
  });
}
find('shuffle', HTMLButtonElement).addEventListener('click', () => {
  change({ seed: (settings.seed % LIMITS.seed.max) + 1 });
});
download.addEventListener('click', () => {
  // Drawn afresh, in case a change is still waiting for its frame.
  draw();
  const link = document.createElement('a');
  link.href = shownUrl;
  link.download = `imgsvg-${settings.shape}.svg`;
  link.click();
});
zoomFit.addEventListener('click', () => view.fit());
find('zoom-in', HTMLButtonElement).addEventListener('click', () => view.zoom(true));
find('zoom-out', HTMLButtonElement).addEventListener('click', () => view.zoom(false));

// On a narrow screen one panel shows at a time; on a wide one they all do, and these buttons are not there.
const panelButtons = form.querySelectorAll<HTMLButtonElement>('[data-show]');
for (const button of panelButtons) {
  button.addEventListener('click', () => {
    form.dataset.panel = button.dataset.show;
    for (const other of panelButtons) other.ariaPressed = String(other === button);
  });
}

window.addEventListener('hashchange', () => {
  settings = fromLink(location.hash);
  showControls(settings);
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

showControls(settings);
draw();
