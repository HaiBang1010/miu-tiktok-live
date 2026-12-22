import type { ExpectedClip } from '@miu/shared';

/**
 * The cat clip standard from the design doc ("Chuẩn clip"): square 720×720,
 * 30fps, VP9 WebM without audio. Placeholder lengths sit inside each state's range.
 */
export const CLIP_SIZE = 720;
export const CLIP_FPS = 30;

export const PLACEHOLDER_SECONDS: Record<ExpectedClip['state'], number> = {
  idle: 5,
  dance: 6,
  sad: 3,
  levelup: 4,
};
