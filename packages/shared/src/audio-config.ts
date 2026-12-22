import { z } from 'zod';
import type { AudioSettings } from './stage-events.js';

/**
 * The audio config (`config/audio.json`): the looping background music and the
 * SFX cue the stage plays for each key moment, each with its own volume. The
 * host's master volume multiplies every one of them.
 */

/** Moments the stage plays an SFX for; the stage presenter decides when each fires. */
export const SFX_CUES = ['questionOpen', 'countdownTick', 'reveal', 'roundWinner', 'levelUp'] as const;
export type SfxCue = (typeof SFX_CUES)[number];

/** Folder that holds every sound, relative to the repo root (and to the served URL root). */
export const SOUNDS_DIR = 'assets/sfx';

const soundSchema = z.object({
  /** Repo-relative path, also the served URL path without its leading `/`. */
  file: z
    .string()
    .regex(
      /^assets\/sfx\/[a-z0-9][a-z0-9/_-]*\.(wav|ogg|mp3|m4a|webm)$/,
      'file must be an audio file (.wav, .ogg, .mp3, .m4a, .webm) under assets/sfx/',
    ),
  /** 0–1, before the master volume is applied. */
  volume: z.number().min(0).max(1),
});
export type SoundConfig = z.infer<typeof soundSchema>;

const audioSettingsSchema = z.object({
  musicOn: z.boolean(),
  masterVolume: z.number().min(0).max(1),
}) satisfies z.ZodType<AudioSettings>;

const audioConfigSchema = z.object({
  /** Looping background music. */
  music: soundSchema,
  /** One sound per SFX cue; every cue must be mapped. */
  cues: z.strictObject(
    Object.fromEntries(SFX_CUES.map((cue) => [cue, soundSchema])) as Record<SfxCue, typeof soundSchema>,
  ),
  /** The countdown ticks once per second during this many last seconds of the answer window. */
  countdownTickSeconds: z.number().int().positive(),
  /** The host's music switch and master volume whenever core starts; admin changes them live. */
  defaults: audioSettingsSchema,
});
export type AudioConfig = z.infer<typeof audioConfigSchema>;

/** Validates the audio config; throws a readable error naming every invalid key. */
export function parseAudioConfig(input: unknown, source = 'audio.json'): AudioConfig {
  const parsed = audioConfigSchema.safeParse(input);
  if (!parsed.success) {
    throw new Error(`Invalid config ${source}:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}
