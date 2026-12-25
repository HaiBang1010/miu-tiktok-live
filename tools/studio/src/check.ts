import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expectedClips, type CatManifestEntry, type Item } from '@miu/shared';
import { z } from 'zod';
import { CLIP_FPS, CLIP_SIZE, PICTURE_SIZE } from './clip-standard.js';
import { ffprobePath, runTool, type FfmpegBinaries } from './ffmpeg.js';
import { expectedEffectPictures, expectedItemPictures } from './item-pictures.js';

export interface CheckOptions extends FfmpegBinaries {
  cats: readonly CatManifestEntry[];
  /** Folder the manifest's clip paths are relative to (the repo root). */
  rootDir: string;
  /** Expected square frame size; the clip standard by default. */
  size?: number;
  fps?: number;
  /** Expected length of each level-up clip: `catClips.levelUpClipSeconds` from config/stage.json. */
  levelUpClipSeconds: number;
}

/** How far a level-up clip's length may be from the configured length (three frames at 30fps). */
const LEVEL_UP_TOLERANCE_SECONDS = 0.1;

export interface CheckFailure {
  /** Path of the clip or picture, from the repo root. */
  path: string;
  /** `fps` and `duration` are clip problems; `format` and `alpha` picture problems. */
  problem: 'missing' | 'unreadable' | 'size' | 'fps' | 'duration' | 'format' | 'alpha';
  /** What was found against what the standard expects, for the report. */
  detail: string;
}

export interface CheckReport {
  /** How many clips (or pictures) are expected. */
  checked: number;
  /** Every problem found, in manifest (or catalog) order; empty when all pass. */
  failures: CheckFailure[];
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
  format: z.object({ duration: z.coerce.number() }),
});

/** ffprobe gives frame rates as fractions like "30/1" or "30000/1001". */
function frameRate(fraction: string): number {
  const [num, den = '1'] = fraction.split('/');
  return Number(num) / Number(den);
}

/**
 * Probes the first video stream of the file at `path` (from `rootDir`) for
 * `entries` and reads ffprobe's JSON with `read`. Returns null after adding a
 * failure when the file is missing, or unreadable (ffprobe fails or `read` throws).
 */
async function probeFile<T>(
  options: FfmpegBinaries & { rootDir: string },
  path: string,
  entries: string,
  failures: CheckFailure[],
  read: (json: unknown) => T,
): Promise<T | null> {
  const file = join(options.rootDir, path);
  if (!existsSync(file)) {
    failures.push({ path, problem: 'missing', detail: 'file not found' });
    return null;
  }
  try {
    const output = await runTool(ffprobePath(options), [
      ...['-v', 'error', '-select_streams', 'v:0'],
      ...['-show_entries', entries, '-of', 'json', file],
    ]);
    return read(JSON.parse(output));
  } catch (error) {
    failures.push({ path, problem: 'unreadable', detail: (error as Error).message.split('\n')[0] ?? '' });
    return null;
  }
}

/**
 * Checks that every clip the manifest expects exists at the expected size and
 * frame rate, and that every level-up clip lasts as long as the stage plays it.
 * Never stops at the first problem: the report lists them all.
 */
export async function checkClips(options: CheckOptions): Promise<CheckReport> {
  const size = options.size ?? CLIP_SIZE;
  const fps = options.fps ?? CLIP_FPS;
  const clips = expectedClips(options.cats);
  const failures: CheckFailure[] = [];

  for (const { path, state } of clips) {
    const probed = await probeFile(options, path, 'stream=width,height,r_frame_rate:format=duration', failures, (json) => {
      const probe = probeSchema.parse(json);
      const [first] = probe.streams;
      if (!first) throw new Error('no video stream');
      return { stream: first, seconds: probe.format.duration };
    });
    if (!probed) continue;
    const { stream, seconds } = probed;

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
    const expectedSeconds = options.levelUpClipSeconds;
    if (state === 'levelUp' && Math.abs(seconds - expectedSeconds) > LEVEL_UP_TOLERANCE_SECONDS) {
      failures.push({
        path,
        problem: 'duration',
        detail: `${Number(seconds.toFixed(2))}s, expected ${expectedSeconds}s`,
      });
    }
  }

  return { checked: clips.length, failures };
}

export interface PictureCheckOptions extends FfmpegBinaries {
  /** The item catalog (config/items.json). */
  items: readonly Item[];
  /** Folder the picture paths are relative to (the repo root). */
  rootDir: string;
}

const pictureProbeSchema = z.object({
  streams: z.array(z.object({ codec_name: z.string(), width: z.number(), height: z.number(), pix_fmt: z.string() })).min(1),
});

/** PNG pixel formats that carry an alpha channel, as ffprobe names them. */
const ALPHA_PIXEL_FORMATS: ReadonlySet<string> = new Set(['rgba', 'rgba64be', 'rgba64le', 'ya8', 'ya16be', 'ya16le']);

/**
 * Checks that every food, toy and grooming item has its picture, and every
 * room-event effect picture exists: each a PNG with an alpha channel at
 * 512×512. Lists every problem found (item pictures first), never stopping at the first.
 */
export async function checkPictures(options: PictureCheckOptions): Promise<CheckReport> {
  const pictures = [...expectedItemPictures(options.items), ...expectedEffectPictures()];
  const failures: CheckFailure[] = [];
  const size = PICTURE_SIZE;

  for (const { path } of pictures) {
    const stream = await probeFile(options, path, 'stream=codec_name,width,height,pix_fmt', failures, (json) => {
      const [first] = pictureProbeSchema.parse(json).streams;
      if (!first) throw new Error('no picture');
      return first;
    });
    if (!stream) continue;

    if (stream.codec_name !== 'png') {
      failures.push({ path, problem: 'format', detail: `${stream.codec_name}, expected png` });
      continue;
    }
    if (stream.width !== size || stream.height !== size) {
      failures.push({ path, problem: 'size', detail: `${stream.width}×${stream.height}, expected ${size}×${size}` });
    }
    if (!ALPHA_PIXEL_FORMATS.has(stream.pix_fmt)) {
      failures.push({ path, problem: 'alpha', detail: `${stream.pix_fmt} has no alpha channel` });
    }
  }

  return { checked: pictures.length, failures };
}

/**
 * The report `pnpm studio:check` prints for the clips and the pictures,
 * and its exit code: 1 when anything failed.
 */
export function checkSummary(reports: { clips: CheckReport; pictures: CheckReport }): {
  exitCode: 0 | 1;
  lines: string[];
} {
  const { clips, pictures } = reports;
  const failures = [...clips.failures, ...pictures.failures];
  const checked = `${clips.checked} clips and ${pictures.checked} pictures`;
  if (failures.length === 0) return { exitCode: 0, lines: [`All ${checked} pass.`] };
  return {
    exitCode: 1,
    lines: [
      ...failures.map((f) => `  ✗ ${f.path}: ${f.problem} (${f.detail})`),
      `${failures.length} problem(s) in ${checked}.`,
    ],
  };
}
