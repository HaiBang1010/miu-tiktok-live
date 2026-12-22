import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CatManifestEntry } from '@miu/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { vi } from '@miu/shared/i18n/vi';
import { checkClips } from '../src/check.js';
import { unsupportedChars } from '../src/bitmap-font.js';
import { generatePlaceholders } from '../src/placeholders.js';

/** One cat, the default outfit, two states and its level-up clip: three clips. */
const tinyManifest: CatManifestEntry[] = [
  {
    id: 2,
    name: 'Miu Xám',
    color: '#64748B',
    outfits: [{ id: 'default', tier: 0 }],
    states: ['idle', 'dance'],
    levelup: 'assets/cats/2/levelup.webm',
  },
];

/** Small and short so real ffmpeg runs stay fast. */
const clipFormat = { size: 96, fps: 30, durationSeconds: 0.4, levelUpClipSeconds: 0.6 };
const checkFormat = { size: 96, fps: 30, levelUpClipSeconds: 0.6 };

describe('placeholder generator', () => {
  let rootDir: string;

  beforeAll(() => {
    rootDir = mkdtempSync(join(tmpdir(), 'miu-studio-'));
  });
  afterAll(() => rmSync(rootDir, { recursive: true, force: true }));

  it('writes one clip per outfit and state plus the level-up clip, at the manifest paths', async () => {
    const written = await generatePlaceholders({ cats: tinyManifest, rootDir, ...clipFormat });

    expect(written).toEqual([
      'assets/cats/2/default/idle.webm',
      'assets/cats/2/default/dance.webm',
      'assets/cats/2/levelup.webm',
    ]);
    for (const path of written) {
      const file = join(rootDir, path);
      expect(existsSync(file), path).toBe(true);
      expect(statSync(file).size, path).toBeGreaterThan(0);
    }
  });

  it('passes the clip check on the clips it generated', async () => {
    await generatePlaceholders({ cats: tinyManifest, rootDir, ...clipFormat });

    const report = await checkClips({ cats: tinyManifest, rootDir, ...checkFormat });

    expect(report).toEqual({ checked: 3, failures: [] });
  });

  it('reports a missing clip, a wrong size and a wrong frame rate, all in one report', async () => {
    await generatePlaceholders({ cats: tinyManifest, rootDir, ...clipFormat });
    rmSync(join(rootDir, 'assets/cats/2/default/idle.webm'));
    writeTestClip(join(rootDir, 'assets/cats/2/default/dance.webm'), { size: 64, fps: 30 });
    writeTestClip(join(rootDir, 'assets/cats/2/levelup.webm'), { size: 96, fps: 25, seconds: 0.6 });

    const report = await checkClips({ cats: tinyManifest, rootDir, ...checkFormat });

    expect(report.checked).toBe(3);
    expect(report.failures).toEqual([
      { path: 'assets/cats/2/default/idle.webm', problem: 'missing', detail: 'file not found' },
      { path: 'assets/cats/2/default/dance.webm', problem: 'size', detail: '64×64, expected 96×96' },
      { path: 'assets/cats/2/levelup.webm', problem: 'fps', detail: '25fps, expected 30fps' },
    ]);
  });

  it('reports a clip with both a wrong size and a wrong frame rate twice', async () => {
    await generatePlaceholders({ cats: tinyManifest, rootDir, ...clipFormat });
    writeTestClip(join(rootDir, 'assets/cats/2/levelup.webm'), { size: 64, fps: 24, seconds: 0.6 });

    const report = await checkClips({ cats: tinyManifest, rootDir, ...checkFormat });

    expect(report.failures.map((f) => f.problem)).toEqual(['size', 'fps']);
  });

  it('makes the level-up clip as long as the configured level-up clip length', async () => {
    await generatePlaceholders({ cats: tinyManifest, rootDir, ...clipFormat });

    expect(clipSeconds(join(rootDir, 'assets/cats/2/levelup.webm'))).toBeCloseTo(0.6, 1);
    expect(clipSeconds(join(rootDir, 'assets/cats/2/default/idle.webm'))).toBeCloseTo(0.4, 1);
  });

  it('reports a level-up clip whose length does not match the configured level-up clip length', async () => {
    await generatePlaceholders({ cats: tinyManifest, rootDir, ...clipFormat });

    const report = await checkClips({ cats: tinyManifest, rootDir, ...checkFormat, levelUpClipSeconds: 1 });

    expect(report.failures).toEqual([
      { path: 'assets/cats/2/levelup.webm', problem: 'duration', detail: '0.6s, expected 1s' },
    ]);
  });

  it('reports a file that is not a video as unreadable', async () => {
    await generatePlaceholders({ cats: tinyManifest, rootDir, ...clipFormat });
    writeFileSync(join(rootDir, 'assets/cats/2/default/idle.webm'), 'not a video');

    const report = await checkClips({ cats: tinyManifest, rootDir, ...checkFormat });

    expect(report.failures).toMatchObject([{ path: 'assets/cats/2/default/idle.webm', problem: 'unreadable' }]);
  });
});

/** A clip's length in seconds, as ffprobe reads it. */
function clipSeconds(file: string): number {
  return Number(
    execFileSync(process.env.FFPROBE_PATH ?? 'ffprobe', [
      ...['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file],
    ]).toString(),
  );
}

/** A plain test-pattern WebM, standing in for a badly exported clip. */
function writeTestClip(
  file: string,
  { size, fps, seconds = 0.2 }: { size: number; fps: number; seconds?: number },
) {
  execFileSync(process.env.FFMPEG_PATH ?? 'ffmpeg', [
    ...['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi'],
    ...['-i', `testsrc=s=${size}x${size}:r=${fps}:d=${seconds}`, '-c:v', 'libvpx-vp9', '-an', file],
  ]);
}

describe('placeholder clip labels', () => {
  it('come from the Vietnamese locale and draw with the bitmap font, diacritics included', () => {
    expect(Object.keys(vi.placeholderClip).sort()).toEqual(['dance', 'idle', 'levelUp', 'sad']);
    for (const label of Object.values(vi.placeholderClip)) {
      expect(unsupportedChars(label), label).toEqual([]);
    }
  });

  it('flag characters the bitmap font cannot draw', () => {
    expect(unsupportedChars('Miu Xám')).toEqual([]);
    expect(unsupportedChars('Mèo 🐱 @')).toEqual(['🐱', '@']);
  });
});
