import { describe, expect, it } from 'vitest';
import {
  isFillInGuess,
  isNumberAnswer,
  isScoreCommand,
  judgeFillIn,
  levenshtein,
  normalizeAnswer,
  parseChoiceAnswer,
} from '../src/game/answers.js';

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

describe('normalizeAnswer', () => {
  it.each([
    ['Hà Nội', 'hanoi'],
    ['  HÀ   NỘI  ', 'hanoi'],
    ['Đà Lạt', 'dalat'],
    ['đường', 'duong'],
    ['Sư tử 🦁', 'sutu'],
    ['😂😂 mèo con 👍🏽', 'meocon'],
    ['🇻🇳 Việt Nam!', 'vietnam'],
    ['Năm 1945', 'nam1945'],
    ['😂', ''],
  ])('%j becomes %j', (text, expected) => {
    expect(normalizeAnswer(text)).toBe(expected);
  });
});

describe('levenshtein', () => {
  it.each([
    ['', '', 0],
    ['abc', 'abc', 0],
    ['abc', 'abd', 1],
    ['abc', 'ab', 1],
    ['ab', 'cab', 1],
    ['kitten', 'sitting', 3],
    ['', 'abc', 3],
  ])('%j vs %j is %i', (a, b, distance) => {
    expect(levenshtein(a, b)).toBe(distance);
    expect(levenshtein(b, a)).toBe(distance);
  });
});

describe('judgeFillIn', () => {
  /** The shipped `round.fillInTypoMinLength`. */
  const TYPO_MIN_LENGTH = 6;
  const question = { answer: 'Hà Nội', aliases: ['Thủ đô Hà Nội', 'HN'] };

  it.each(['Hà Nội', 'ha noi', 'HANOI', 'hà nội 😍', 'thu do ha noi', 'hn', 'Hn!'])(
    'accepts %j',
    (guess) => {
      expect(judgeFillIn(guess, question, TYPO_MIN_LENGTH)).toBe(true);
    },
  );

  it.each(['ha nam', 'hanoii', 'hano', 'saigon', 'h', ''])('rejects %j', (guess) => {
    expect(judgeFillIn(guess, question, TYPO_MIN_LENGTH)).toBe(false);
  });

  it('allows one typo when the expected answer has at least 6 characters', () => {
    const long = { answer: 'Con mèo', aliases: [] }; // "conmeo": 6 characters
    expect(judgeFillIn('con meoo', long, TYPO_MIN_LENGTH)).toBe(true);
    expect(judgeFillIn('con mo', long, TYPO_MIN_LENGTH)).toBe(true);
    expect(judgeFillIn('con moe', long, TYPO_MIN_LENGTH)).toBe(false); // two edits
    expect(judgeFillIn('cn mo', long, TYPO_MIN_LENGTH)).toBe(false);
  });

  it('allows no typo when the expected answer is shorter than 6 characters', () => {
    const short = { answer: 'Sư tử', aliases: [] }; // "sutu": 4 characters
    expect(judgeFillIn('su tu', short, TYPO_MIN_LENGTH)).toBe(true);
    expect(judgeFillIn('su tuu', short, TYPO_MIN_LENGTH)).toBe(false);
    expect(judgeFillIn('su t', short, TYPO_MIN_LENGTH)).toBe(false);
    const five = { answer: 'Hà Nội', aliases: [] }; // "hanoi": 5 characters
    expect(judgeFillIn('hanoj', five, TYPO_MIN_LENGTH)).toBe(false);
  });

  it('uses the typo threshold it is given', () => {
    const five = { answer: 'Hà Nội', aliases: [] }; // "hanoi": 5 characters
    expect(judgeFillIn('hanoj', five, 5)).toBe(true);
    expect(judgeFillIn('hanoj', five, 6)).toBe(false);
    const long = { answer: 'Con mèo', aliases: [] }; // "conmeo": 6 characters
    expect(judgeFillIn('con meoo', long, 7)).toBe(false);
  });

  it('measures the typo threshold per alias', () => {
    const question = { answer: 'Mèo', aliases: ['Mèo mướp'] }; // "meo" short, "meomuop" long
    expect(judgeFillIn('meo muopp', question, TYPO_MIN_LENGTH)).toBe(true);
    expect(judgeFillIn('meoo', question, TYPO_MIN_LENGTH)).toBe(false);
  });

  it('never accepts an empty guess, even when the typo rule would', () => {
    expect(judgeFillIn('🙂', { answer: 'abcdef', aliases: ['a'] }, TYPO_MIN_LENGTH)).toBe(false);
  });
});

describe('isNumberAnswer', () => {
  it.each(['42', ' 1 ', '1 000', '3.14', '1️⃣'])('%j is a number', (text) => {
    expect(isNumberAnswer(text)).toBe(true);
  });

  it.each(['Năm 1945', 'G7', 'mười', 'Hà Nội'])('%j is not a number', (text) => {
    expect(isNumberAnswer(text)).toBe(false);
  });
});

describe('isFillInGuess', () => {
  it.each(['ha noi', 'A', 'mèo con', '5', '!diem2', 'diem'])('%j is a guess', (text) => {
    expect(isFillInGuess(text)).toBe(true);
  });

  const neverGuesses = ['1', '2', ' 3 ', '4', '!diem', ' !DIEM ', '!thucdon', '!ThucDon'];
  it.each([...neverGuesses, '', '   ', '😂😂', '?!'])('%j is never a guess', (text) => {
    expect(isFillInGuess(text)).toBe(false);
  });
});

describe('isScoreCommand', () => {
  it('matches !diem in any case with surrounding spaces', () => {
    expect(isScoreCommand('!diem')).toBe(true);
    expect(isScoreCommand('  !DIEM ')).toBe(true);
  });

  it('rejects anything else', () => {
    expect(isScoreCommand('diem')).toBe(false);
    expect(isScoreCommand('!diem đi')).toBe(false);
    expect(isScoreCommand('!thucdon')).toBe(false);
  });
});
