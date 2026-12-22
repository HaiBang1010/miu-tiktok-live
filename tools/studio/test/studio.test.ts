import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CatManifestEntry } from '@miu/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkClips } from '../src/check.js';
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
const clipFormat = { size: 96, fps: 30, durationSeconds: 0.4 };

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

    const report = await checkClips({ cats: tinyManifest, rootDir, size: 96, fps: 30 });

    expect(report).toEqual({ checked: 3, failures: [] });
  });

  it('reports a missing clip, a wrong size and a wrong frame rate, all in one report', async () => {
    await generatePlaceholders({ cats: tinyManifest, rootDir, ...clipFormat });
    rmSync(join(rootDir, 'assets/cats/2/default/idle.webm'));
    writeTestClip(join(rootDir, 'assets/cats/2/default/dance.webm'), { size: 64, fps: 30 });
    writeTestClip(join(rootDir, 'assets/cats/2/levelup.webm'), { size: 96, fps: 25 });

    const report = await checkClips({ cats: tinyManifest, rootDir, size: 96, fps: 30 });

    expect(report.checked).toBe(3);
    expect(report.failures).toEqual([
      { path: 'assets/cats/2/default/idle.webm', problem: 'missing', detail: 'file not found' },
      { path: 'assets/cats/2/default/dance.webm', problem: 'size', detail: '64×64, expected 96×96' },
      { path: 'assets/cats/2/levelup.webm', problem: 'fps', detail: '25fps, expected 30fps' },
    ]);
  });

  it('reports a clip with both a wrong size and a wrong frame rate twice', async () => {
    await generatePlaceholders({ cats: tinyManifest, rootDir, ...clipFormat });
    writeTestClip(join(rootDir, 'assets/cats/2/levelup.webm'), { size: 64, fps: 24 });

    const report = await checkClips({ cats: tinyManifest, rootDir, size: 96, fps: 30 });

    expect(report.failures.map((f) => f.problem)).toEqual(['size', 'fps']);
  });

  it('reports a file that is not a video as unreadable', async () => {
    await generatePlaceholders({ cats: tinyManifest, rootDir, ...clipFormat });
    writeFileSync(join(rootDir, 'assets/cats/2/default/idle.webm'), 'not a video');

    const report = await checkClips({ cats: tinyManifest, rootDir, size: 96, fps: 30 });

    expect(report.failures).toMatchObject([{ path: 'assets/cats/2/default/idle.webm', problem: 'unreadable' }]);
  });
});

/** A plain test-pattern WebM, standing in for a badly exported clip. */
function writeTestClip(file: string, { size, fps }: { size: number; fps: number }) {
  execFileSync(process.env.FFMPEG_PATH ?? 'ffmpeg', [
    ...['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi'],
    ...['-i', `testsrc=s=${size}x${size}:r=${fps}:d=0.2`, '-c:v', 'libvpx-vp9', '-an', file],
  ]);
}
