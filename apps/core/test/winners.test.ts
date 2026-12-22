import type { CatId } from '@miu/shared';
import { describe, expect, it } from 'vitest';
import { roundWinner, sessionWinners } from '../src/game/winners.js';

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

describe('sessionWinners', () => {
  it.each<{
    label: string;
    scores: Record<CatId, number>;
    roundsWon: Record<CatId, number>;
    winners: CatId[];
  }>([
    {
      label: 'clear winner',
      scores: { 1: 40, 2: 55.5, 3: 12, 4: 0 },
      roundsWon: { 1: 3, 2: 2, 3: 1, 4: 0 },
      winners: [2],
    },
    {
      label: 'tie on session score broken by rounds won',
      scores: { 1: 30, 2: 10, 3: 30, 4: 30 },
      roundsWon: { 1: 2, 2: 1, 3: 4, 4: 3 },
      winners: [3],
    },
    {
      label: 'tie on session score and rounds won is shared',
      scores: { 1: 30, 2: 10, 3: 30, 4: 25 },
      roundsWon: { 1: 2, 2: 5, 3: 2, 4: 1 },
      winners: [1, 3],
    },
    {
      label: 'nobody scored',
      scores: { 1: 0, 2: 0, 3: 0, 4: 0 },
      roundsWon: { 1: 0, 2: 0, 3: 0, 4: 0 },
      winners: [],
    },
  ])('$label → $winners', ({ scores, roundsWon, winners }) => {
    expect(sessionWinners(scores, roundsWon)).toEqual(winners);
  });
});
