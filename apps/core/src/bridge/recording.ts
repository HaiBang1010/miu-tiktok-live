import { createWriteStream, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { liveEventSchema, type LiveEvent } from '@miu/shared';
import { z } from 'zod';

/** One recorded line: a live event and the time it reached core (ms since epoch). */
const recordedEventSchema = z.object({
  at: z.number().int().nonnegative(),
  event: liveEventSchema,
});
export type RecordedEvent = z.infer<typeof recordedEventSchema>;

/** A line of a recording that could not be read, by its 1-based line number. */
export interface RecordingProblem {
  line: number;
  message: string;
}

export interface Recording {
  entries: RecordedEvent[];
  problems: RecordingProblem[];
}

/** Where a recording goes and the time stamped on each event. */
export interface RecordingSink {
  write(line: string): void;
  now(): number;
}

/** Where core writes recordings, relative to the repo root (gitignored). */
export const RECORDINGS_DIR = 'data/recordings';

export interface RecordingFile {
  path: string;
  sink: RecordingSink;
  /** Flushes and closes the file. */
  close(): Promise<void>;
}

/**
 * Opens a new recording in `dir` (created if missing), named by the time it
 * starts in UTC: `live-2026-12-23T20-05-09.jsonl`. A write error is passed to
 * `onError` instead of stopping core: a recording is never worth the live.
 */
export function openRecordingFile(
  dir: string,
  { now = Date.now, onError = () => {} }: { now?: () => number; onError?: (error: Error) => void } = {},
): RecordingFile {
  mkdirSync(dir, { recursive: true });
  const stamp = new Date(now()).toISOString().slice(0, 19).replaceAll(':', '-');
  const path = join(dir, `live-${stamp}.jsonl`);
  const stream = createWriteStream(path, { flags: 'a' });
  stream.on('error', onError);
  return {
    path,
    sink: { write: (line) => void stream.write(line), now },
    close: () => new Promise((resolve) => stream.end(resolve)),
  };
}

/**
 * Wraps a bridge's event handler so every event it receives is also written,
 * with its arrival time, as one JSON line: `{"at": <ms>, "event": <LiveEvent>}`.
 */
export function recordEvents(
  onEvent: (event: LiveEvent) => void,
  sink: RecordingSink,
): (event: LiveEvent) => void {
  return (event) => {
    sink.write(`${JSON.stringify({ at: sink.now(), event })}\n`);
    onEvent(event);
  };
}

/**
 * Reads a recording. A malformed line is reported in `problems` and skipped,
 * so one bad line never stops a replay; blank lines are ignored.
 */
export function parseRecording(text: string): Recording {
  const entries: RecordedEvent[] = [];
  const problems: RecordingProblem[] = [];
  text.split('\n').forEach((raw, index) => {
    const line = index + 1;
    if (raw.trim() === '') return;
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      problems.push({ line, message: 'invalid JSON' });
      return;
    }
    const parsed = recordedEventSchema.safeParse(json);
    if (parsed.success) entries.push(parsed.data);
    else problems.push({ line, message: z.prettifyError(parsed.error) });
  });
  return { entries, problems };
}
