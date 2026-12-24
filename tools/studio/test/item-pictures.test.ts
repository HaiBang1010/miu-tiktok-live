import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Item } from '@miu/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readGiftCatalog } from '@miu/shared/config-files';
import { unsupportedChars } from '../src/bitmap-font.js';
import { checkPictures, checkSummary } from '../src/check.js';
import { generateEffectPictures, generateItemPictures } from '../src/item-pictures.js';
import { ROOT_DIR } from '../src/root-dir.js';

/** One item of each care category, and a room event, which has no picture. */
const items: Item[] = [
  { id: 'food-salmon', category: 'food', tier: 3, name: 'cá hồi' },
  { id: 'toy-yarn', category: 'toy', tier: 1, name: 'cuộn len' },
  { id: 'grooming-spa', category: 'grooming', tier: 4, name: 'spa' },
  { id: 'room-disco', category: 'roomEvent', name: 'Disco', effect: 'disco' },
];

describe('item pictures', () => {
  let rootDir: string;

  beforeAll(() => {
    rootDir = mkdtempSync(join(tmpdir(), 'miu-studio-items-'));
  });
  afterAll(() => rmSync(rootDir, { recursive: true, force: true }));

  it('writes a transparent 512×512 placeholder picture for every food, toy and grooming item, named by item id', async () => {
    const written = await generateItemPictures({ items, rootDir });

    expect(written).toEqual([
      'assets/items/food-salmon.png',
      'assets/items/toy-yarn.png',
      'assets/items/grooming-spa.png',
    ]);
    for (const path of written) {
      const picture = readRgba(join(rootDir, path));
      expect(picture.size, path).toEqual({ width: 512, height: 512 });
      // Transparent in the corner, an opaque circle in the middle.
      expect(picture.alphaAt(0, 0), path).toBe(0);
      expect(picture.alphaAt(256, 256), path).toBe(255);
    }
  });

  it('passes the picture check on the pictures it generated', async () => {
    await generateItemPictures({ items, rootDir });
    await generateEffectPictures({ rootDir });

    // Three item pictures and the two effect pictures (fish, confetti).
    expect(await checkPictures({ items, rootDir })).toEqual({ checked: 5, failures: [] });
  });

  it('reports a missing picture, a wrong size and a picture without transparency in one run, with a failing exit code', async () => {
    await generateItemPictures({ items, rootDir });
    await generateEffectPictures({ rootDir });
    rmSync(join(rootDir, 'assets/items/food-salmon.png'));
    writeTestPicture(join(rootDir, 'assets/items/toy-yarn.png'), { size: 256, alpha: true });
    writeTestPicture(join(rootDir, 'assets/items/grooming-spa.png'), { size: 512, alpha: false });

    const pictures = await checkPictures({ items, rootDir });

    expect(pictures).toEqual({
      checked: 5,
      failures: [
        { path: 'assets/items/food-salmon.png', problem: 'missing', detail: 'file not found' },
        { path: 'assets/items/toy-yarn.png', problem: 'size', detail: '256×256, expected 512×512' },
        { path: 'assets/items/grooming-spa.png', problem: 'alpha', detail: 'rgb24 has no alpha channel' },
      ],
    });
    const summary = checkSummary({ clips: { checked: 10, failures: [] }, pictures });
    expect(summary.exitCode).toBe(1);
    expect(summary.lines).toEqual([
      '  ✗ assets/items/food-salmon.png: missing (file not found)',
      '  ✗ assets/items/toy-yarn.png: size (256×256, expected 512×512)',
      '  ✗ assets/items/grooming-spa.png: alpha (rgb24 has no alpha channel)',
      '3 problem(s) in 10 clips and 5 pictures.',
    ]);
  });

  it('reports a picture that is not a PNG', async () => {
    await generateItemPictures({ items, rootDir });
    await generateEffectPictures({ rootDir });
    execFileSync(process.env.FFMPEG_PATH ?? 'ffmpeg', [
      ...['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=red:s=512x512'],
      ...['-frames:v', '1', '-f', 'image2', '-c:v', 'mjpeg', join(rootDir, 'assets/items/toy-yarn.png')],
    ]);

    const report = await checkPictures({ items, rootDir });

    expect(report.failures).toEqual([
      { path: 'assets/items/toy-yarn.png', problem: 'format', detail: 'mjpeg, expected png' },
    ]);
  });

  it('passes with a zero exit code when every clip and picture passes', () => {
    expect(checkSummary({ clips: { checked: 10, failures: [] }, pictures: { checked: 5, failures: [] } })).toEqual({
      exitCode: 0,
      lines: ['All 10 clips and 5 pictures pass.'],
    });
  });
});

describe('effect pictures', () => {
  let rootDir: string;

  beforeAll(() => {
    rootDir = mkdtempSync(join(tmpdir(), 'miu-studio-effects-'));
  });
  afterAll(() => rmSync(rootDir, { recursive: true, force: true }));

  it('writes a transparent 512×512 placeholder for every room-event effect picture, named by what it shows', async () => {
    const written = await generateEffectPictures({ rootDir });

    expect(written).toEqual(['assets/effects/fish.png', 'assets/effects/confetti.png']);
    for (const path of written) {
      const picture = readRgba(join(rootDir, path));
      expect(picture.size, path).toEqual({ width: 512, height: 512 });
      expect(picture.alphaAt(0, 0), path).toBe(0);
      expect(picture.alphaAt(256, 256), path).toBe(255);
    }
  });

  it('reports a missing effect picture with a failing exit code', async () => {
    await generateItemPictures({ items, rootDir });
    await generateEffectPictures({ rootDir });
    rmSync(join(rootDir, 'assets/effects/confetti.png'));

    const pictures = await checkPictures({ items, rootDir });

    expect(pictures).toEqual({
      checked: 5,
      failures: [{ path: 'assets/effects/confetti.png', problem: 'missing', detail: 'file not found' }],
    });
    expect(checkSummary({ clips: { checked: 10, failures: [] }, pictures }).exitCode).toBe(1);
  });
});

describe('item picture names', () => {
  it('draw with the bitmap font for every item in the shipped catalog, diacritics included', () => {
    for (const { name } of readGiftCatalog(ROOT_DIR).items) expect(unsupportedChars(name), name).toEqual([]);
  });
});

/** A picture decoded to RGBA by ffmpeg, independent of the checker. */
function readRgba(file: string) {
  const probe = execFileSync(process.env.FFPROBE_PATH ?? 'ffprobe', [
    ...['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file],
  ])
    .toString()
    .trim()
    .split(',')
    .map(Number);
  const [width = 0, height = 0] = probe;
  const rgba = execFileSync(process.env.FFMPEG_PATH ?? 'ffmpeg', [
    ...['-hide_banner', '-loglevel', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'],
  ]);
  return {
    size: { width, height },
    alphaAt: (x: number, y: number) => rgba[(y * width + x) * 4 + 3],
  };
}

/** A plain PNG standing in for a badly exported picture. */
function writeTestPicture(file: string, { size, alpha }: { size: number; alpha: boolean }) {
  execFileSync(process.env.FFMPEG_PATH ?? 'ffmpeg', [
    ...['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=red:s=${size}x${size}`],
    ...['-frames:v', '1', '-pix_fmt', alpha ? 'rgba' : 'rgb24', file],
  ]);
}
