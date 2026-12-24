import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { isRoomEvent, itemPicturePath, type CareCategory, type Item } from '@miu/shared';
import { ITEM_PICTURE_MARGIN, ITEM_PICTURE_SIZE } from './clip-standard.js';
import { ffmpegPath, runTool, type FfmpegBinaries } from './ffmpeg.js';
import { parseHexColor, renderPlaceholderArt } from './placeholder-art.js';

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
  const workDir = mkdtempSync(join(tmpdir(), 'miu-studio-items-'));
  const written: string[] = [];
  try {
    for (const { item, path } of expectedItemPictures(options.items)) {
      const art = renderPlaceholderArt({
        size: Math.round(ITEM_PICTURE_SIZE * (1 - 2 * ITEM_PICTURE_MARGIN)),
        color: parseHexColor(CATEGORY_COLORS[item.category]),
        name: item.name,
      });
      const artFile = join(workDir, `${item.id}.rgba`);
      writeFileSync(artFile, art.rgba);
      const output = join(options.rootDir, path);
      mkdirSync(dirname(output), { recursive: true });
      await runTool(ffmpegPath(options), [
        ...['-hide_banner', '-loglevel', 'error', '-y'],
        ...['-f', 'rawvideo', '-pixel_format', 'rgba', '-video_size', `${art.size}x${art.size}`, '-i', artFile],
        // Centred on a transparent square: the margin stays see-through.
        ...['-vf', `pad=${ITEM_PICTURE_SIZE}:${ITEM_PICTURE_SIZE}:(ow-iw)/2:(oh-ih)/2:color=black@0`],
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
