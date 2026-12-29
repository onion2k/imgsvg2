/** The page round the core: it passes the settings and the picture to the worker that draws, and shows the controls. */
import { greyPicture } from '../core/image';
import { pixelReader } from '../draw/footage';
import { measureMosaic } from '../core/mosaic';
import { fromLink, LIMITS, settle, toLink, type Settings } from '../core/settings';
import { SHAPES } from '../core/shapes';
import { isClip, openClip, type Clip } from './clip';
import { fillControls, type Changes } from './controls';
import { loadPicture, UnreadablePicture } from './load';
import type { Picture } from './messages';
import { canPreview, createPreview, type Preview } from './preview';
import { createRebuild, type Rebuild } from './rebuild';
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
const mosaic = find('mosaic', HTMLDivElement);
const frame = find('view', HTMLDivElement);
const status = find('status', HTMLParagraphElement);
const drop = find('drop', HTMLDivElement);
/** Two sets, one of them on show: in the header, or under the canvas where the screen is narrow. */
const zoomButtons = document.querySelectorAll<HTMLButtonElement>('[data-zoom]');
const zoomLevel = find('zoom-level', HTMLParagraphElement);

const CANNOT = 'This browser cannot draw the preview, so there is nothing to download.';
const FAILED = 'The preview could not be drawn. Reload the page to try again.';

/** Until there is a picture, the settings are shown on this. */
const grey = greyPicture();
let size: { readonly width: number; readonly height: number } = grey;
let loaded = false;
let settings: Settings = fromLink(location.hash);
/** Why there is no preview, once there is none. */
let broken: string | undefined;

const showControls = fillControls(form, change);
let preview: Preview | undefined;
let rebuild: Rebuild | undefined;
const view = createView(frame, mosaic, (scale, fitted) => {
  for (const button of zoomButtons) if (button.dataset.zoom === 'fit') button.ariaPressed = String(fitted);
  zoomLevel.textContent = `${Math.round(scale * 100)}%`;
  preview?.look();
});

/** Room left where a word will go, so that the words after it do not move while it is not yet known. */
type Gap = { readonly width: number };

function say(words: (string | Gap)[], problem = false): void {
  // Spaced apart by the style, and by a real space for whoever hears it.
  const parts = words.flatMap((part) => {
    const span = document.createElement('span');
    if (typeof part === 'string') span.textContent = part;
    else {
      span.style.display = 'inline-block';
      span.style.minWidth = `${part.width}px`;
    }
    return [span, ' '];
  });
  status.replaceChildren(...parts.slice(0, -1));
  status.classList.toggle('problem', problem);
}

function fileSize(bytes: number): string {
  return bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : `${(bytes / 1e6).toFixed(1)} MB`;
}

/** Numbers each drawing asked for, and the last one after which something else was said. */
let asked = 0;
let spoken = 0;
/** What is said of the mosaic on show. */
let counts: { drawing: number; tiles: number; pixels: string; held: string[] } | undefined;
let bytes: number | undefined;
/** The size of the file as it stands in the line, and how wide it was last. */
let sizeWord: HTMLElement | undefined;
let sizeWidth = 0;

function tell(): void {
  if (!counts) return;
  const { tiles, pixels, held } = counts;
  const known = bytes === undefined ? undefined : fileSize(bytes);
  const room = known ?? (sizeWidth ? { width: sizeWidth } : undefined);
  say([`${tiles.toLocaleString('en')} tiles`, pixels, ...(room === undefined ? [] : [room]), ...held]);
  sizeWord = room === undefined ? undefined : (status.children[2] as HTMLElement);
}

/** Takes out a size that is no longer the file's, and leaves its room. */
function forgetSize(): void {
  bytes = undefined;
  if (!sizeWord?.textContent) return;
  sizeWidth = sizeWord.offsetWidth;
  sizeWord.style.display = 'inline-block';
  sizeWord.style.minWidth = `${sizeWidth}px`;
  sizeWord.textContent = '';
}

/** How long changes must have rested before the file is written for its size. */
const RESTED = 200;
let sizing = 0;

const ORDINALS = ['second', 'third', 'fourth', 'fifth', 'sixth'];

