import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expectedClips, type CatManifestEntry } from '@miu/shared';
import { z } from 'zod';
import { CLIP_FPS, CLIP_SIZE } from './clip-standard.js';
import { ffprobePath, runTool, type FfmpegBinaries } from './ffmpeg.js';

export interface CheckOptions extends FfmpegBinaries {
  cats: readonly CatManifestEntry[];
  /** Folder the manifest's clip paths are relative to (the repo root). */
  rootDir: string;
  /** Expected square frame size; the clip standard by default. */
  size?: number;
  fps?: number;
}

export interface ClipFailure {
  /** Manifest path of the clip. */
  path: string;
  problem: 'missing' | 'unreadable' | 'size' | 'fps';
  /** What was found against what the standard expects, for the report. */
  detail: string;
}

export interface CheckReport {
  /** How many clips the manifest expects. */
  checked: number;
  /** Every problem found, in manifest order; empty when all clips pass. */
  failures: ClipFailure[];
}

const probeSchema = z.object({
  streams: z
    .array(
      z.object({
        width: z.number(),
        height: z.number(),
        r_frame_rate: z.string(),
      }),
    )
    .min(1),
});

/** ffprobe gives frame rates as fractions like "30/1" or "30000/1001". */
function frameRate(fraction: string): number {
  const [num, den = '1'] = fraction.split('/');
  return Number(num) / Number(den);
}

/**
 * Checks that every clip the manifest expects exists at the expected size and
 * frame rate. Never stops at the first problem: the report lists them all.
 */
export async function checkClips(options: CheckOptions): Promise<CheckReport> {
  const size = options.size ?? CLIP_SIZE;
  const fps = options.fps ?? CLIP_FPS;
  const clips = expectedClips(options.cats);
  const failures: ClipFailure[] = [];

  for (const { path } of clips) {
    const file = join(options.rootDir, path);
    if (!existsSync(file)) {
      failures.push({ path, problem: 'missing', detail: 'file not found' });
      continue;
    }

    let stream: z.infer<typeof probeSchema>['streams'][number];
    try {
      const output = await runTool(ffprobePath(options), [
        ...['-v', 'error', '-select_streams', 'v:0'],
        ...['-show_entries', 'stream=width,height,r_frame_rate', '-of', 'json', file],
      ]);
      const [first] = probeSchema.parse(JSON.parse(output)).streams;
      if (!first) throw new Error('no video stream');
      stream = first;
    } catch (error) {
      failures.push({ path, problem: 'unreadable', detail: (error as Error).message.split('\n')[0] ?? '' });
      continue;
    }

    if (stream.width !== size || stream.height !== size) {
      failures.push({
        path,
        problem: 'size',
        detail: `${stream.width}×${stream.height}, expected ${size}×${size}`,
      });
    }
    const actualFps = frameRate(stream.r_frame_rate);
    if (Math.abs(actualFps - fps) > 0.01) {
      failures.push({
        path,
        problem: 'fps',
        detail: `${Number(actualFps.toFixed(2))}fps, expected ${fps}fps`,
      });
    }
  }

  return { checked: clips.length, failures };
}
