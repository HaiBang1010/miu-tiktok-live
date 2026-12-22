import type { CatId } from '@miu/shared';
import { describe, expect, it } from 'vitest';
import { roundWinner } from '../src/game/winners.js';

describe('roundWinner', () => {
  it.each<{
    label: string;
    scores: Record<CatId, number>;
    correctOrder: CatId[];
    winner: CatId | null;
  }>([
    {
      label: 'clear winner',
      scores: { 1: 11.67, 2: 15, 3: 0, 4: 0 },
      correctOrder: [1, 2, 1, 1],
      winner: 2,
    },
    {
      label: 'tie broken by the earliest correct answer',
      scores: { 1: 10, 2: 10, 3: 4, 4: 0 },
      correctOrder: [2, 3, 1],
      winner: 2,
    },
    {
      label: 'tie where the lower cat id answered first',
      scores: { 1: 10, 2: 0, 3: 0, 4: 10 },
      correctOrder: [1, 4],
      winner: 1,
    },
    {
      label: 'nobody answered correctly',
      scores: { 1: 0, 2: 0, 3: 0, 4: 0 },
      correctOrder: [],
      winner: null,
    },
  ])('$label → $winner', ({ scores, correctOrder, winner }) => {
    expect(roundWinner(scores, correctOrder)).toBe(winner);
  });
});