function draw(): void {
  waiting = 0;
  const measured = measureMosaic(size, settings);
  const { name } = SHAPES[settings.shape];
  rebuild?.changed(settings.background === 'none', measured, settings.shape);
  const shown = rebuild?.shown ?? 0;
  mosaic.ariaLabel = loaded
    ? `The ${shown ? `${ORDINALS[shown - 1]} picture, made from the first one's tiles` : 'picture as a mosaic'}: ${name}, ${measured.across} tiles across.`
    : `The ${name} pattern in grey.`;
  // Sized at once, without waiting to be drawn.
  view.resize(measured);
  const drawing = ++asked;
  clearTimeout(sizing);
  if (broken) return;
  if (!loaded) say(['Shown in grey until there is a picture']);
  else forgetSize();
  const pixels = `${Math.round(measured.width)} × ${Math.round(measured.height)} px`;
  const held =
    measured.across < settings.across ? [`Held to ${measured.across} across, because the picture is tall`] : [];
  preview?.show(settings, measured, ({ tiles }) => {
    if (!loaded || drawing <= spoken) return;
    counts = { drawing, tiles, pixels, held };
    tell();
  });
  weigh();
}

/** Asks how large the file is, once changes have rested. */
function weigh(): void {
  clearTimeout(sizing);
  if (!loaded || !preview || broken) return;
  const drawing = asked;
  const shown = rebuild?.shown ?? 0;
  sizing = window.setTimeout(() => {
    const matched = shown ? rebuild!.matched(shown) : Promise.resolve(true);
    // Where it was not, something has changed, and that will be asked about in its turn.
    matched
      .then((done) => (done ? preview!.bytes(shown) : undefined))
      .then(
        (found) => {
          if (found === undefined || drawing !== asked || drawing <= spoken) return;
          bytes = found;
          tell();
          // The rest are seen to while nothing is asked for, so that there is less to wait for once it is played.
          rebuild?.matched().catch(() => {});
        },
        // Said already, by whatever turned it away.
        () => {},
      );
  }, RESTED);
}

/** The mosaic has other colours and all else as it was, so only its file is another. */
function recoloured(): void {
  asked++;
  forgetSize();
  weigh();
}

let waiting = 0;
/** Once a frame at most, however fast a slider is dragged. */
function drawSoon(): void {
  cancelAnimationFrame(waiting);
  waiting = requestAnimationFrame(draw);
}

/** Draws now what is waiting for its frame, for whoever is about to ask about it. */
function flush(): void {
  if (!waiting) return;
  cancelAnimationFrame(waiting);
  draw();
}

