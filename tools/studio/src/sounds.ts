import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { AudioConfig, SfxCue } from '@miu/shared';
import { ffmpegPath, runTool, type FfmpegBinaries } from './ffmpeg.js';

export interface PlaceholderSoundOptions extends FfmpegBinaries {
  audio: AudioConfig;
  /** Folder the config's sound paths are relative to (the repo root). */
  rootDir: string;
  /** Called after each sound is written, with its config path. */
  onSound?: (path: string) => void;
}

const SAMPLE_RATE = 44_100;

/** A note of a placeholder sound: pitch in Hz, length in seconds. */
type Note = [hz: number, seconds: number];

/** Note frequencies (Hz) used by the placeholder tunes. */
const C4 = 261.63;
const E4 = 329.63;
const F4 = 349.23;
const G4 = 392.0;
const A4 = 440.0;
const B4 = 493.88;
const C5 = 523.25;
const D5 = 587.33;
const E5 = 659.25;
const G5 = 783.99;
const C6 = 1046.5;

/** Short beeps for each cue, distinct enough to tell apart by ear. */
const CUE_NOTES: Record<SfxCue, Note[]> = {
  questionOpen: [
    [E5, 0.12],
    [C6, 0.22],
  ],
  countdownTick: [[1320, 0.07]],
  reveal: [
    [C5, 0.1],
    [E5, 0.1],
    [G5, 0.25],
  ],
  roundWinner: [
    [C5, 0.12],
    [E5, 0.12],
    [G5, 0.12],
    [C6, 0.5],
  ],
  levelUp: [
    [G4, 0.07],
    [B4, 0.07],
    [D5, 0.07],
    [G5, 0.07],
    [B4 * 2, 0.07],
    [D5 * 2, 0.07],
    [G5 * 2, 0.35],
  ],
  // A falling then rising glissando: something big happens to the whole room.
  roomEvent: [
    [G5, 0.06],
    [E5, 0.06],
    [C5, 0.06],
    [G4, 0.06],
    [C5, 0.08],
    [E5, 0.08],
    [G5, 0.08],
    [C6, 0.45],
  ],
};

/** Adds one plucked note (quick attack, exponential decay) to `buffer` at `start` seconds. */
function pluck(buffer: Float32Array, start: number, hz: number, seconds: number, gain: number): void {
  const first = Math.round(start * SAMPLE_RATE);
  const length = Math.round(seconds * SAMPLE_RATE);
  const attack = 0.005 * SAMPLE_RATE;
  for (let i = 0; i < length && first + i < buffer.length; i += 1) {
    const t = i / SAMPLE_RATE;
    const envelope = Math.min(1, i / attack) * Math.exp((-5 * i) / length);
    const wave = Math.sin(2 * Math.PI * hz * t) + 0.3 * Math.sin(4 * Math.PI * hz * t);
    buffer[first + i] = (buffer[first + i] ?? 0) + gain * envelope * wave;
  }
}

/** Scales the buffer so its loudest sample sits at `peak`. */
function normalize(buffer: Float32Array, peak = 0.8): Float32Array {
  const max = buffer.reduce((m, s) => Math.max(m, Math.abs(s)), 0);
  return max === 0 ? buffer : buffer.map((s) => (s * peak) / max);
}

function melody(notes: Note[]): Float32Array {
  const total = notes.reduce((sum, [, seconds]) => sum + seconds, 0);
  const buffer = new Float32Array(Math.round(total * SAMPLE_RATE));
  let start = 0;
  for (const [hz, seconds] of notes) {
    pluck(buffer, start, hz, seconds, 1);
    start += seconds;
  }
  return normalize(buffer);
}

/**
 * An 8-second loop at 120 bpm: C, Am, F, G for two seconds each, an eighth-note
 * arpeggio over a bass note per beat. Every note ends inside the loop, so it repeats seamlessly.
 */
function musicLoop(): Float32Array {
  const chords = [
    [C4, E4, G4],
    [A4 / 2, C4, E4],
    [F4 / 2, A4 / 2, C4],
    [G4 / 2, B4 / 2, D5 / 2],
  ];
  const beat = 0.5;
  const buffer = new Float32Array(8 * SAMPLE_RATE);
  chords.forEach((chord, bar) => {
    const [root = C4, third = E4, fifth = G4] = chord;
    const arpeggio = [root, third, fifth, root * 2, fifth, third, fifth, root * 2];
    arpeggio.forEach((hz, step) => pluck(buffer, bar * 2 + step * (beat / 2), hz * 2, beat / 2, 0.35));
    for (let b = 0; b < 4; b += 1) pluck(buffer, bar * 2 + b * beat, root / 2, beat, 0.6);
  });
  return normalize(buffer, 0.7);
}

/** Encodes mono float samples to `output`, in the format its extension names. */
async function writeSound(
  samples: Float32Array,
  output: string,
  options: FfmpegBinaries,
  workDir: string,
): Promise<void> {
  const raw = join(workDir, 'sound.f32');
  writeFileSync(raw, new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength));
  mkdirSync(dirname(output), { recursive: true });
  await runTool(ffmpegPath(options), [
    ...['-hide_banner', '-loglevel', 'error', '-y'],
    ...['-f', 'f32le', '-ar', String(SAMPLE_RATE), '-ac', '1', '-i', raw, output],
  ]);
}

/**
 * Generates the placeholder music loop and a placeholder beep for every SFX
 * cue, writing each at its audio config path under `rootDir`. Returns the paths
 * written: the music first, then the cues in config order.
 */
export async function generatePlaceholderSounds(options: PlaceholderSoundOptions): Promise<string[]> {
  const { audio, rootDir } = options;
  const sounds: [path: string, samples: Float32Array][] = [
    [audio.music.file, musicLoop()],
    ...(Object.keys(audio.cues) as SfxCue[]).map(
      (cue) => [audio.cues[cue].file, melody(CUE_NOTES[cue])] as [string, Float32Array],
    ),
  ];
  const workDir = mkdtempSync(join(tmpdir(), 'miu-studio-sounds-'));
  try {
    for (const [path, samples] of sounds) {
      await writeSound(samples, join(rootDir, path), options, workDir);
      options.onSound?.(path);
    }
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
  return sounds.map(([path]) => path);
}
