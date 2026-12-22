import { describe, expect, it } from 'vitest';
import { displayLength, truncateDisplay } from '../src/text.js';

describe('displayLength', () => {
  it('counts a Vietnamese letter once whether its diacritics are precomposed or combining', () => {
    const precomposed = 'Miu Xám ở đâu?';
    const decomposed = precomposed.normalize('NFD');
    expect(decomposed.length).toBeGreaterThan(precomposed.length);
    expect(displayLength(precomposed)).toBe(14);
    expect(displayLength(decomposed)).toBe(14);
  });

  it('counts an emoji made of several code points as one character', () => {
    expect(displayLength('Lan 👨‍👩‍👧')).toBe(5);
    expect(displayLength('🇻🇳!')).toBe(2);
  });
});

describe('truncateDisplay', () => {
  it('keeps text that fits', () => {
    expect(truncateDisplay('Nguyễn Văn An', 16)).toBe('Nguyễn Văn An');
    expect(truncateDisplay('a'.repeat(16), 16)).toBe('a'.repeat(16));
  });

  it('cuts longer text to the limit plus an ellipsis', () => {
    expect(truncateDisplay('Nguyễn Thị Minh Khai Hà Nội', 16)).toBe('Nguyễn Thị Minh …');
  });

  it('never splits a letter from its diacritics or an emoji in half', () => {
    expect(truncateDisplay('Mèo'.normalize('NFD') + 'xyz', 2)).toBe('Mè…');
    expect(truncateDisplay('ab👨‍👩‍👧cd', 3)).toBe('ab👨‍👩‍👧…');
  });
});
