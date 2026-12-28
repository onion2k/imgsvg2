/** Colours by how they look: how far apart two of these are is close to how unlike they seem. */

const linear = (value: number): number => {
  const part = value / 255;
  return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
};
const bent = (part: number): number => (part > 0.008856 ? Math.cbrt(part) : 7.787 * part + 16 / 116);

/** By level, as this is asked of every tile. */
const LINEAR = Float64Array.from({ length: 256 }, (_, value) => linear(value));

/** CIE Lab: lightness from 0 to 100, then green to red and blue to yellow, each with grey at nought. Of whole levels, 0 to 255. */
export function toLab(red: number, green: number, blue: number): [l: number, a: number, b: number] {
  const [r, g, b] = [LINEAR[red]!, LINEAR[green]!, LINEAR[blue]!];
  const x = bent((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505);
  const y = bent(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = bent((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

const straight = (part: number): number => (part ** 3 > 0.008856 ? part ** 3 : (part - 16 / 116) / 7.787);
const level = (part: number): number =>
  Math.round(255 * Math.min(1, Math.max(0, part <= 0.0031308 ? 12.92 * part : 1.055 * part ** (1 / 2.4) - 0.055)));

/** The whole levels of red, green and blue that look like this, or the nearest a screen has, channel by channel. */
export function toRgb(l: number, a: number, b: number): [red: number, green: number, blue: number] {
  const middle = (l + 16) / 116;
  const x = 0.9505 * straight(middle + a / 500);
  const y = straight(middle);
  const z = 1.089 * straight(middle - b / 200);
  return [
    level(3.2406 * x - 1.5372 * y - 0.4986 * z),
    level(-0.9689 * x + 1.8758 * y + 0.0415 * z),
    level(0.0557 * x - 0.204 * y + 1.057 * z),
  ];
}
