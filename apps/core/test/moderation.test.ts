import { describe, expect, it } from 'vitest';
import { createSanitizer } from '../src/moderation.js';

describe('createSanitizer', () => {
  const sanitize = createSanitizer(['đm', 'bad word']);

  it('returns text unchanged when nothing matches', () => {
    expect(sanitize('xin chào mọi người')).toBe('xin chào mọi người');
  });

  it('masks matches ignoring case and diacritics', () => {
    expect(sanitize('ĐM quá')).toBe('** quá');
    expect(sanitize('dm quá')).toBe('** quá');
    expect(sanitize('Đm')).toBe('**');
  });

  it('masks multi-word phrases', () => {
    expect(sanitize('this is a Bad Word!')).toBe('this is a ********!');
  });

  it('respects word boundaries', () => {
    expect(sanitize('admin')).toBe('admin');
    expect(sanitize('dmx')).toBe('dmx');
  });

  it('keeps emoji and other characters intact', () => {
    expect(sanitize('🐱 đm 🐱')).toBe('🐱 ** 🐱');
  });

  it('is a no-op with an empty word list', () => {
    expect(createSanitizer([])('đm')).toBe('đm');
  });
});
