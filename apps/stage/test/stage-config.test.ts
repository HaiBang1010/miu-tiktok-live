import { describe, expect, it } from 'vitest';
import { parseStageConfig } from '@miu/shared';
import shipped from '../../../config/stage.json';

describe('stage config', () => {
  it('loads the shipped config/stage.json: three toasts at once, about three seconds each', () => {
    expect(parseStageConfig(shipped).toasts).toEqual({ maxVisible: 3, seconds: 3 });
  });

  it.each([
    ['a missing toasts section', {}],
    ['no visible toasts', { toasts: { maxVisible: 0, seconds: 3 } }],
    ['a fractional toast cap', { toasts: { maxVisible: 2.5, seconds: 3 } }],
    ['a zero toast time', { toasts: { maxVisible: 3, seconds: 0 } }],
  ])('rejects %s', (_name, input) => {
    expect(() => parseStageConfig(input)).toThrow(/Invalid config stage\.json/);
  });
});
