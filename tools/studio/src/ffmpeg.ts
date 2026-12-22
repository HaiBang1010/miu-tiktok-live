import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** ffmpeg and ffprobe binaries; override with FFMPEG_PATH / FFPROBE_PATH when they are not on PATH. */
export interface FfmpegBinaries {
  ffmpegPath?: string;
  ffprobePath?: string;
}

export const ffmpegPath = (options: FfmpegBinaries) =>
  options.ffmpegPath ?? process.env.FFMPEG_PATH ?? 'ffmpeg';
export const ffprobePath = (options: FfmpegBinaries) =>
  options.ffprobePath ?? process.env.FFPROBE_PATH ?? 'ffprobe';

/** Runs a binary and returns its stdout; the error carries stderr when it fails. */
export async function runTool(binary: string, args: string[]): Promise<string> {
  try {
    const { stdout } = await run(binary, args, { maxBuffer: 16 * 1024 * 1024 });
    return stdout;
  } catch (error) {
    const stderr = (error as { stderr?: string }).stderr?.trim();
    throw new Error(`${binary} failed${stderr ? `: ${stderr}` : ''}`, { cause: error });
  }
}
