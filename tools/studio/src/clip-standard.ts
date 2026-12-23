import type { CatClipState } from '@miu/shared';

/**
 * The cat clip standard from the design doc ("Chuẩn clip"): square 720×720,
 * 30fps, VP9 WebM without audio.
 */
export const CLIP_SIZE = 720;
export const CLIP_FPS = 30;

/**
 * Placeholder lengths of the looping states, inside each state's range. The
 * level-up clip's length is a stage rule (`catClips.levelUpClipSeconds` in
 * config/stage.json), since the stage plays it for exactly that long.
 */
export const PLACEHOLDER_SECONDS: Record<CatClipState, number> = {
  idle: 5,
  dance: 6,
  sad: 3,
  // Care clips loop for as long as core plays the care action (`care.actionSeconds`).
  eat: 4,
  play: 4,
  groom: 4,
};
