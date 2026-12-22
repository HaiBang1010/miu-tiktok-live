import { describe, expect, it } from 'vitest';
import { parseChoiceAnswer } from '../src/game/answers.js';

describe('parseChoiceAnswer', () => {
  it.each([
    ['A', 'A'],
    ['b', 'B'],
    ['  c  ', 'C'],
    ['\tD\n', 'D'],
  ])('%j is the answer %s', (text, letter) => {
    expect(parseChoiceAnswer(text)).toBe(letter);
  });

  it.each(['', ' ', 'E', 'AB', 'a b', 'A.', 'B!', 'đáp án A', '1', 'Á'])(
    '%j is ordinary chat',
    (text) => {
      expect(parseChoiceAnswer(text)).toBeNull();
    },
  );
});
