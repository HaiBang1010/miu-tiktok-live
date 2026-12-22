import type { ChoiceLetter } from '@miu/shared';

/**
 * A comment is a multiple-choice answer only when it is exactly one letter A–D
 * after trimming, in either case. Anything else is ordinary chat.
 */
export function parseChoiceAnswer(text: string): ChoiceLetter | null {
  const trimmed = text.trim().toUpperCase();
  return trimmed === 'A' || trimmed === 'B' || trimmed === 'C' || trimmed === 'D'
    ? trimmed
    : null;
}
