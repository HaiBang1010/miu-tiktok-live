import type { ChoiceLetter } from '@miu/shared';
import { vi } from '@miu/shared/i18n/vi';
import { parseTeamCommand } from './teams.js';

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

/**
 * Canonical form of a fill-in answer or guess: accents removed (đ becomes d),
 * lowercase, and only letters and digits kept, so spaces, emoji and punctuation
 * never decide whether a guess is right.
 */
export function normalizeAnswer(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/** Expected answers at least this long (after normalisation) tolerate one typo. */
const TYPO_MIN_LENGTH = 6;

/** Edit distance (insertions, deletions, substitutions) between two strings, by code point. */
export function levenshtein(a: string, b: string): number {
  const left = Array.from(a);
  const right = Array.from(b);
  let previous = Array.from({ length: right.length + 1 }, (_, j) => j);
  for (let i = 1; i <= left.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= right.length; j += 1) {
      const substitution = (previous[j - 1] as number) + (left[i - 1] === right[j - 1] ? 0 : 1);
      const deletion = (previous[j] as number) + 1;
      const insertion = (current[j - 1] as number) + 1;
      current[j] = Math.min(deletion, insertion, substitution);
    }
    previous = current;
  }
  return previous[right.length] as number;
}

/** What judging needs from a fill-in question. */
export interface FillInExpectation {
  answer: string;
  aliases: readonly string[];
}

/**
 * A guess is right when, after normalisation, it equals the answer or an alias,
 * or is one edit away from one that is at least 6 characters long.
 */
export function judgeFillIn(guess: string, expected: FillInExpectation): boolean {
  const normalized = normalizeAnswer(guess);
  if (normalized === '') return false;
  return [expected.answer, ...expected.aliases].some((candidate) => {
    const target = normalizeAnswer(candidate);
    if (normalized === target) return true;
    return Array.from(target).length >= TYPO_MIN_LENGTH && levenshtein(normalized, target) <= 1;
  });
}

/**
 * True when the text is only a number once normalised. Fill-in answers must
 * never be numbers, so they can't be confused with team commands.
 */
export function isNumberAnswer(text: string): boolean {
  return /^\p{N}+$/u.test(normalizeAnswer(text));
}

const CHAT_COMMANDS: readonly string[] = Object.values(vi.commands);

/** A comment is the `!diem` command when it is exactly that word, in any case, with surrounding spaces allowed. */
export function isScoreCommand(text: string): boolean {
  return text.trim().toLowerCase() === vi.commands.score;
}

/**
 * During a fill-in round, a comment is a guess unless it is a team command
 * (`1`–`4`), a chat command, or has nothing left after normalisation (only
 * emoji, spaces or punctuation). Only guesses use up a player's guesses.
 */
export function isFillInGuess(text: string): boolean {
  if (parseTeamCommand(text) !== null) return false;
  if (CHAT_COMMANDS.includes(text.trim().toLowerCase())) return false;
  return normalizeAnswer(text) !== '';
}
