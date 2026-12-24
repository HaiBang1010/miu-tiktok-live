import { renderText, type TextBitmap } from './bitmap-font.js';

export type Rgb = [number, number, number];

export function parseHexColor(hex: string): Rgb {
  const value = Number.parseInt(hex.replace('#', ''), 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

/** Mixes a colour towards white by `amount` (0 keeps it, 1 is white). */
export function lighten([r, g, b]: Rgb, amount: number): Rgb {
  const mix = (c: number) => Math.round(c + (255 - c) * amount);
  return [mix(r), mix(g), mix(b)];
}

export interface PlaceholderArt {
  size: number;
  /** RGBA bytes, row by row: the raw input ffmpeg reads with `-f rawvideo -pixel_format rgba`. */
  rgba: Uint8Array;
}

const TEXT_COLOR: Rgb = [24, 24, 27];

/** The colour at `t` (0–1) along evenly spaced gradient stops. */
function gradientAt(stops: readonly Rgb[], t: number): Rgb {
  if (stops.length === 1 || !stops[0]) return stops[0] ?? [0, 0, 0];
  const position = Math.min(1, Math.max(0, t)) * (stops.length - 1);
  const index = Math.min(stops.length - 2, Math.floor(position));
  const from = stops[index] ?? stops[0];
  const to = stops[index + 1] ?? from;
  const mix = position - index;
  return [0, 1, 2].map((c) => Math.round(from[c]! + (to[c]! - from[c]!) * mix)) as Rgb;
}

/**
 * The placeholder cat: a lighter circle in the team colour with the cat's name
 * and the clip state written on it, as a square RGBA image. `ring` draws a
 * band round the circle in the outfit's border colours (going round the circle
 * for a gradient), and `outfitLabel` adds a third line, so outfits look different.
 */
export function renderPlaceholderArt(options: {
  size: number;
  color: Rgb;
  name: string;
  /** A second, smaller line under the name; none on an item picture. */
  label?: string;
  ring?: readonly Rgb[];
  outfitLabel?: string;
}): PlaceholderArt {
  const { size, color, ring } = options;
  const rgba = new Uint8Array(size * size * 4);
  const radius = size / 2;
  const ringWidth = Math.max(2, size * 0.09);

  // Circle with a one-pixel soft edge, its outer band in the ring colours.
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - radius;
      const dy = y + 0.5 - radius;
      const distance = Math.hypot(dx, dy);
      const coverage = Math.min(1, Math.max(0, radius - distance));
      const inRing = ring && ring.length > 0 && distance >= radius - ringWidth;
      const pixel = inRing ? gradientAt(ring, (Math.atan2(dy, dx) + Math.PI) / (2 * Math.PI)) : color;
      const i = (y * size + x) * 4;
      rgba.set([...pixel, Math.round(coverage * 255)], i);
    }
  }

  // Name above the centre (in the centre with no label), label below it, each scaled to fit the circle.
  const stamp = (text: TextBitmap, maxWidth: number, maxScale: number, centerY: number) => {
    const scale = Math.max(1, Math.min(maxScale, Math.floor(maxWidth / Math.max(1, text.width))));
    const left = Math.round((size - text.width * scale) / 2);
    const top = Math.round(centerY - (text.height * scale) / 2);
    text.pixels.forEach((row, ty) =>
      row.forEach((on, tx) => {
        if (!on) return;
        for (let dy = 0; dy < scale; dy++) {
          for (let dx = 0; dx < scale; dx++) {
            const x = left + tx * scale + dx;
            const y = top + ty * scale + dy;
            if (x < 0 || y < 0 || x >= size || y >= size) continue;
            rgba.set([...TEXT_COLOR, 255], (y * size + x) * 4);
          }
        }
      }),
    );
  };
  const textWidth = size * 0.8;
  const unit = size / 60;
  const { outfitLabel } = options;
  // With an outfit line the three lines move up to stay inside the ring.
  const [nameY, labelY] = outfitLabel ? [0.34, 0.56] : options.label === undefined ? [0.5, 0] : [0.4, 0.66];
  stamp(renderText(options.name), textWidth, Math.max(1, Math.round(unit * 1.4)), size * nameY);
  if (options.label !== undefined) {
    stamp(renderText(options.label), textWidth * 0.75, Math.max(1, Math.round(unit)), size * labelY);
  }
  if (outfitLabel) {
    stamp(renderText(outfitLabel), textWidth * 0.6, Math.max(1, Math.round(unit * 0.8)), size * 0.75);
  }

  return { size, rgba };
}
