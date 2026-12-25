import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  EFFECT_PICTURES,
  effectPicturePath,
  isRoomEvent,
  itemPicturePath,
  type CareCategory,
  type EffectPicture,
  type Item,
} from '@miu/shared';
import { PICTURE_MARGIN, PICTURE_SIZE } from './clip-standard.js';
import { ffmpegPath, runTool, type FfmpegBinaries } from './ffmpeg.js';
import { parseHexColor, renderPlaceholderArt, type PlaceholderArt, type Rgb } from './placeholder-art.js';

export interface ItemPictureOptions extends FfmpegBinaries {
  /** The item catalog (config/items.json); room events have no picture. */
  items: readonly Item[];
  /** Folder the picture paths are relative to (the repo root). */
  rootDir: string;
  /** Called after each picture is written, with its path. */
  onPicture?: (path: string) => void;
}

/** A care item and the path of its picture. */
export interface ExpectedItemPicture {
  item: Item & { category: CareCategory };
  path: string;
}

/** Every picture the item catalog needs: one per food, toy and grooming item, in catalog order. */
export function expectedItemPictures(items: readonly Item[]): ExpectedItemPicture[] {
  return items.flatMap((item) => (isRoomEvent(item) ? [] : [{ item, path: itemPicturePath(item.id) }]));
}

/** An effect picture and its path. */
export interface ExpectedEffectPicture {
  name: EffectPicture;
  path: string;
}

/** Every room-event effect picture, in the order of `EFFECT_PICTURES`. */
export function expectedEffectPictures(): ExpectedEffectPicture[] {
  return EFFECT_PICTURES.map((name) => ({ name, path: effectPicturePath(name) }));
}

/** Side of a placeholder's art: the picture less its margin on each side. */
function pictureArtSize(): number {
  return Math.round(PICTURE_SIZE * (1 - 2 * PICTURE_MARGIN));
}

/** Placeholder circle colours by category, so food, toys and grooming look different at a glance. */
const CATEGORY_COLORS: Record<CareCategory, string> = {
  food: '#FDBA74',
  toy: '#93C5FD',
  grooming: '#F9A8D4',
};

/**
 * Writes a placeholder picture for every food, toy and grooming item: a
 * coloured circle with the item's Vietnamese name on a transparent 512×512
 * PNG, at `assets/items/<itemId>.png` under `rootDir`. Returns the paths written.
 */
export async function generateItemPictures(options: ItemPictureOptions): Promise<string[]> {
  const size = pictureArtSize();
  return writePictures(
    expectedItemPictures(options.items).map(({ item, path }) => ({
      path,
      art: renderPlaceholderArt({ size, color: parseHexColor(CATEGORY_COLORS[item.category]), name: item.name }),
    })),
    options,
  );
}

export interface EffectPictureOptions extends FfmpegBinaries {
  /** Folder the picture paths are relative to (the repo root). */
  rootDir: string;
  /** Called after each picture is written, with its path. */
  onPicture?: (path: string) => void;
}

/**
 * Writes a placeholder for every room-event effect picture (a fish, a few
 * confetti pieces) on a transparent 512×512 PNG at `assets/effects/<name>.png`
 * under `rootDir`. Returns the paths written.
 */
export async function generateEffectPictures(options: EffectPictureOptions): Promise<string[]> {
  const size = pictureArtSize();
  return writePictures(
    expectedEffectPictures().map(({ name, path }) => ({ path, art: renderEffectArt(name, size) })),
    options,
  );
}

/** Writes each picture centred on a transparent 512×512 PNG; returns the paths written. */
async function writePictures(
  pictures: { path: string; art: PlaceholderArt }[],
  options: FfmpegBinaries & { rootDir: string; onPicture?: (path: string) => void },
): Promise<string[]> {
  const workDir = mkdtempSync(join(tmpdir(), 'miu-studio-pictures-'));
  const written: string[] = [];
  try {
    for (const [index, { path, art }] of pictures.entries()) {
      const artFile = join(workDir, `${index}.rgba`);
      writeFileSync(artFile, art.rgba);
      const output = join(options.rootDir, path);
      mkdirSync(dirname(output), { recursive: true });
      await runTool(ffmpegPath(options), [
        ...['-hide_banner', '-loglevel', 'error', '-y'],
        ...['-f', 'rawvideo', '-pixel_format', 'rgba', '-video_size', `${art.size}x${art.size}`, '-i', artFile],
        // Centred on a transparent square: the margin stays see-through.
        ...['-vf', `pad=${PICTURE_SIZE}:${PICTURE_SIZE}:(ow-iw)/2:(oh-ih)/2:color=black@0`],
        ...['-frames:v', '1', '-pix_fmt', 'rgba', '-update', '1', output],
      ]);
      written.push(path);
      options.onPicture?.(path);
    }
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
  return written;
}

/** A shape of a placeholder effect picture: its colour where `inside(x, y)` holds, x and y in 0–1. */
interface Shape {
  color: Rgb;
  inside: (x: number, y: number) => boolean;
}

/** A rectangle centred on (cx, cy), `w` × `h`, turned by `turn` radians. */
function rect(color: string, cx: number, cy: number, w: number, h: number, turn: number): Shape {
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  return {
    color: parseHexColor(color),
    inside: (x, y) => {
      const dx = x - cx;
      const dy = y - cy;
      return Math.abs(dx * cos + dy * sin) <= w / 2 && Math.abs(-dx * sin + dy * cos) <= h / 2;
    },
  };
}

/** Placeholder shapes of each effect picture: a fish facing right, a handful of confetti pieces. */
const EFFECT_SHAPES: Record<EffectPicture, Shape[]> = {
  fish: [
    // Tail, body, eye: later shapes paint over earlier ones.
    { color: parseHexColor('#38BDF8'), inside: (x, y) => x >= 0.02 && x <= 0.3 && Math.abs(y - 0.5) <= (0.3 - x) * 1.2 },
    { color: parseHexColor('#7DD3FC'), inside: (x, y) => ((x - 0.56) / 0.42) ** 2 + ((y - 0.5) / 0.26) ** 2 <= 1 },
    { color: parseHexColor('#0F172A'), inside: (x, y) => Math.hypot(x - 0.8, y - 0.44) <= 0.04 },
  ],
  confetti: [
    rect('#F472B6', 0.5, 0.5, 0.36, 0.16, 0.5),
    rect('#FACC15', 0.2, 0.22, 0.26, 0.1, -0.7),
    rect('#4ADE80', 0.8, 0.25, 0.24, 0.1, 1.1),
    rect('#60A5FA', 0.22, 0.8, 0.26, 0.1, 0.3),
    rect('#FB923C', 0.78, 0.78, 0.24, 0.1, -1.2),
  ],
};

/** A placeholder effect picture: its shapes on a transparent square. */
function renderEffectArt(name: EffectPicture, size: number): PlaceholderArt {
  const shapes = EFFECT_SHAPES[name];
  const rgba = new Uint8Array(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const x = (px + 0.5) / size;
      const y = (py + 0.5) / size;
      const shape = shapes.findLast((s) => s.inside(x, y));
      if (shape) rgba.set([...shape.color, 255], (py * size + px) * 4);
    }
  }
  return { size, rgba };
}