/** The same, whether or not anything waits. */
function flushNow(): void {
  cancelAnimationFrame(waiting);
  draw();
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

/** Words that are not about the mosaic, which what is heard of it later must not write over. */
function interrupt(words: string, problem = false): void {
  spoken = asked;
  counts = undefined;
  sizeWord = undefined;
  clearTimeout(sizing);
  say([words], problem);
}

function fail(words: string): void {
  broken = words;
  download.disabled = true;
  interrupt(words, true);
}

function give(picture: Picture): void {
  size = { width: picture.width, height: picture.height };
  preview?.picture(picture);
}

const pixels = pixelReader();
/** A clip as the picture that is its first frame. */
async function firstOf(clip: Clip): Promise<Omit<Awaited<ReturnType<typeof loadPicture>>, 'small'>> {
  const { width, height } = clip;
  return { pixels: pixels(await clip.still(0)), width, height };
}

let chosenLast = 0;
async function use(chosen: File | undefined): Promise<void> {
  if (!chosen) return;
  const ask = ++chosenLast;
  if (!broken) interrupt(`Reading ${chosen.name}…`);
  let clip: Clip | undefined;
  try {
    clip = isClip(chosen) ? await openClip(chosen) : undefined;
    const read = clip ? { ...(await firstOf(clip)), small: undefined } : await loadPicture(chosen);
    // A bigger picture chosen first can finish last; only the latest one counts.
    if (ask !== chosenLast) {
      clip?.close();
      return;
    }
    // Drawn from before this is done, so that nothing waiting draws the new picture as if it were the old.
    cancelAnimationFrame(waiting);
    give(read.pixels);
    loaded = true;
    if (rebuild) rebuild.ready(chosen, read.small, clip);
    else clip?.close();
    find('picture-name', HTMLElement).textContent = chosen.name;
    find('picture-size', HTMLElement).textContent = `${read.width} × ${read.height} px`;
    download.disabled = broken !== undefined;
    // What was used to choose it is about to go, and the keyboard would be left nowhere.
    if (empty.contains(document.activeElement)) file.focus();
    empty.hidden = true;
    view.fit();
    draw();
    if (broken) say([broken], true);
  } catch (error) {
    clip?.close();
    if (ask !== chosenLast) return;
    interrupt(error instanceof UnreadablePicture ? error.message : 'Something went wrong reading that file.', true);
    if (!(error instanceof UnreadablePicture)) console.error(error);
  }
}

function take(input: HTMLInputElement): void {
  void use(input.files?.[0]);
  // So that choosing the same file again, once it has been edited, is still a change.
  input.value = '';
}
for (const input of [file, firstFile]) input.addEventListener('change', () => take(input));
find('shuffle', HTMLButtonElement).addEventListener('click', () => {
  change({ seed: (settings.seed % LIMITS.seed.max) + 1 });
});
let saved = '';
/** Hands a file over. What was handed over last is let go of, which a browser has long done with. */
function save(parts: BlobPart, type: string, name: string): void {
  URL.revokeObjectURL(saved);
  saved = URL.createObjectURL(new Blob([parts], { type }));
  const link = document.createElement('a');
  link.href = saved;
  link.download = name;
  link.click();
}
download.addEventListener('click', () => {
  // A change still waiting for its frame is asked for first, so that the file is of the newest settings.
  flush();
  const shown = rebuild?.shown ?? 0;
  preview?.svg(shown).then(
    ({ svg, shape }) =>
      save(svg, 'image/svg+xml', `imgsvg-${shape}${shown ? '-rebuilt' : ''}${shown > 1 ? `-${shown + 1}` : ''}.svg`),
    () => {},
  );
});
for (const button of zoomButtons) {
  button.addEventListener('click', () => {
    if (button.dataset.zoom === 'fit') view.fit();
    else view.zoom(button.dataset.zoom === 'in');
  });
}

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

frame.addEventListener('scroll', () => preview?.look(), { passive: true });

if (canPreview()) {
  const wanted = new URLSearchParams(location.search).get('draw');
  preview = createPreview({
    canvas: find('preview', HTMLCanvasElement),
    mosaic,
    force: wanted === 'webgl' || wanted === 'canvas' ? wanted : undefined,
    failed: (message) => {
      console.error(message);
      fail(FAILED);
    },
  });
  rebuild = createRebuild(find('rebuild', HTMLFieldSetElement), find('pictures', HTMLDivElement), {
    preview,
    mosaic,
    redraw: drawSoon,
    flush,
    recoloured,
    still(pixels) {
      give(pixels);
      flushNow();
    },
    save,
    open: (chosen) => void use(chosen),
  });
} else fail(CANNOT);

const nextFrame = () => new Promise(requestAnimationFrame);
const reach = (): Preview => {
  if (!preview) throw new Error(CANNOT);
  return preview;
};
window.imgsvg = {
  async drawn() {
    do {
      // Sizes that have changed are heard of as a frame is made.
      await nextFrame();
      await nextFrame();
      await rebuild?.settled();
      flush();
      await reach().drawn();
      // Sooner than it would be, which waits for changes to rest.
      if (rebuild?.shown) await rebuild.matched(rebuild.shown);
      // What has been drawn is on the screen a frame or two later.
      await nextFrame();
      await nextFrame();
    } while (waiting);
  },
  async svg() {
    flush();
    return (await reach().svg(rebuild?.shown ?? 0)).svg;
  },
  pixels(scale) {
    flush();
    return reach().pixels(scale);
  },
  async rebuild(moment) {
    flush();
    await rebuild!.matched();
    rebuild!.hold(moment);
    await reach().drawn();
  },
  async hold(seconds) {
    flush();
    await rebuild!.matched();
    await rebuild!.holdAt(seconds);
    await reach().drawn();
  },
  async film() {
    flush();
    return (await rebuild!.film()).bytes;
  },
  renderer: () => preview?.renderer(),
  lost: () => preview?.lost() ?? false,
  loseContext(restoreAfter) {
    flush();
    return reach().loseContext(restoreAfter);
  },
};

showControls(settings);
// The settings are shown on the grey picture until there is one of the user's.
give({ width: grey.width, height: grey.height, data: new Uint8ClampedArray(grey.data) });
draw();
// The kept pictures wait for the page to be drawn, or a great one would hold it up. What went wrong is said already.
const shelve = () => rebuild?.shelve();
void preview?.drawn().then(shelve, shelve);
document.addEventListener('visibilitychange', () => {
  // Another tab may have kept something meanwhile.
  if (!document.hidden) shelve();
});
// On a slow connection a picture can be chosen before this has come to hear of it.
for (const input of [file, firstFile]) take(input);
