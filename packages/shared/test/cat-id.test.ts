import { describe, expect, it } from 'vitest';
import { isCatId } from '../src/index.js';

describe('isCatId', () => {
  it.each([1, 2, 3, 4])('accepts the cat id %d', (value) => {
    expect(isCatId(value)).toBe(true);
  });

  it.each([0, 5, 1.5, Number.NaN, '1', null, undefined])('rejects %s', (value) => {
    expect(isCatId(value)).toBe(false);
  });
});
