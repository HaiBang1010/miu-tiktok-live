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

/**
 * The placeholder cat: a lighter circle in the team colour with the cat's name
 * and the clip state written on it, as a square RGBA image.
 */
export function renderPlaceholderArt(options: {
  size: number;
  color: Rgb;
  name: string;
  label: string;
}): PlaceholderArt {
  const { size, color } = options;
  const rgba = new Uint8Array(size * size * 4);
  const radius = size / 2;

  // Circle with a one-pixel soft edge.
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const distance = Math.hypot(x + 0.5 - radius, y + 0.5 - radius);
      const coverage = Math.min(1, Math.max(0, radius - distance));
      const i = (y * size + x) * 4;
      rgba.set([...color, Math.round(coverage * 255)], i);
    }
  }

  // Name above the centre, state label below it, each scaled to fit the circle.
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
  stamp(renderText(options.name), textWidth, Math.max(1, Math.round(unit * 1.4)), size * 0.4);
  stamp(renderText(options.label), textWidth * 0.75, Math.max(1, Math.round(unit)), size * 0.66);

  return { size, rgba };
}
