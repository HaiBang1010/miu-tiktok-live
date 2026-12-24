import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AudioConfig } from '@miu/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generatePlaceholderSounds } from '../src/sounds.js';

const audio: AudioConfig = {
  music: { file: 'assets/sfx/loop.wav', volume: 0.4 },
  cues: {
    questionOpen: { file: 'assets/sfx/open.wav', volume: 1 },
    countdownTick: { file: 'assets/sfx/tick.wav', volume: 1 },
    reveal: { file: 'assets/sfx/reveal.wav', volume: 1 },
    roundWinner: { file: 'assets/sfx/winner.wav', volume: 1 },
    levelUp: { file: 'assets/sfx/nested/level-up.ogg', volume: 1 },
    roomEvent: { file: 'assets/sfx/room-event.wav', volume: 1 },
  },
  countdownTickSeconds: 5,
  defaults: { musicOn: true, masterVolume: 1 },
};

/** Duration in seconds and the codec of an audio file, read back with ffprobe. */
function probe(file: string): { seconds: number; codec: string } {
  const out = execFileSync(process.env.FFPROBE_PATH ?? 'ffprobe', [
    ...['-v', 'error', '-select_streams', 'a:0'],
    ...['-show_entries', 'stream=codec_name:format=duration', '-of', 'json', file],
  ]).toString();
  const json = JSON.parse(out) as { streams: { codec_name: string }[]; format: { duration: string } };
  return { seconds: Number(json.format.duration), codec: json.streams[0]?.codec_name ?? 'none' };
}

describe('placeholder sound generator', () => {
  let rootDir: string;

  beforeAll(() => {
    rootDir = mkdtempSync(join(tmpdir(), 'miu-studio-sounds-'));
  });
  afterAll(() => rmSync(rootDir, { recursive: true, force: true }));

  it('writes the music loop and every cue at the paths the audio config names', async () => {
    const written = await generatePlaceholderSounds({ audio, rootDir });

    expect(written).toEqual([
      'assets/sfx/loop.wav',
      'assets/sfx/open.wav',
      'assets/sfx/tick.wav',
      'assets/sfx/reveal.wav',
      'assets/sfx/winner.wav',
      'assets/sfx/nested/level-up.ogg',
      'assets/sfx/room-event.wav',
    ]);
  });

  it('makes short beeps for the cues and a loop of several seconds for the music', async () => {
    await generatePlaceholderSounds({ audio, rootDir });

    const loop = probe(join(rootDir, 'assets/sfx/loop.wav'));
    expect(loop.seconds).toBeGreaterThanOrEqual(4);
    for (const file of ['open.wav', 'tick.wav', 'reveal.wav', 'winner.wav', 'room-event.wav']) {
      const beep = probe(join(rootDir, 'assets/sfx', file));
      expect(beep.seconds, file).toBeGreaterThan(0);
      expect(beep.seconds, file).toBeLessThanOrEqual(1.5);
    }
    // ffmpeg encodes each file in the format its extension names.
    expect(probe(join(rootDir, 'assets/sfx/tick.wav')).codec).toMatch(/^pcm_/);
    expect(probe(join(rootDir, 'assets/sfx/nested/level-up.ogg')).codec).not.toMatch(/^pcm_/);
  });
});
